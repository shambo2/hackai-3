// F13 "Connect Gmail" (and Calendar) on /connect: OAuth flow state and the imports.
//
// Flow: GET /start (presenter only) makes a random `state` and a PKCE verifier, keeps the
// verifier in memory under that state (10 min, single use) and sets the state in an HttpOnly
// SameSite=Lax cookie scoped to /api/connect/gmail. Google redirects to /callback; the state
// in the query must equal the cookie AND be a live pending flow, so only the browser that
// started it as presenter can finish it. (The presenter cookie is SameSite=Strict, so the
// browser does not send it on Google's cross-site redirect; the state is the gate there.)
//
// Import: the access token lives in one function call, is revoked when done, and is never
// stored or logged. Only domains of network brands are persisted (as 'gmail' / 'calendar'
// evidence for the requester: a count, first and last date); every other domain is only counted.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { CalendarImport, GmailImport, GmailStatusResponse } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { getAppState, listBrands, setAppState } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { matchBrandDomain, normalizeDomain } from "@/lib/sources/gmail/domains";
import { scanCalendarDomains, type CalendarScanOptions } from "@/lib/sources/gmail/calendar";
import { GmailError, googleConfig, revokeToken, scanMessageDomains, type GoogleGrant, type ScanOptions, type ScanResult } from "@/lib/sources/gmail/google";

export const GMAIL_STATE_COOKIE = "gmail_oauth_state";
export const GMAIL_COOKIE_PATH = "/api/connect/gmail";
const FLOW_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 20;
const LAST_IMPORT_KEY = "gmail_last_import";

// ---------------------------------------------------------------- pending flows

interface PendingFlow {
  verifier: string;
  expiresAt: number;
}

const g = globalThis as unknown as { __gmailFlows?: Map<string, PendingFlow> };
function flows(): Map<string, PendingFlow> {
  g.__gmailFlows ??= new Map();
  return g.__gmailFlows;
}

function prune(now: number): void {
  for (const [k, f] of flows()) if (f.expiresAt <= now) flows().delete(k);
}

/** A new flow: random state (cookie + query) and the PKCE S256 challenge for Google. */
export function startFlow(now: number = Date.now()): { state: string; challenge: string } {
  prune(now);
  // Oldest first out, so a stuck browser cannot block new sign-ins.
  while (flows().size >= MAX_PENDING) {
    const oldest = flows().keys().next().value;
    if (oldest === undefined) break;
    flows().delete(oldest);
  }
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(48).toString("base64url");
  flows().set(state, { verifier, expiresAt: now + FLOW_TTL_MS });
  return { state, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

/**
 * The PKCE verifier when `queryState` equals `cookieState` and is a live flow; the flow is
 * used up either way it matches. Null on any mismatch, unknown or expired state.
 */
export function finishFlow(queryState: string | null, cookieState: string | undefined, now: number = Date.now()): string | null {
  if (!queryState || !cookieState || queryState.length > 100 || cookieState.length > 100) return null;
  const a = Buffer.from(queryState);
  const b = Buffer.from(cookieState);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const flow = flows().get(queryState);
  flows().delete(queryState);
  if (!flow || flow.expiresAt <= now) return null;
  return flow.verifier;
}

/** Tests only. */
export function resetGmailFlowsForTests(): void {
  g.__gmailFlows = undefined;
}

function secureAttr(req: Request): string[] {
  const https = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
  return https ? ["Secure"] : [];
}

export function stateCookieHeader(req: Request, state: string): string {
  return [`${GMAIL_STATE_COOKIE}=${state}`, `Path=${GMAIL_COOKIE_PATH}`, "HttpOnly", "SameSite=Lax", `Max-Age=${FLOW_TTL_MS / 1000}`, ...secureAttr(req)].join("; ");
}

export function clearStateCookieHeader(req: Request): string {
  return [`${GMAIL_STATE_COOKIE}=`, `Path=${GMAIL_COOKIE_PATH}`, "HttpOnly", "SameSite=Lax", "Max-Age=0", ...secureAttr(req)].join("; ");
}

export function readStateCookie(req: Request): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === GMAIL_STATE_COOKIE) return part.slice(i + 1).trim();
  }
  return undefined;
}

// ---------------------------------------------------------------- import

export function gmailConfigured(): boolean {
  return googleConfig() !== null;
}

