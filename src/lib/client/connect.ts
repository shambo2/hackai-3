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
  type BuyerMatch,
  type ConnectResponse,
  type TieChange,
} from "@/lib/api/contracts";
import { ApiRequestError, USE_FIXTURE, admin, isApiError, plainError, requestJson } from "./api";
import * as fixture from "./fixture";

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
      return "Too many uploads on this server. Restart it to continue.";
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

/** Headline for the matches, e.g. "1 new connection" or "No new connections". */
export function resultHeadline(r: Pick<ConnectResponse, "newTies" | "matches">): string {
  if (!r.matches.length) return "No shared buyers yet";
  if (r.newTies) return `${count(r.newTies, "new connection")}`;
  return "No new connections";
}

function count(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- the active check

const LAST_CHECK_KEY = "witness:last-check";
/** Same key AdminPanel keeps the secret under (this tab only). */
const ADMIN_SECRET_KEY = "admin-secret";

/** StartForm calls this after creating a check, so /connect can link back to the board. */
export function rememberCheck(id: string): void {
  try {
    localStorage.setItem(LAST_CHECK_KEY, id);
  } catch {
    // Private mode: no link back, nothing else breaks.
  }
}

/**
 * The check the new tie shows up on. Prefers the server's active check (when /admin is
 * unlocked in this tab), else the last check started from this browser. Null when unknown.
 */
export async function findActiveCheck(): Promise<string | null> {
  let secret: string | null = null;
  let local: string | null = null;
  try {
    secret = sessionStorage.getItem(ADMIN_SECRET_KEY);
    local = localStorage.getItem(LAST_CHECK_KEY);
  } catch {
    // Storage blocked: fall through.
  }
  if (USE_FIXTURE || secret) {
    try {
      const s = await admin.state(secret ?? "");
      return s.latestCheckId;
    } catch {
      // Secret changed or server busy: the local hint is good enough for a link.
    }
  }
  return local;
}
