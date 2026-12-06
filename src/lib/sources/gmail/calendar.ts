// F13 Google Calendar metadata: attendee email domains of past events on the primary calendar.
//
// The request asks Google for start times and attendee / organizer emails only (`fields`), so
// titles, descriptions, locations and names never reach this server. Emails are reduced to
// domains at once; nothing else is kept. Token handling is the caller's (see google.ts).
import { CALENDAR_IMPORT_BUDGET_MS, CALENDAR_LOOKBACK_DAYS, CALENDAR_MAX_EVENTS } from "@/lib/api/contracts";
import { normalizeDomain } from "./domains";
import { GmailError, googleGet, tally, type DomainTally, type ScanResult } from "./google";

export const CALENDAR_EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const PAGE_SIZE = 250;
/** Only these fields come back from Google. */
export const CALENDAR_FIELDS = "items(start,attendees(email,self,resource),organizer(email,self)),nextPageToken";

export interface CalendarScanOptions {
  maxEvents?: number;
  budgetMs?: number;
  lookbackDays?: number;
  now?: Date;
  /** Group key for a domain (e.g. the brand it belongs to), or null for none. */
  groupOf?: (domain: string) => string | null;
}

interface CalendarEvent {
  start?: { dateTime?: unknown; date?: unknown };
  attendees?: { email?: unknown; self?: unknown; resource?: unknown }[];
  organizer?: { email?: unknown; self?: unknown };
}

/** Domain of one email, or null. Only the part after the last "@" is looked at. */
function emailDomain(email: unknown): string | null {
  if (typeof email !== "string" || email.length > 320) return null;
  const at = email.lastIndexOf("@");
  return at > 0 ? normalizeDomain(email.slice(at + 1)) : null;
}

function startMs(e: CalendarEvent): number | null {
  const raw = typeof e.start?.dateTime === "string" ? e.start.dateTime : typeof e.start?.date === "string" ? `${e.start.date}T00:00:00Z` : "";
  const ms = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Past events (last `lookbackDays`, repeats expanded, cancelled left out by Google) and the
 * domains of the people in them, the presenter excluded. An event counts once per domain and
 * once per group. Stops at `maxEvents` (capped: true) or `budgetMs` (timedOut: true).
 */
export async function scanCalendarDomains(token: string, opts: CalendarScanOptions = {}): Promise<ScanResult> {
  const max = opts.maxEvents ?? CALENDAR_MAX_EVENTS;
  const now = opts.now ?? new Date();
  const timeMin = new Date(now.getTime() - (opts.lookbackDays ?? CALENDAR_LOOKBACK_DAYS) * 86_400_000).toISOString();
  const budget = new AbortController();
  const timer = setTimeout(() => budget.abort(), opts.budgetMs ?? CALENDAR_IMPORT_BUDGET_MS);
  const domains = new Map<string, DomainTally>();
  const groups = new Map<string, DomainTally>();
  let scanned = 0;
  let timedOut = false;
  let capped = false;
  try {
    let pageToken: string | undefined;
    for (;;) {
      const q = new URLSearchParams({
        timeMin,
        timeMax: now.toISOString(),
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: String(PAGE_SIZE),
        fields: CALENDAR_FIELDS,
      });
      if (pageToken) q.set("pageToken", pageToken);
      let page: { items?: CalendarEvent[]; nextPageToken?: unknown };
      try {
        page = (await googleGet(token, `${CALENDAR_EVENTS_URL}?${q.toString()}`, budget.signal)) as typeof page;
      } catch (e) {
        if (budget.signal.aborted) {
          timedOut = true;
          break;
        }
        if (e instanceof GmailError) throw e;
        throw new GmailError("api", "Google did not answer.");
      }
      for (const ev of page.items ?? []) {
        if (scanned >= max) {
          capped = true;
          break;
        }
        const seen = new Set<string>();
        const people = [...(ev.attendees ?? []), ...(ev.organizer ? [ev.organizer] : [])];
        for (const p of people) {
          if (p.self === true || ("resource" in p && p.resource === true)) continue;
          const d = emailDomain(p.email);
          if (d) seen.add(d);
        }
        const ms = startMs(ev);
        const evGroups = new Set<string>();
        for (const d of seen) {
          tally(domains, d, ms);
          const g = opts.groupOf?.(d);
          if (g) evGroups.add(g);
        }
        for (const g of evGroups) tally(groups, g, ms);
        scanned += 1;
      }
      pageToken = typeof page.nextPageToken === "string" && page.nextPageToken.length < 2048 ? page.nextPageToken : undefined;
      if (!pageToken) break;
      if (scanned >= max) {
        capped = true;
        break;
      }
    }
    return { scanned, timedOut, capped, domains, groups };
  } finally {
    clearTimeout(timer);
  }
}
