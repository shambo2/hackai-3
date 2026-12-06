// F13 Gmail + Calendar metadata: plain-fetch calls to Google's OAuth 2.0 and Gmail REST
// endpoints (Calendar is in ./calendar.ts). No SDK. Scopes: gmail.metadata (headers, never
// bodies) and calendar.events.readonly; online access only (no refresh token). The access token
// is a function argument: never stored, logged or returned.
import { GMAIL_CONCURRENCY, GMAIL_IMPORT_BUDGET_MS, GMAIL_MAX_MESSAGES } from "@/lib/api/contracts";
import { domainsFromHeader } from "./domains";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.metadata";
export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly";
/** Asked for in one sign-in. The presenter may untick either one on Google's page. */
export const GOOGLE_SCOPES = [GMAIL_SCOPE, CALENDAR_SCOPE] as const;
export const DEFAULT_REDIRECT_URI = "http://localhost:3000/api/connect/gmail/callback";

const TOKEN_TIMEOUT_MS = 10_000;
const REVOKE_TIMEOUT_MS = 3_000;
const ADDRESS_HEADERS = ["from", "to", "cc"] as const;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Null when GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET is unset: Gmail is "not set up". */
export function googleConfig(env: NodeJS.ProcessEnv = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: env.GOOGLE_REDIRECT_URI?.trim() || DEFAULT_REDIRECT_URI };
}

/** Why a Gmail step failed. Never carries a token, an address or Google's raw response. */
export class GmailError extends Error {
  readonly kind: "token" | "scope" | "api";
  constructor(kind: GmailError["kind"], message: string) {
    super(message);
    this.name = "GmailError";
    this.kind = kind;
  }
}

/** Google's consent page URL (authorization-code flow with PKCE S256, online access). */
export function authUrl(cfg: GoogleConfig, state: string, codeChallenge: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "online",
    include_granted_scopes: "false",
    prompt: "select_account",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `${GOOGLE_AUTH_URL}?${q.toString()}`;
}

export interface GoogleGrant {
  token: string;
  gmail: boolean;
  calendar: boolean;
}

/**
 * Exchange the code for an access token and which of our scopes were granted. Any
 * refresh_token or id_token in the reply is ignored (and none is asked for). Throws
 * GmailError("scope") (after revoking) if neither scope was granted.
 */
export async function exchangeCode(cfg: GoogleConfig, code: string, codeVerifier: string): Promise<GoogleGrant> {
  let res: Response;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: cfg.redirectUri,
        grant_type: "authorization_code",
        code_verifier: codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new GmailError("token", "Google sign-in could not be finished.");
  }
  if (!res.ok) throw new GmailError("token", "Google sign-in could not be finished.");
  const body = (await res.json().catch(() => null)) as { access_token?: unknown; scope?: unknown } | null;
  const token = typeof body?.access_token === "string" ? body.access_token : "";
  if (!token) throw new GmailError("token", "Google sign-in could not be finished.");
  const scopes = typeof body?.scope === "string" ? body.scope.split(/\s+/) : [];
  const grant = { token, gmail: scopes.includes(GMAIL_SCOPE), calendar: scopes.includes(CALENDAR_SCOPE) };
  if (!grant.gmail && !grant.calendar) {
    await revokeToken(token);
    throw new GmailError("scope", "Gmail and Calendar access were not granted.");
  }
  return grant;
}

/** Best effort: end the token now instead of waiting for it to expire. Never throws. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch(GOOGLE_REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    // Expires on its own within the hour; nothing was stored.
  }
}

/** Per-domain tally. Dates are epoch ms (NaN-free); first <= last. */
export interface DomainTally {
  /** Messages or events. */
  count: number;
  firstMs: number | null;
  lastMs: number | null;
}

export interface ScanResult {
  scanned: number;
  /** The time budget ran out before everything was read. */
  timedOut: boolean;
  /** An item cap stopped the scan with more left (Calendar's maxEvents). */
  capped: boolean;
  /** Domain (ASCII, lowercase) -> tally. Domains only: no address ever enters this map. */
  domains: Map<string, DomainTally>;
  /** groupOf(domain) -> tally, each message counted once per group (e.g. per brand). */
  groups: Map<string, DomainTally>;
}

export interface ScanOptions {
  maxMessages?: number;
  concurrency?: number;
  budgetMs?: number;
  /** Group key for a domain (e.g. the brand it belongs to), or null for none. */
  groupOf?: (domain: string) => string | null;
}

