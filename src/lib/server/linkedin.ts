// PRD P2 source: LinkedIn's own Connections.csv export (manual download by the presenter).
//
// The parser reads five columns only: First Name, Last Name, Company, Position, Connected On.
// URL and Email Address are never read. Each Company is normalized and matched against brand
// names in the network. For matched rows we keep first name + last initial ("Dana K."), the
// position and the date; the full last name is dropped inside the loop. Unmatched rows add to
// aggregate counts (connections, companies, title words) and nothing else, and those counts are
// returned, never stored.
//
// Storage: one app_state row (LINKEDIN_STATE_KEY), replaced on every upload. No graph tie and
// no creator node is added, so no board (Lumen included) changes. See docs/DECISIONS.md.
import {
  LINKEDIN_MAX_MATCHES,
  LINKEDIN_MAX_PEOPLE_PER_BRAND,
  LINKEDIN_MAX_ROWS,
  LinkedInStoredSchema,
  type LinkedInBrandMatch,
  type LinkedInResponse,
  type LinkedInStored,
} from "@/lib/api/linkedin";
import type { Db } from "@/lib/db/open";
import { getAppState, setAppState } from "@/lib/db/queries";
import { csvRecords } from "./buyers";
import { ApiFailure } from "./errors";

export const LINKEDIN_STATE_KEY = "linkedin_connections";
/** Header rows searched for before giving up (LinkedIn puts 2-3 "Notes:" lines first). */
const MAX_PREAMBLE_RECORDS = 25;
const MAX_NAME = 32;
const MAX_POSITION = 80;
/** A title "word" longer than this is shown cut (a 60-letter run is not a word anyone reads). */
const MAX_TITLE_WORD = 24;

// ---------------------------------------------------------------- normalizing

/** Legal-form words dropped from the end of a company name. */
const COMPANY_SUFFIXES = new Set(["inc", "incorporated", "ltd", "limited", "co", "corp", "corporation", "llc", "company"]);

/**
 * "Lumen Skincare, Inc." -> "lumen skincare"; "Kettle and Crumb Co." -> "kettle crumb".
 * Lowercase, accents and punctuation removed, "&"/"and" dropped, trailing legal forms stripped.
 */
export function normalizeCompany(raw: string): string {
  const words = raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter((w) => w !== "" && w !== "and");
  while (words.length > 1 && COMPANY_SUFFIXES.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

/** LinkedIn's "15 Mar 2024" (or an ISO date) -> "2024-03-15"; null when unreadable. */
export function parseConnectedOn(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) return s;
  const m = /^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*[\s-]+(\d{4})$/.exec(s);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase()];
  const day = Number(m[1]);
  if (!month || day < 1 || day > 31) return null;
  return `${m[3]}-${month}-${String(day).padStart(2, "0")}`;
}

/**
 * "Dana", "Kowalski" -> "Dana K."; the full last name never leaves this function. No first
 * name -> "" (the row is listed without a name); a last name that does not start with a letter
 * gives no initial.
 */
export function shortName(first: string, last: string): string {
  const f = Array.from(first.trim().replace(/\s+/g, " ")).slice(0, MAX_NAME).join("");
  if (!f) return "";
  const c = Array.from(last.trim())[0] ?? "";
  const initial = /^\p{L}$/u.test(c) ? c.toUpperCase() : "";
  return initial ? `${f} ${initial}.` : f;
}

/**
 * Trim, collapse spaces, and cut to `max` characters on a word boundary with an ellipsis
 * ("Senior Manager, Creator…"). A single word longer than the limit is cut mid-word.
 */
export function clipText(s: string, max: number): string {
  const chars = Array.from(s.trim().replace(/\s+/g, " "));
  if (chars.length <= max) return chars.join("");
  const head = chars.slice(0, max - 1).join("");
  const space = head.lastIndexOf(" ");
  const cut = space >= Math.floor(max / 2) ? head.slice(0, space) : head;
  return `${cut.replace(/[\s,;:.\-–]+$/u, "")}…`;
}

const clean = clipText;

