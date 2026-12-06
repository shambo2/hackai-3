/**
 * F14 "Where your network comes from": client helpers for /connect.
 *
 * The page sends the picked CSV as text; the server hashes every email on arrival and only
 * returns counts. Nothing here reads, keeps or logs an email: the file text goes straight
 * into the request body and is dropped with it.
 */
import {
  API_PATHS,
  CONNECT_CSV_MAX_BYTES,
  MIN_LIST_FOR_MATCHES,
  type BuyerMatch,
  type ConnectActiveResponse,
  type CalendarImport,
  type ConnectResponse,
  type GmailImport,
  type GmailStatusResponse,
  type TieChange,
} from "@/lib/api/contracts";
import { ApiRequestError, USE_FIXTURE, isApiError, plainError, requestJson } from "./api";
import * as fixture from "./fixture";
import { requirePresenter } from "./presenter";

/** Reading and matching a few thousand rows can take longer than a plain request. */
const CONNECT_TIMEOUT_MS = 20_000;

export function uploadBuyers(csvText: string): Promise<ConnectResponse> {
  if (USE_FIXTURE) return fixture.connectBuyers();
  return requestJson(API_PATHS.connectCsv, { body: { csvText }, timeoutMs: CONNECT_TIMEOUT_MS });
}

export function uploadSampleBuyers(): Promise<ConnectResponse> {
  if (USE_FIXTURE) return fixture.connectBuyers();
  return requestJson(API_PATHS.connectSample, { body: {}, timeoutMs: CONNECT_TIMEOUT_MS });
}

/** File types we accept from the picker (also the input's `accept`). */
export const CSV_ACCEPT = ".csv,text/csv,text/plain,application/vnd.ms-excel";

/** Checks the picked file before reading it, then returns its text. Throws ApiRequestError. */
export async function readCsvFile(file: Pick<File, "name" | "size" | "type" | "text">): Promise<string> {
  const okType = /\.(csv|txt)$/i.test(file.name) || /^text\//.test(file.type) || file.type === "application/vnd.ms-excel";
  if (!okType) throw new ApiRequestError("unsupported_media_type", "Pick a .csv file.", 0, "csvText");
  if (file.size > CONNECT_CSV_MAX_BYTES) {
    throw new ApiRequestError("payload_too_large", "That file is too big. Keep it under 1 MB.", 0, "csvText");
  }
  const text = await file.text();
  if (!text.trim()) throw new ApiRequestError("invalid_input", "That file is empty.", 0, "csvText");
  return text;
}

/** Plain words for every way an upload can fail. */
export function connectErrorMessage(e: unknown): string {
  if (!isApiError(e)) return plainError(e);
  switch (e.code) {
    case "unauthorized":
      return "Unlock in /admin first.";
    case "unavailable":
      return "Buyer matching isn't set up on this server.";
    case "invalid_input":
    case "field_too_long":
      return e.field === "csvText" && e.message ? e.message : "We couldn't find an email column. Add a header like “Email”.";
    case "payload_too_large":
      return e.status === 0 ? e.message : "That file is too big. Keep it under 1 MB.";
    case "unsupported_media_type":
      return e.status === 0 ? e.message : "That couldn't be sent. Reload the page and try again.";
    case "rate_limited":
      return "Too many uploads. Reset the demo in /admin to continue.";
    default:
      return e.message;
  }
}

// ---------------------------------------------------------------- result wording

/** "Read 58 rows · 54 buyers" plus what was skipped. */
export function summaryLine(r: Pick<ConnectResponse, "rows" | "uniqueEmails">): string {
  return `Read ${count(r.rows, "row")} · ${count(r.uniqueEmails, "buyer")}`;
}

