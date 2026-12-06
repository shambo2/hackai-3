// Offer check, one real public fact: when a domain named in the pasted offer was registered.
// Deterministic code, never the LLM. Domains come from email addresses and links in the
// offer text; each (max 2) is looked up on public RDAP (https://rdap.org, IANA bootstrap,
// no key) with one hard 2.5 s budget for all of them and no retries. Any failure, timeout,
// missing record or offline network is skipped quietly: the offer check never waits longer
// and never shows an error for it.
//
// Never looked up: reserved/test TLDs (.example, .test, .invalid, .localhost, .local), any
// domain of a brand or evidence row in the DB (the demo network never reaches a real
// registry), IPs and anything that fails the strict domain check below. The request host is
// always rdap.org; the only user-derived part of the URL is the validated, lowercase ASCII
// domain. Redirects (rdap.org -> the registry's RDAP server) are followed by hand, https only,
// never to an IP literal or localhost, at most 2 hops.
//
// Results are cached per domain in SQLite (domain_lookups, migration 9): found / none for
// 24 h, error for 10 min, so a rehearsal and the demo don't query again.
import { createHash } from "node:crypto";
import { domainToASCII } from "node:url";
import type { Db } from "@/lib/db/open";
import type { PublicFact } from "@/lib/llm/schemas";

export const RDAP_ORIGIN = "https://rdap.org";
export const DOMAIN_LOOKUP_BUDGET_MS = 2500;
export const MAX_DOMAIN_LOOKUPS = 2;
export const YOUNG_DOMAIN_DAYS = 90;
export const DOMAIN_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const DOMAIN_ERROR_TTL_MS = 10 * 60 * 1000;
export const DOMAIN_FACT_SOURCE = "domain registration record";
export const RDAP_USER_AGENT = "domain-age-lookup/1.0";
const MAX_REDIRECTS = 2;
const MAX_BODY_CHARS = 512 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const RESERVED_TLDS = new Set(["example", "test", "invalid", "localhost", "local"]);
/** Second-level public suffixes where the registrable domain has 3 labels (no full PSL needed here). */
const TWO_LEVEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "co.nz", "org.nz", "co.jp", "ne.jp", "or.jp",
  "com.br", "co.in", "co.za", "com.mx", "com.cn", "com.sg", "com.hk", "com.tr", "co.kr",
]);

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

export type DomainVia = "email" | "url";
export interface OfferDomain {
  domain: string;
  via: DomainVia;
}

/**
 * Lowercase, punycode (IDN -> xn--), trailing dot dropped, reduced to the registrable domain
 * (mail.foo.com -> foo.com; shop.foo.co.uk -> foo.co.uk). Null for anything that is not a
 * plain public domain name: IPs, single labels, bad characters, ports, over-long names.
 */
export function normalizeDomain(raw: string): string | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 253) return null;
  const trimmed = raw.trim().replace(/\.$/, "");
  if (!trimmed || /[^\p{L}\p{N}.-]/u.test(trimmed)) return null;
  const ascii = domainToASCII(trimmed.toLowerCase());
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  if (!TLD.test(labels[labels.length - 1])) return null; // also rules out IPv4 (numeric TLD)
  const keep = labels.length >= 3 && TWO_LEVEL_SUFFIXES.has(labels.slice(-2).join(".")) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