/** GET a Google API URL with the bearer token. 401/403 -> GmailError("scope"), other errors "api". */
export async function googleGet(token: string, url: string, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal,
    cache: "no-store",
  });
  if (res.status === 401 || res.status === 403) throw new GmailError("scope", "Gmail access was not granted.");
  if (!res.ok) throw new GmailError("api", "Google did not answer.");
  return res.json();
}

function gmailGet(token: string, path: string, signal: AbortSignal): Promise<unknown> {
  return googleGet(token, `${GMAIL_API}${path}`, signal);
}

/** Epoch ms of a message: Gmail's internalDate, else its Date header. Null if neither parses. */
function messageMs(internalDate: unknown, dateHeader: string | undefined): number | null {
  const n = typeof internalDate === "string" ? Number(internalDate) : NaN;
  if (Number.isFinite(n) && n > 0) return n;
  const d = dateHeader ? Date.parse(dateHeader) : NaN;
  return Number.isFinite(d) ? d : null;
}

export function tally(map: Map<string, DomainTally>, key: string, ms: number | null): void {
  const t = map.get(key) ?? { count: 0, firstMs: null, lastMs: null };
  t.count += 1;
  if (ms !== null) {
    t.firstMs = t.firstMs === null ? ms : Math.min(t.firstMs, ms);
    t.lastMs = t.lastMs === null ? ms : Math.max(t.lastMs, ms);
  }
  map.set(key, t);
}

interface MetadataMessage {
  internalDate?: unknown;
  payload?: { headers?: { name?: unknown; value?: unknown }[] };
}

/**
 * Read the newest messages' From / To / Cc / Date headers (format=metadata) and tally email
 * domains. Up to `maxMessages`, `concurrency` requests at a time, stopping at `budgetMs`
 * (timedOut: true). A message Google fails to return is skipped, not counted as a time-out. Header values are reduced to domains immediately and then dropped.
 */
export async function scanMessageDomains(token: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const max = opts.maxMessages ?? GMAIL_MAX_MESSAGES;
  const concurrency = Math.max(1, opts.concurrency ?? GMAIL_CONCURRENCY);
  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(), opts.budgetMs ?? GMAIL_IMPORT_BUDGET_MS);
  const domains = new Map<string, DomainTally>();
  const groups = new Map<string, DomainTally>();
  let scanned = 0;
  let skipped = 0;
  try {
    let list: { messages?: { id?: unknown }[] };
    try {
      list = (await gmailGet(token, `/messages?maxResults=${Math.min(500, max)}&includeSpamTrash=false`, budget.signal)) as typeof list;
    } catch (e) {
      if (e instanceof GmailError) throw e;
      throw new GmailError("api", "Gmail did not answer.");
    }
    const ids = (list.messages ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id))
      .slice(0, max);

    const query = ["format=metadata", ...["From", "To", "Cc", "Date"].map((h) => `metadataHeaders=${h}`)].join("&");
    let next = 0;
    const stop: { fatal: GmailError | null } = { fatal: null };
    const worker = async () => {
      while (!budget.signal.aborted && !stop.fatal && next < ids.length) {
        const id = ids[next++];
        let msg: MetadataMessage;
        try {
          msg = (await gmailGet(token, `/messages/${id}?${query}`, budget.signal)) as MetadataMessage;
        } catch (e) {
          if (budget.signal.aborted) return;
          if (e instanceof GmailError && e.kind === "scope") stop.fatal = e;
          skipped += 1;
          continue; // one unreadable message does not stop the scan
        }
        let dateHeader: string | undefined;
        const seen = new Set<string>();
        for (const h of msg.payload?.headers ?? []) {
          const name = typeof h.name === "string" ? h.name.toLowerCase() : "";
          const value = typeof h.value === "string" ? h.value : "";
          if (name === "date") dateHeader = value;
          else if ((ADDRESS_HEADERS as readonly string[]).includes(name)) for (const d of domainsFromHeader(value)) seen.add(d);
        }
        const ms = messageMs(msg.internalDate, dateHeader);
        const msgGroups = new Set<string>();
        for (const d of seen) {
          tally(domains, d, ms);
          const g = opts.groupOf?.(d);
          if (g) msgGroups.add(g);
        }
        for (const g of msgGroups) tally(groups, g, ms);
        scanned += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, ids.length)) }, worker));
    if (stop.fatal) throw stop.fatal;
    const timedOut = budget.signal.aborted && scanned + skipped < ids.length;
    return { scanned, timedOut, capped: false, domains, groups };
  } finally {
    clearTimeout(timer);
  }
}