/** Second line: skipped rows and the row cap, or null when nothing was skipped. */
export function skippedLine(r: Pick<ConnectResponse, "duplicates" | "invalid" | "truncated">): string | null {
  const parts: string[] = [];
  if (r.duplicates) parts.push(`${count(r.duplicates, "repeat")} skipped`);
  if (r.invalid) parts.push(`${count(r.invalid, "row")} without an email skipped`);
  if (r.truncated) parts.push("only the first 5,000 rows were read");
  return parts.length ? capitalize(parts.join(" · ")) : null;
}

export type MatchTone = "success" | "default";

const TIE_LABEL: Record<TieChange, { label: string; tone: MatchTone }> = {
  added: { label: "new connection", tone: "success" },
  updated: { label: "connection updated", tone: "success" },
  unchanged: { label: "already connected", tone: "default" },
  kept: { label: "already connected", tone: "default" },
};

export interface MatchLine {
  key: string;
  name: string;
  sharedCount: number;
  /** "You and Ravi Menon share 15 buyers" */
  sentence: string;
  status: string;
  tone: MatchTone;
}

/** One row per match. Names and counts only; never a buyer. */
export function matchLine(m: BuyerMatch): MatchLine {
  const t = TIE_LABEL[m.tie];
  return {
    key: m.creatorId,
    name: m.name,
    sharedCount: m.sharedCount,
    sentence: `You and ${m.name} share ${count(m.sharedCount, "buyer")}`,
    status: t.label,
    tone: t.tone,
  };
}

/**
 * Creators below SHARED_BUYERS_MIN: one anonymous line, never a name or a count per creator.
 * Null when there are none.
 */
export function belowThresholdLine(r: Pick<ConnectResponse, "belowThreshold">): string | null {
  const n = r.belowThreshold;
  if (!n) return null;
  return n === 1 ? "1 other creator shares a few buyers" : `${n.toLocaleString("en-US")} other creators share a few buyers`;
}

/**
 * Upload-made connections this list removed (shares too few buyers now). A count only, never a
 * name. Null when none were removed.
 */
export function removedLine(r: Pick<ConnectResponse, "removedTies">): string | null {
  const n = r.removedTies ?? 0;
  if (!n) return null;
  return `${count(n, "connection")} removed: you no longer share enough buyers.`;
}

/** Headline for the matches, e.g. "1 new connection" or "No new connections". */
export function resultHeadline(r: Pick<ConnectResponse, "newTies" | "matches"> & { uniqueEmails?: number }): string {
  // Lists under MIN_LIST_FOR_MATCHES are not matched at all (privacy), so say why.
  if (!r.matches.length && r.uniqueEmails !== undefined && r.uniqueEmails < MIN_LIST_FOR_MATCHES) return tooFewLine();
  if (!r.matches.length) return "No shared buyers yet";
  if (r.newTies) return `${count(r.newTies, "new connection")}`;
  return "No new connections";
}

/** Headline for a list too small to match (buyers CSV and Stan). */
export function tooFewLine(): string {
  return `Add at least ${MIN_LIST_FOR_MATCHES} buyers to see who you share them with`;
}