export function isReservedDomain(domain: string): boolean {
  return RESERVED_TLDS.has(domain.slice(domain.lastIndexOf(".") + 1));
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@([\p{L}\p{N}.-]+)/gu;
const URL_RE = /\bhttps?:\/\/([^\s/?#'"<>()]+)/giu;
const WWW_RE = /(?<![\w.@/-])www\.([\p{L}\p{N}.-]+)/giu;

/**
 * Candidate domains named in the offer, in order of first appearance, de-duplicated: email
 * addresses (the domain after @), http(s) links and bare www. links. Not reserved-TLD-filtered
 * here (see eligibleDomains). Pure.
 */
export function extractDomains(text: string): OfferDomain[] {
  const hits: { at: number; raw: string; via: DomainVia }[] = [];
  for (const m of text.matchAll(EMAIL_RE)) hits.push({ at: m.index ?? 0, raw: m[1], via: "email" });
  // The host is after any user-info ("https://a.com@b.com" goes to b.com) and before any port.
  for (const m of text.matchAll(URL_RE)) hits.push({ at: m.index ?? 0, raw: m[1].slice(m[1].lastIndexOf("@") + 1).replace(/:\d*$/, ""), via: "url" });
  for (const m of text.matchAll(WWW_RE)) hits.push({ at: m.index ?? 0, raw: `www.${m[1]}`, via: "url" });
  hits.sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  const out: OfferDomain[] = [];
  for (const h of hits) {
    // Sentence punctuation after a link ("visit foo.com." / "foo.com,") is not part of it.
    const domain = normalizeDomain(h.raw.replace(/[.,;:!?-]+$/, ""));
    if (!domain || seen.has(domain)) continue;
    seen.add(domain);
    out.push({ domain, via: h.via });
  }
  return out;
}

/** Domains the demo network owns: every brand's domain plus any domain written in an evidence row. */
function knownDemoDomains(db: Db): { brands: string[]; evidenceText: string } {
  const brands = (db.prepare("SELECT domain FROM brands").pluck().all() as string[])
    .map((d) => normalizeDomain(d) ?? d.toLowerCase());
  const evidenceText = (db.prepare("SELECT detail FROM evidence").pluck().all() as string[]).join("\n").toLowerCase();
  return { brands, evidenceText };
}

/**
 * The domains to look up for this offer (max MAX_DOMAIN_LOOKUPS), after the skip rules:
 * reserved TLDs, brand domains (and their subdomains/parents), domains named in evidence.
 */
export function eligibleDomains(db: Db, offerText: string): OfferDomain[] {
  const found = extractDomains(offerText).filter((d) => !isReservedDomain(d.domain));
  if (found.length === 0) return [];
  const known = knownDemoDomains(db);
  return found
    .filter(({ domain }) => !known.brands.some((b) => b === domain || b.endsWith(`.${domain}`) || domain.endsWith(`.${b}`)))
    .filter(({ domain }) => !known.evidenceText.includes(domain))
    .slice(0, MAX_DOMAIN_LOOKUPS);
}

/** The only URL this module ever requests first. Throws if the domain is not a valid one. */
export function rdapUrl(domain: string): URL {
  if (normalizeDomain(domain) !== domain) throw new Error("invalid domain");
  const url = new URL(`/domain/${domain}`, RDAP_ORIGIN);
  if (url.origin !== RDAP_ORIGIN) throw new Error("rdap host changed");
  return url;
}

/** A redirect target we follow: https, a DNS name (no IP literal, no localhost), default port. */
function safeRedirect(location: string | null, base: URL): URL | null {
  if (!location) return null;
  let next: URL;
  try {
    next = new URL(location, base);
  } catch {
    return null;
  }
  if (next.protocol !== "https:" || next.port !== "" || next.username || next.password) return null;
  const host = next.hostname.toLowerCase();
  // A DNS name with an alphabetic TLD: rules out IPv4/IPv6 literals, localhost and single labels.
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(host) || isReservedDomain(host) || host.endsWith(".internal")) return null;
  return next;
}

/** The "registration" event's date from an RDAP domain response, as an ISO string; null if absent. */
export function registrationDate(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const events = (body as { events?: unknown }).events;
  if (!Array.isArray(events)) return null;
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    const { eventAction, eventDate } = e as { eventAction?: unknown; eventDate?: unknown };
    if (eventAction !== "registration" || typeof eventDate !== "string") continue;
    const t = Date.parse(eventDate);
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return null;
}

export type FetchLike = (input: URL, init: RequestInit) => Promise<Response>;
type LookupResult = { status: "found"; registeredAt: string } | { status: "none" } | { status: "error" };

async function fetchRegistration(domain: string, fetchImpl: FetchLike, signal: AbortSignal): Promise<LookupResult> {
  let url = rdapUrl(domain);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      signal,
      // rdap.org (Cloudflare) answers 403 to a request with no User-Agent; a generic one, no app name.
      headers: { accept: "application/rdap+json, application/json", "user-agent": RDAP_USER_AGENT },
    });
    if (res.status >= 300 && res.status < 400) {
      const next = safeRedirect(res.headers.get("location"), url);
      if (!next) return { status: "error" };
      url = next;
      continue;
    }
    if (res.status === 404) return { status: "none" };
    if (!res.ok) return { status: "error" };
    const text = await res.text();
    if (text.length > MAX_BODY_CHARS) return { status: "error" };
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return { status: "error" };
    }
    const registeredAt = registrationDate(body);
    return registeredAt ? { status: "found", registeredAt } : { status: "none" };
  }
  return { status: "error" };
}

interface CacheRow {
  status: LookupResult["status"];
  registered_at: string | null;
  checked_at: string;
}

function readCache(db: Db, domain: string, now: Date): LookupResult | undefined {
  const row = db.prepare("SELECT status, registered_at, checked_at FROM domain_lookups WHERE domain = ?").get(domain) as CacheRow | undefined;
  if (!row) return undefined;
  const age = now.getTime() - Date.parse(row.checked_at);
  const ttl = row.status === "error" ? DOMAIN_ERROR_TTL_MS : DOMAIN_CACHE_TTL_MS;
  if (!(age >= 0 && age < ttl)) return undefined;
  if (row.status === "found" && row.registered_at) return { status: "found", registeredAt: row.registered_at };
  return row.status === "none" ? { status: "none" } : { status: "error" };
}