/** Evidence weight for n messages or meetings with a brand: min(0.9, 0.3 + 0.05 n), 2 decimals. */
export function gmailWeight(n: number): number {
  return Math.round(Math.min(0.9, 0.3 + 0.05 * Math.max(0, n)) * 100) / 100;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function gmailDetail(domain: string, messages: number, lastMs: number): string {
  return `${plural(messages, "email")} with ${domain} (last ${day(lastMs)})`;
}

export function calendarDetail(domain: string, meetings: number, lastMs: number): string {
  return `${plural(meetings, "meeting")} with ${domain} (last ${day(lastMs)})`;
}

type GoogleSource = "gmail" | "calendar";

const SOURCES: Record<GoogleSource, { key: string; idPrefix: string; detail: (domain: string, n: number, lastMs: number) => string }> = {
  gmail: { key: LAST_IMPORT_KEY, idPrefix: "ev_gmail_", detail: gmailDetail },
  calendar: { key: "calendar_last_import", idPrefix: "ev_cal_", detail: calendarDetail },
};

interface StoredSummary {
  scanned: number;
  distinctDomains: number;
  timedOut: boolean;
  capped: boolean;
  importedAt: string;
  /** Matched brand id -> message / meeting count (the evidence row holds dates and the line). */
  counts: Record<string, number>;
}

/** domain -> brand id for every brand in the DB, and a groupOf for the scanners. */
function brandMatcher(db: Db): (domain: string) => string | null {
  const brandByDomain = new Map<string, string>();
  for (const b of listBrands(db)) {
    const d = normalizeDomain(b.domain);
    if (d) brandByDomain.set(d, b.id);
  }
  const brandDomains = new Set(brandByDomain.keys());
  return (d) => {
    const hit = matchBrandDomain(d, brandDomains);
    return hit ? (brandByDomain.get(hit) ?? null) : null;
  };
}

/**
 * Replace the requester's evidence from `source` with one row per matched brand (type 'email'
 * for both sources: the evidence type CHECK has no 'meeting'; `source` tells them apart) and
 * store the counts. Only brand ids, counts and dates come in: no address, name or title.
 */
function persist(db: Db, source: GoogleSource, scan: ScanResult, now: Date): void {
  const cfg = SOURCES[source];
  const summary: StoredSummary = {
    scanned: scan.scanned,
    distinctDomains: scan.domains.size,
    timedOut: scan.timedOut,
    capped: scan.capped,
    importedAt: now.toISOString(),
    counts: Object.fromEntries([...scan.groups].map(([id, t]) => [id, t.count])),
  };
  const insert = db.prepare(
    `INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, amount_usd, days_to_pay, weight, source)
     VALUES (@id, @creator_id, @brand_id, 'email', @detail, @first_at, @last_at, NULL, NULL, @weight, @source)`,
  );
  const domainOf = new Map(listBrands(db).map((b) => [b.id, normalizeDomain(b.domain) ?? b.domain.toLowerCase()]));
  db.transaction(() => {
    db.prepare("DELETE FROM evidence WHERE source = ?").run(source);
    for (const [brandId, t] of scan.groups) {
      const last = t.lastMs ?? now.getTime();
      const first = t.firstMs ?? last;
      insert.run({
        id: `${cfg.idPrefix}${brandId}`,
        creator_id: SEED_IDS.requester,
        brand_id: brandId,
        detail: cfg.detail(domainOf.get(brandId) ?? "", t.count, last),
        first_at: new Date(first).toISOString(),
        last_at: new Date(last).toISOString(),
        weight: gmailWeight(t.count),
        source,
      });
    }
    setAppState(db, cfg.key, JSON.stringify(summary));
  })();
}

/**
 * Scan the presenter's Gmail headers with `token` and replace the 'gmail' evidence. Throws
 * GmailError. Does not revoke: the caller owns the token (one sign-in, two imports).
 */
export async function importGmail(db: Db, token: string, opts: Omit<ScanOptions, "groupOf"> = {}, now: Date = new Date()): Promise<GmailImport> {
  const scan = await scanMessageDomains(token, { ...opts, groupOf: brandMatcher(db) });
  persist(db, "gmail", scan, now);
  return lastGmailImport(db)!;
}

/** Scan the last 12 months of the primary calendar's attendees and replace the 'calendar' evidence. */
export async function importCalendar(db: Db, token: string, opts: Omit<CalendarScanOptions, "groupOf" | "now"> = {}, now: Date = new Date()): Promise<CalendarImport> {
  const scan = await scanCalendarDomains(token, { ...opts, now, groupOf: brandMatcher(db) });
  persist(db, "calendar", scan, now);
  return lastCalendarImport(db)!;
}

/**
 * Everything one sign-in allows: Gmail and/or Calendar (whichever scope was granted), in
 * parallel, then the token is revoked. True when at least one import worked.
 */
export async function importGoogle(db: Db, grant: GoogleGrant, now: Date = new Date()): Promise<{ gmail: boolean; calendar: boolean }> {
  try {
    const [gmail, calendar] = await Promise.all([
      grant.gmail ? importGmail(db, grant.token, {}, now).then(() => true, logFailure("gmail")) : Promise.resolve(false),
      grant.calendar ? importCalendar(db, grant.token, {}, now).then(() => true, logFailure("calendar")) : Promise.resolve(false),
    ]);
    return { gmail, calendar };
  } finally {
    await revokeToken(grant.token);
  }
}

/** Category only: never the token, a header value or Google's response body. */
function logFailure(what: GoogleSource): (err: unknown) => false {
  return (err) => {
    console.warn(`[google] ${what} import failed: ${err instanceof GmailError ? err.kind : err instanceof Error ? err.name : "unknown"}`);
    return false;
  };
}

function readSummary(db: Db, source: GoogleSource): StoredSummary | null {
  const raw = getAppState(db, SOURCES[source].key);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredSummary>;
    if (typeof v.scanned !== "number" || typeof v.distinctDomains !== "number" || typeof v.importedAt !== "string") return null;
    const counts: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.counts ?? {})) if (Number.isInteger(n) && n >= 0) counts[k] = n;
    return { scanned: v.scanned, distinctDomains: v.distinctDomains, timedOut: v.timedOut === true, capped: v.capped === true, importedAt: v.importedAt, counts };
  } catch {
    return null;
  }
}

