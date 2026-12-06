// F13 "Connect Gmail" on /connect: OAuth flow state and the import.
//
// Flow: GET /start (presenter only) makes a random `state` and a PKCE verifier, keeps the
// verifier in memory under that state (10 min, single use) and sets the state in an HttpOnly
// SameSite=Lax cookie scoped to /api/connect/gmail. Google redirects to /callback; the state
// in the query must equal the cookie AND be a live pending flow, so only the browser that
// started it as presenter can finish it. (The presenter cookie is SameSite=Strict, so the
// browser does not send it on Google's cross-site redirect; the state is the gate there.)
//
// Import: the access token lives in one function call, is revoked when done, and is never
// stored or logged. Only domains of network brands are persisted (as 'gmail' evidence for the
// requester: a count, first and last date); every other domain is only counted.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { GmailImport, GmailStatusResponse } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { getAppState, listBrands, setAppState } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { matchBrandDomain, normalizeDomain } from "@/lib/sources/gmail/domains";
import { googleConfig, revokeToken, scanMessageDomains, type ScanOptions } from "@/lib/sources/gmail/google";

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

/** Evidence weight for n messages with a brand: min(0.9, 0.3 + 0.05 n), 2 decimals. */
export function gmailWeight(n: number): number {
  return Math.round(Math.min(0.9, 0.3 + 0.05 * Math.max(0, n)) * 100) / 100;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function gmailDetail(domain: string, messages: number, lastMs: number): string {
  return `${messages} email${messages === 1 ? "" : "s"} with ${domain} (last ${day(lastMs)})`;
}

interface StoredSummary {
  scanned: number;
  distinctDomains: number;
  partial: boolean;
  importedAt: string;
  /** Matched brand id -> message count (the evidence row holds dates and the line). */
  messages: Record<string, number>;
}

/**
 * Scan the presenter's Gmail with `token`, replace the requester's 'gmail' evidence with one
 * row per matched brand, store the counts, then revoke the token. Throws GmailError.
 */
export async function importGmail(db: Db, token: string, opts: Omit<ScanOptions, "groupOf"> = {}, now: Date = new Date()): Promise<GmailImport> {
  const brandByDomain = new Map<string, string>();
  for (const b of listBrands(db)) {
    const d = normalizeDomain(b.domain);
    if (d) brandByDomain.set(d, b.id);
  }
  const brandDomains = new Set(brandByDomain.keys());
  let scan;
  try {
    scan = await scanMessageDomains(token, {
      ...opts,
      groupOf: (d) => {
        const hit = matchBrandDomain(d, brandDomains);
        return hit ? (brandByDomain.get(hit) ?? null) : null;
      },
    });
  } finally {
    await revokeToken(token);
  }

  const summary: StoredSummary = {
    scanned: scan.scanned,
    distinctDomains: scan.domains.size,
    partial: scan.partial,
    importedAt: now.toISOString(),
    messages: Object.fromEntries([...scan.groups].map(([id, t]) => [id, t.messages])),
  };
  const nowMs = now.getTime();
  const insert = db.prepare(
    `INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, amount_usd, days_to_pay, weight, source)
     VALUES (@id, @creator_id, @brand_id, 'email', @detail, @first_at, @last_at, NULL, NULL, @weight, 'gmail')`,
  );
  const domainOf = new Map(listBrands(db).map((b) => [b.id, normalizeDomain(b.domain) ?? b.domain.toLowerCase()]));
  db.transaction(() => {
    db.prepare("DELETE FROM evidence WHERE source = 'gmail'").run();
    for (const [brandId, t] of scan.groups) {
      const last = t.lastMs ?? nowMs;
      const first = t.firstMs ?? last;
      insert.run({
        id: `ev_gmail_${brandId}`,
        creator_id: SEED_IDS.requester,
        brand_id: brandId,
        detail: gmailDetail(domainOf.get(brandId) ?? "", t.messages, last),
        first_at: new Date(first).toISOString(),
        last_at: new Date(last).toISOString(),
        weight: gmailWeight(t.messages),
      });
    }
    setAppState(db, LAST_IMPORT_KEY, JSON.stringify(summary));
  })();
  return lastGmailImport(db) ?? { scanned: summary.scanned, distinctDomains: summary.distinctDomains, partial: summary.partial, importedAt: summary.importedAt, brands: [] };
}

function readSummary(db: Db): StoredSummary | null {
  const raw = getAppState(db, LAST_IMPORT_KEY);
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<StoredSummary>;
    if (typeof v.scanned !== "number" || typeof v.distinctDomains !== "number" || typeof v.importedAt !== "string") return null;
    const messages: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.messages ?? {})) if (Number.isInteger(n) && n >= 0) messages[k] = n;
    return { scanned: v.scanned, distinctDomains: v.distinctDomains, partial: v.partial === true, importedAt: v.importedAt, messages };
  } catch {
    return null;
  }
}

/** The last import: counts plus the matched brands (newest contact first). Null if none ran. */
export function lastGmailImport(db: Db): GmailImport | null {
  const summary = readSummary(db);
  if (!summary) return null;
  const rows = db
    .prepare(
      `SELECT e.brand_id, b.name, b.domain, e.last_at FROM evidence e JOIN brands b ON b.id = e.brand_id
       WHERE e.source = 'gmail' AND e.creator_id = ? ORDER BY e.last_at DESC, b.name`,
    )
    .all(SEED_IDS.requester) as { brand_id: string; name: string; domain: string; last_at: string }[];
  return {
    scanned: summary.scanned,
    distinctDomains: summary.distinctDomains,
    partial: summary.partial,
    importedAt: summary.importedAt,
    brands: rows.slice(0, 200).map((r) => ({
      brandId: r.brand_id,
      name: r.name,
      domain: normalizeDomain(r.domain) ?? r.domain.toLowerCase(),
      messages: summary.messages[r.brand_id] ?? 0,
      lastDate: r.last_at.slice(0, 10),
    })),
  };
}

export function gmailStatus(db: Db): GmailStatusResponse {
  return { configured: gmailConfigured(), lastImport: lastGmailImport(db) };
}