function writeCache(db: Db, domain: string, r: LookupResult, now: Date): void {
  db.prepare(
    `INSERT INTO domain_lookups(domain, status, registered_at, checked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(domain) DO UPDATE SET status = excluded.status, registered_at = excluded.registered_at, checked_at = excluded.checked_at`,
  ).run(domain, r.status, r.status === "found" ? r.registeredAt : null, now.toISOString());
}

export interface DomainAgeFact {
  domain: string;
  via: DomainVia;
  registeredAt: string;
  ageDays: number;
  young: boolean;
  fact: PublicFact;
}

export interface DomainLookupOptions {
  /** Injected in tests. Default: global fetch, except under vitest, where no real network is ever used. */
  fetchImpl?: FetchLike | null;
  now?: Date;
  budgetMs?: number;
}

/** Off switch: DOMAIN_LOOKUP=off (or 0/false) skips every lookup, cache included. */
export function domainLookupEnabled(): boolean {
  const v = process.env.DOMAIN_LOOKUP?.trim().toLowerCase();
  return !(v === "off" || v === "0" || v === "false");
}

function defaultFetch(): FetchLike | null {
  if (process.env.VITEST) return null; // tests must inject a mock: zero real network
  return typeof fetch === "function" ? (input, init) => fetch(input, init) : null;
}

/**
 * Registration dates for the eligible domains in the offer. Never throws, never takes longer
 * than budgetMs (default 2.5 s) in total; a domain that fails or has no date is left out.
 */
export async function lookupOfferDomains(db: Db, offerText: string, opts: DomainLookupOptions = {}): Promise<DomainAgeFact[]> {
  try {
    if (!domainLookupEnabled()) return [];
    const domains = eligibleDomains(db, offerText);
    if (domains.length === 0) return [];
    const now = opts.now ?? new Date();
    const fetchImpl = opts.fetchImpl === undefined ? defaultFetch() : opts.fetchImpl;
    const ctrl = new AbortController();
    const budget = opts.budgetMs ?? DOMAIN_LOOKUP_BUDGET_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => {
        ctrl.abort();
        resolve("timeout");
      }, budget);
    });
    try {
      const results = await Promise.all(
        domains.map(async (d): Promise<DomainAgeFact | null> => {
          let r = readCache(db, d.domain, now);
          if (!r) {
            if (!fetchImpl) return null;
            const got = await Promise.race([fetchRegistration(d.domain, fetchImpl, ctrl.signal).catch((): LookupResult => ({ status: "error" })), deadline]);
            r = got === "timeout" ? { status: "error" } : got;
            writeCache(db, d.domain, r, now);
          }
          return r.status === "found" ? domainAgeFact(d, r.registeredAt, now) : null;
        }),
      );
      return results.filter((x): x is DomainAgeFact => x !== null);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    console.warn(`[offer] domain lookup skipped (${err instanceof Error ? err.name : "error"})`);
    return [];
  }
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "16 days", "5 months", "26 years": whole units, rounded down. */
export function ageWords(days: number): string {
  if (days < 60) return plural(days, "day");
  if (days < 730) return plural(Math.floor(days / 30.44), "month");
  return plural(Math.floor(days / 365.25), "year");
}

export function domainFactId(domain: string): string {
  return `pf_domain_${createHash("sha256").update(domain).digest("hex").slice(0, 12)}`;
}

export function domainAgeFact(d: OfferDomain, registeredAt: string, now: Date): DomainAgeFact {
  const ageDays = Math.max(0, Math.floor((now.getTime() - Date.parse(registeredAt)) / DAY_MS));
  const date = registeredAt.slice(0, 10);
  const fact: PublicFact = {
    id: domainFactId(d.domain),
    fact: `${d.domain} was registered on ${date} (${ageDays === 0 ? "the same day as" : `${ageWords(ageDays)} before`} this offer).`,
    source: DOMAIN_FACT_SOURCE,
  };
  return { domain: d.domain, via: d.via, registeredAt, ageDays, young: ageDays < YOUNG_DOMAIN_DAYS, fact };
}

/** The claim and reason shown for one domain fact (the offer panel's quoted line and its why). */
export function domainFlagWords(f: DomainAgeFact): { claim: string; reason: string } {
  const claim = f.via === "email" ? `Offer gives an email at ${f.domain}` : `Offer links to the domain ${f.domain}`;
  const when = f.ageDays === 0 ? "today" : `${ageWords(f.ageDays)} ago`;
  const reason = f.young
    ? `${f.domain} was registered ${when}, on ${f.registeredAt.slice(0, 10)}. A domain this new is a common sign of a fake offer.`
    : `${f.domain} was registered on ${f.registeredAt.slice(0, 10)}, ${ageWords(f.ageDays)} ago. Its age alone doesn't prove who sent the offer.`;
  return { claim, reason };
}