interface MatchedRow {
  brandId: string;
  name: string;
  domain: string;
  count: number;
  lastDate: string;
}

function lastImport(db: Db, source: GoogleSource): (Omit<StoredSummary, "counts"> & { brands: MatchedRow[] }) | null {
  const summary = readSummary(db, source);
  if (!summary) return null;
  const rows = db
    .prepare(
      `SELECT e.brand_id, b.name, b.domain, e.last_at FROM evidence e JOIN brands b ON b.id = e.brand_id
       WHERE e.source = ? AND e.creator_id = ? ORDER BY e.last_at DESC, b.name`,
    )
    .all(source, SEED_IDS.requester) as { brand_id: string; name: string; domain: string; last_at: string }[];
  return {
    scanned: summary.scanned,
    distinctDomains: summary.distinctDomains,
    timedOut: summary.timedOut,
    capped: summary.capped,
    importedAt: summary.importedAt,
    brands: rows.slice(0, 200).map((r) => ({
      brandId: r.brand_id,
      name: r.name,
      domain: normalizeDomain(r.domain) ?? r.domain.toLowerCase(),
      count: summary.counts[r.brand_id] ?? 0,
      lastDate: r.last_at.slice(0, 10),
    })),
  };
}

/** The last Gmail import: counts plus the matched brands (newest contact first). Null if none ran. */
export function lastGmailImport(db: Db): GmailImport | null {
  const r = lastImport(db, "gmail");
  if (!r) return null;
  // Gmail only ever asks for the newest 500, so there is no cap to report.
  return {
    scanned: r.scanned,
    distinctDomains: r.distinctDomains,
    timedOut: r.timedOut,
    importedAt: r.importedAt,
    brands: r.brands.map(({ count, ...b }) => ({ ...b, messages: count })),
  };
}

/** The last Calendar import: counts plus the matched brands (latest meeting first). Null if none ran. */
export function lastCalendarImport(db: Db): CalendarImport | null {
  const r = lastImport(db, "calendar");
  return r && { ...r, brands: r.brands.map(({ count, ...b }) => ({ ...b, meetings: count })) };
}

export function gmailStatus(db: Db): GmailStatusResponse {
  return { configured: gmailConfigured(), lastImport: lastGmailImport(db), calendarImport: lastCalendarImport(db) };
}