// Common words that say nothing about a role.
const TITLE_STOPWORDS = new Set(["and", "of", "the", "at", "for", "in", "to", "a", "an", "de", "la", "with", "on", "or"]);

/** Words of a title as written (case kept), minus stopwords and numbers. */
function titleWords(position: string): string[] {
  return position
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !TITLE_STOPWORDS.has(w.toLowerCase()) && !/^\d+$/.test(w));
}

const ACRONYMS = /^(ceo|cto|cfo|coo|cmo|vp|svp|evp|hr|pr|ux|ui|it|qa)$/;
const isAllCaps = (w: string) => /\p{Lu}/u.test(w) && w === w.toUpperCase();

/** Display form: a word mostly written in all caps ("EMEA") or a known acronym stays upper; else "Manager". */
function display(lower: string, mostlyCaps: boolean): string {
  if (mostlyCaps || ACRONYMS.test(lower)) return lower.toUpperCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

// ---------------------------------------------------------------- parsing

const headerKey = (h: string) => h.trim().toLowerCase().replace(/[^a-z]/g, "");

interface Columns {
  first: number;
  last: number;
  company: number;
  position: number;
  connectedOn: number;
}

/** Column indexes when `r` is LinkedIn's header row (First Name + Company at least), else null. */
function headerColumns(r: string[]): Columns | null {
  const keys = r.map(headerKey);
  const first = keys.indexOf("firstname");
  const company = keys.indexOf("company");
  if (first === -1 || company === -1) return null;
  return { first, company, last: keys.indexOf("lastname"), position: keys.indexOf("position"), connectedOn: keys.indexOf("connectedon") };
}

export interface LinkedInRow {
  /** "Dana K." */
  name: string;
  company: string;
  position: string;
  connectedOn: string | null;
}

export interface ParsedLinkedIn {
  rows: LinkedInRow[];
  truncated: boolean;
}

/**
 * Parse a LinkedIn Connections.csv: skips the BOM and the "Notes:" preamble, finds the header,
 * handles quoted commas. Returns null when no LinkedIn header is found. Only the five columns
 * above are read; the last name is reduced to its initial here.
 */
export function parseLinkedInCsv(csvText: string, maxRows = LINKEDIN_MAX_ROWS): ParsedLinkedIn | null {
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const records = csvRecords(text, ",");
  let cols: Columns | null = null;
  for (let i = 0; i < MAX_PREAMBLE_RECORDS; i++) {
    const r = records.next();
    if (r.done) return null;
    cols = headerColumns(r.value);
    if (cols) break;
  }
  if (!cols) return null;

  const out: ParsedLinkedIn = { rows: [], truncated: false };
  const at = (r: string[], i: number) => (i === -1 ? "" : (r[i] ?? ""));
  for (let r = records.next(); !r.done; r = records.next()) {
    const rec = r.value;
    if (rec.every((c) => c.trim() === "")) continue;
    if (out.rows.length >= maxRows) {
      out.truncated = true;
      break;
    }
    out.rows.push({
      name: shortName(at(rec, cols.first), at(rec, cols.last)),
      company: clean(at(rec, cols.company), 120),
      position: clean(at(rec, cols.position), MAX_POSITION),
      connectedOn: parseConnectedOn(at(rec, cols.connectedOn)),
    });
  }
  return out;
}

// ---------------------------------------------------------------- matching

interface BrandName {
  id: string;
  name: string;
}

/** Summarize parsed rows against the network's brands. Pure; no DB. */
export function matchLinkedIn(parsed: ParsedLinkedIn, brands: readonly BrandName[]): LinkedInResponse {
  const byKey = new Map<string, BrandName>();
  for (const b of brands) {
    const k = normalizeCompany(b.name);
    if (k && !byKey.has(k)) byKey.set(k, b);
  }

  const companies = new Set<string>();
  const words = new Map<string, number>();
  /** Rows that wrote the word in all caps; shown upper when that is most of them. */
  const capsRows = new Map<string, number>();
  const found = new Map<string, LinkedInBrandMatch>();
  let peopleAtBrands = 0;

  for (const row of parsed.rows) {
    const seen = new Set<string>();
    for (const raw of titleWords(row.position)) {
      const w = raw.toLowerCase();
      if (seen.has(w)) continue;
      seen.add(w);
      words.set(w, (words.get(w) ?? 0) + 1);
      if (isAllCaps(raw)) capsRows.set(w, (capsRows.get(w) ?? 0) + 1);
    }
    const key = normalizeCompany(row.company);
    if (!key) continue;
    companies.add(key);
    const brand = byKey.get(key);
    if (!brand) continue;
    peopleAtBrands++;
    let m = found.get(brand.id);
    if (!m) {
      m = { brandId: brand.id, brandName: brand.name, count: 0, positions: [], latestConnectedOn: null, people: [] };
      found.set(brand.id, m);
    }
    m.count++;
    if (row.position && !m.positions.includes(row.position) && m.positions.length < LINKEDIN_MAX_PEOPLE_PER_BRAND) m.positions.push(row.position);
    if (row.connectedOn && (!m.latestConnectedOn || row.connectedOn > m.latestConnectedOn)) m.latestConnectedOn = row.connectedOn;
    if (row.name && m.people.length < LINKEDIN_MAX_PEOPLE_PER_BRAND) m.people.push({ name: row.name, position: row.position });
  }

  const topTitleWords = [...words.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([w, count]) => ({ word: clipText(display(w, (capsRows.get(w) ?? 0) * 2 > count), MAX_TITLE_WORD), count }));
  // Most people first; on a tie the most recent connection, then the name. In the sample file
  // this lists Lumen Skincare (Sep 2026) before Glow Agency (Jun 2026), so the demo's brand leads.
  const matches = [...found.values()]
    .sort((a, b) => b.count - a.count || (b.latestConnectedOn ?? "").localeCompare(a.latestConnectedOn ?? "") || a.brandName.localeCompare(b.brandName))
    .slice(0, LINKEDIN_MAX_MATCHES);

  return { connections: parsed.rows.length, companies: companies.size, topTitleWords, peopleAtBrands, matches, truncated: parsed.truncated };
}

// ---------------------------------------------------------------- service

interface Counter {
  uploads: number;
}
const g = globalThis as unknown as { __linkedinUploads?: Counter };
/** Uploads one server process accepts (defence in depth behind the presenter session). */
export const LINKEDIN_UPLOADS_PER_PROCESS = 50;

function takeLinkedInSlot(): void {
  const c = (g.__linkedinUploads ??= { uploads: 0 });
  if (c.uploads >= LINKEDIN_UPLOADS_PER_PROCESS) throw new ApiFailure("rate_limited", "Too many uploads. Restart the server to continue.");
  c.uploads++;
}

/** Tests only. */
export function resetLinkedInLimitForTests(): void {
  g.__linkedinUploads = { uploads: 0 };
}

/**
 * Parse, match and store an export. Replaces the previous upload. Throws ApiFailure
 * invalid_input (no LinkedIn header) or rate_limited.
 */
export function connectLinkedIn(db: Db, csvText: string, now: Date = new Date()): LinkedInResponse {
  takeLinkedInSlot();
  const parsed = parseLinkedInCsv(csvText);
  if (!parsed) {
    throw new ApiFailure("invalid_input", "This doesn't look like LinkedIn's Connections.csv. It needs First Name and Company columns.", "csvText");
  }
  const brands = db.prepare("SELECT id, name FROM brands ORDER BY id").all() as BrandName[];
  const result = matchLinkedIn(parsed, brands);
  const stored: LinkedInStored = { uploadedAt: now.toISOString(), matches: result.matches };
  setAppState(db, LINKEDIN_STATE_KEY, JSON.stringify(stored));
  return result;
}

/** The last upload's matches, or null. */
export function getLinkedInConnections(db: Db): LinkedInStored | null {
  const raw = getAppState(db, LINKEDIN_STATE_KEY);
  if (!raw) return null;
  try {
    const r = LinkedInStoredSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