function count(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- the active check

/**
 * The check the new tie shows up on (the server's active check), or null when none exists.
 * Presenter session required; throws ApiRequestError (401 before /admin is unlocked).
 */
export async function getActiveCheck(): Promise<string | null> {
  if (USE_FIXTURE) return fixture.connectActive();
  await requirePresenter();
  const r = await requestJson<ConnectActiveResponse>(API_PATHS.connectActive);
  return r.checkId;
}

// ---------------------------------------------------------------- Gmail (F13)

/** Where "Connect Gmail" goes: a full-page navigation to Google, not a fetch. */
export const GMAIL_START_HREF = API_PATHS.connectGmailStart;

/**
 * Is Gmail set up here, and the last import. Presenter session required; throws ApiRequestError
 * (401 before /admin is unlocked). Fixture mode: not set up, so the button stays hidden.
 */
export async function getGmailStatus(): Promise<GmailStatusResponse> {
  if (USE_FIXTURE) return fixture.gmailStatus();
  await requirePresenter();
  return requestJson<GmailStatusResponse>(API_PATHS.connectGmail);
}

/** "From your Gmail: you've emailed with 2 brands in the network." (or the empty case). */
export function gmailHeadline(r: Pick<GmailImport, "brands">): string {
  const n = r.brands.length;
  if (!n) return "From your Gmail: no brands in the network yet.";
  return `From your Gmail: you've emailed with ${count(n, "brand")} in the network.`;
}

/** "Read 500 emails · 212 email domains seen", counts only. */
export function gmailSummaryLine(r: Pick<GmailImport, "scanned" | "distinctDomains" | "timedOut">): string {
  const parts = [`Read ${count(r.scanned, "email")}`, `${count(r.distinctDomains, "email domain")} seen`];
  if (r.timedOut) parts.push("stopped early to save time");
  return parts.join(" · ");
}

export interface GmailBrandLine {
  key: string;
  /** "Lumen Skincare" */
  name: string;
  /** "3 emails · last Dec 6, 2026" */
  detail: string;
}

/** One row per matched network brand. Names, counts and a date only. */
export function gmailBrandLine(b: GmailImport["brands"][number]): GmailBrandLine {
  return { key: b.brandId, name: b.name, detail: `${count(b.messages, "email")} · last ${shortDate(b.lastDate)}` };
}

/** "2026-12-06" -> "Dec 6, 2026" (UTC, so the day never shifts). One format for Gmail and Calendar. */
function shortDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/**
 * Calendar headline. One brand: "From your Calendar: 2 meetings with Lumen Skincare, last on
 * Nov 28, 2026." Several: "From your Calendar: meetings with 3 brands in the network."
 */
export function calendarHeadline(r: Pick<CalendarImport, "brands">): string {
  const n = r.brands.length;
  if (!n) return "From your Calendar: no meetings with brands in the network yet.";
  if (n === 1) {
    const b = r.brands[0];
    return `From your Calendar: ${count(b.meetings, "meeting")} with ${b.name}, last on ${shortDate(b.lastDate)}.`;
  }
  return `From your Calendar: meetings with ${count(n, "brand")} in the network.`;
}

/** "Read 340 events · 85 email domains seen", counts only. */
export function calendarSummaryLine(r: Pick<CalendarImport, "scanned" | "distinctDomains" | "timedOut" | "capped">): string {
  const parts = [`Read ${count(r.scanned, "event")} from the last 12 months`, `${count(r.distinctDomains, "email domain")} seen`];
  if (r.timedOut) parts.push("stopped early to save time");
  // The scan reads oldest first, so a capped scan misses the newest events.
  else if (r.capped) parts.push("the newest weren't read");
  return parts.join(" · ");
}

/** One row per brand with meetings: name, count and a date only. */
export function calendarBrandLine(b: CalendarImport["brands"][number]): GmailBrandLine {
  return { key: b.brandId, name: b.name, detail: `${count(b.meetings, "meeting")} · last ${shortDate(b.lastDate)}` };
}

export type GmailOutcome = "done" | "error";

/**
 * The ?gmail= outcome, read once per component instance. `memo` (a useRef) keeps it across
 * StrictMode's dev-only effect re-run, which would otherwise find the query already removed by
 * the first run's `replace` and lose the error. `replace` (history.replaceState) runs only on
 * the first read, and only when there was an outcome.
 */
export function takeGmailOutcome(
  memo: { current: GmailOutcome | null | undefined },
  loc: { search: string; pathname: string },
  replace: (path: string) => void,
): GmailOutcome | null {
  if (memo.current === undefined) {
    memo.current = gmailOutcome(loc.search);
    if (memo.current) replace(loc.pathname);
  }
  return memo.current;
}

/** ?gmail=done|error after Google sends the presenter back; null otherwise. */
export function gmailOutcome(search: string): GmailOutcome | null {
  const v = new URLSearchParams(search).get("gmail");
  return v === "done" || v === "error" ? v : null;
}
