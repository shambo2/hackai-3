// F14: "Add your buyers (CSV)". Parse a customer export, hash every email on arrival,
// store only the hashes for "you", count overlaps with every other creator and upsert
// shared_buyers ties. Raw emails live only inside parseBuyerCsv's loop: they are hashed
// there and never stored, logged, emitted or returned. Overlaps leave as counts only.
//
// Weight curve (deterministic, documented in docs/DECISIONS.md):
//   n < SHARED_BUYERS_MIN (3)  -> no tie
//   otherwise                  -> min(0.9, 0.3 + 0.03 * n)  (14 -> 0.72, 18 -> 0.84, 20+ -> 0.9)
// 14 shared buyers lands on 0.72, the weight the seeded "you and Maya share 14 buyers" tie
// already has, so re-uploading your list never moves that demo tie.
import fs from "node:fs";
import path from "node:path";
import {
  CONNECT_CSV_MAX_ROWS,
  MIN_LIST_FOR_MATCHES,
  SHARED_BUYERS_MIN,
  type BuyerMatch,
  type ConnectResponse,
  type TieChange,
} from "@/lib/api/contracts";
import { countSharedBuyers, emailHashSalt, ensureSeedCustomers, hashEmail, normalizeEmail, replaceCustomerHashes } from "@/lib/db/customers";
import type { Db } from "@/lib/db/open";
import { getActiveCheckId } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { TieRow } from "@/lib/db/types";
import { emit } from "./emit";
import { ApiFailure } from "./errors";
import { takeUploadSlot } from "./limits";

export const SHARED_BUYERS_WEIGHT_BASE = 0.3;
export const SHARED_BUYERS_WEIGHT_STEP = 0.03;
export const SHARED_BUYERS_WEIGHT_MAX = 0.9;
const MAX_MATCHES = 20;

/** Tie weight for `n` shared buyers; null below SHARED_BUYERS_MIN. */
export function sharedBuyersWeight(n: number): number | null {
  if (!Number.isFinite(n) || n < SHARED_BUYERS_MIN) return null;
  const w = Math.min(SHARED_BUYERS_WEIGHT_MAX, SHARED_BUYERS_WEIGHT_BASE + SHARED_BUYERS_WEIGHT_STEP * Math.floor(n));
  return Math.round(w * 100) / 100;
}

export function sharedBuyersDetail(n: number): string {
  return `${n} shared buyer${n === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------- CSV

export interface ParsedBuyers {
  /** Distinct email hashes, in first-seen order. */
  hashes: string[];
  rows: number;
  duplicates: number;
  invalid: number;
  truncated: boolean;
}

/** Split CSV text into records, lazily (RFC 4180-ish: quotes, "" escapes, CRLF, newlines in quotes). */
export function* csvRecords(text: string, delimiter: string): Generator<string[]> {
  let field = "";
  let record: string[] = [];
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field.trim() === "") {
      field = "";
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      record.push(field);
      field = "";
      i++;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      record.push(field);
      yield record;
      record = [];
      field = "";
      i += ch === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += ch;
    i++;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    yield record;
  }
}

function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, Math.min(text.length, 4096)).split(/\r?\n/, 1)[0] ?? "";
  const counts = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1] as const);
  const best = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] > 0 ? best[0] : ",";
}

const headerKey = (h: string) => h.trim().toLowerCase().replace(/[^a-z]/g, "");

/** Index of the email column from a header row, or -1. Exact "email" wins over "customer email". */
function emailColumn(header: string[]): number {
  const keys = header.map(headerKey);
  const exact = keys.findIndex((k) => k === "email" || k === "emailaddress" || k === "mail");
  if (exact !== -1) return exact;
  return keys.findIndex((k) => k.includes("email"));
}

const isBlank = (r: string[]) => r.every((c) => c.trim() === "");

/**
 * Parse a buyer export and hash each email immediately with `toHash`; the raw address is
 * dropped right after. Returns null when no email column can be found.
 */
export function parseBuyerCsv(csvText: string, toHash: (normalizedEmail: string) => string, maxRows = CONNECT_CSV_MAX_ROWS): ParsedBuyers | null {
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  // One iterator for the whole file: a for-of + break would close the generator.
  const records = csvRecords(text, detectDelimiter(text));
  const nextRecord = (): string[] | undefined => {
    const r = records.next();
    return r.done ? undefined : r.value;
  };

  let first: string[] | undefined;
  for (let r = nextRecord(); r; r = nextRecord()) {
    if (!isBlank(r)) {
      first = r;
      break;
    }
  }
  if (!first) return null;

  let col = emailColumn(first);
  const pending: string[][] = [];
  if (col === -1) {
    // No header: accept a file whose first row already holds an email.
    col = first.findIndex((c) => normalizeEmail(c) !== null);
    if (col === -1) return null;
    pending.push(first);
  }

  const seen = new Set<string>();
  const out: ParsedBuyers = { hashes: [], rows: 0, duplicates: 0, invalid: 0, truncated: false };
  const take = (r: string[]): boolean => {
    if (isBlank(r)) return true;
    if (out.rows >= maxRows) {
      out.truncated = true;
      return false;
    }
    out.rows++;
    const email = normalizeEmail(r[col] ?? "");
    if (!email) {
      out.invalid++;
      return true;
    }
    const h = toHash(email);
    if (seen.has(h)) out.duplicates++;
    else {
      seen.add(h);
      out.hashes.push(h);
    }
    return true;
  };
  for (const r of pending) take(r);
  for (let r = nextRecord(); r; r = nextRecord()) if (!take(r)) break;
  return out;
}

// ---------------------------------------------------------------- ties

type Upserted = { change: TieChange; tie: TieRow };

/** Upsert the shared_buyers tie for (you, other). One tie per pair: another tie type is kept as is. */
export function upsertSharedBuyersTie(db: Db, youId: string, otherId: string, n: number, weight: number): Upserted {
  const [a, b] = youId < otherId ? [youId, otherId] : [otherId, youId];
  const existing = db.prepare("SELECT * FROM ties WHERE a_id = ? AND b_id = ?").get(a, b) as TieRow | undefined;
  if (!existing) {
    const tie: TieRow = { id: `tie_sb_${a}_${b}`, a_id: a, b_id: b, type: "shared_buyers", weight, detail: sharedBuyersDetail(n) };
    db.prepare("INSERT INTO ties (id, a_id, b_id, type, weight, detail) VALUES (@id, @a_id, @b_id, @type, @weight, @detail)").run(tie);
    return { change: "added", tie };
  }
  if (existing.type !== "shared_buyers") return { change: "kept", tie: existing };
  const sameCount = /(\d+)/.exec(existing.detail)?.[1] === String(n);
  if (sameCount && Math.abs(existing.weight - weight) < 1e-9) return { change: "unchanged", tie: existing };
  const tie: TieRow = { ...existing, weight, detail: sharedBuyersDetail(n) };
  db.prepare("UPDATE ties SET weight = ?, detail = ? WHERE id = ?").run(tie.weight, tie.detail, tie.id);
  return { change: "updated", tie };
}

/** Id prefix of ties a buyer upload created. Seeded ties (tie_001...) never carry it. */
export const UPLOAD_TIE_PREFIX = "tie_sb_";

/**
 * Upload-made shared_buyers ties of `youId` whose other creator is not in `keep` (overlap now
 * below SHARED_BUYERS_MIN). Deletes them and returns the removed rows. Seeded ties are left alone.
 */
export function removeStaleUploadTies(db: Db, youId: string, keep: ReadonlySet<string>): TieRow[] {
  const rows = db
    .prepare("SELECT * FROM ties WHERE type = 'shared_buyers' AND substr(id, 1, ?) = ? AND (a_id = ? OR b_id = ?)")
    .all(UPLOAD_TIE_PREFIX.length, UPLOAD_TIE_PREFIX, youId, youId) as TieRow[];
  const stale = rows.filter((t) => !keep.has(t.a_id === youId ? t.b_id : t.a_id));
  const del = db.prepare("DELETE FROM ties WHERE id = ?");
  for (const t of stale) del.run(t.id);
  return stale;
}

// ---------------------------------------------------------------- service

/** The salt, or ApiFailure(unavailable). Routes call it before reading the body, so no email is read without one. */
export function requireSalt(): string {
  const salt = emailHashSalt();
  if (!salt) throw new ApiFailure("unavailable", "Buyer upload is not set up on this server yet.");
  return salt;
}

/**
 * Hash-and-match an uploaded buyer list for the requester ("you"). Emits tie.added on the
 * active check for every added/updated tie, and tie.removed for every tie an earlier upload
 * created whose overlap is now below SHARED_BUYERS_MIN (removed, not kept at a stale count).
 * A list under MIN_LIST_FOR_MATCHES distinct emails is matched against nobody (counts only). Throws ApiFailure: unavailable (no salt),
 * invalid_input (no email column), rate_limited.
 */
export function connectBuyers(db: Db, csvText: string, now: Date = new Date()): ConnectResponse {
  const salt = requireSalt();
  const parsed = parseBuyerCsv(csvText, (email) => hashEmail(salt, email));
  if (!parsed) throw new ApiFailure("invalid_input", "No email column found. Add a header row with an Email column.", "csvText");
  // The slot is taken only after a good parse, so unreadable files don't spend the cap (as Stan).
  takeUploadSlot();
  ensureSeedCustomers(db, salt);

  const you = SEED_IDS.requester;
  const ts = now.toISOString();
  const changed: { match: BuyerMatch; tie: TieRow }[] = [];
  const matches: BuyerMatch[] = [];
  let removed: TieRow[] = [];
  let belowThreshold = 0;

  db.transaction(() => {
    // Replace, not accumulate: your stored list is exactly this file (security LOW). Rows
    // that survive keep their first_seen.
    replaceCustomerHashes(db, you, parsed.hashes, ts);
    // Under MIN_LIST_FOR_MATCHES emails: counts only. The list is still replaced and earlier
    // upload ties are removed (keep set empty), but nothing is matched (security MEDIUM).
    const shares = parsed.hashes.length < MIN_LIST_FOR_MATCHES ? [] : countSharedBuyers(db, you);
    for (const o of shares) {
      const weight = sharedBuyersWeight(o.shared);
      if (weight === null) {
        // Never named or counted individually: a tiny overlap would prove that a given email
        // is in a named creator's list (security MEDIUM).
        belowThreshold++;
        continue;
      }
      const r = upsertSharedBuyersTie(db, you, o.creatorId, o.shared, weight);
      const match: BuyerMatch = { creatorId: o.creatorId, name: o.name, sharedCount: o.shared, tie: r.change, tieId: r.tie.id, weight: r.tie.weight };
      matches.push(match);
      if (r.change === "added" || r.change === "updated") changed.push({ match, tie: r.tie });
    }
    removed = removeStaleUploadTies(db, you, new Set(matches.map((m) => m.creatorId)));
  })();

  // Live map update for the open board. A check created later has the tie in its map already.
  const active = getActiveCheckId(db);
  if (active) {
    for (const { match, tie } of changed) {
      emit(db, active, "tie.added", {
        link: { id: tie.id, source: tie.a_id, target: tie.b_id, kind: "tie", tieType: "shared_buyers", weight: tie.weight },
        change: match.tie === "added" ? "added" : "updated",
        sharedCount: match.sharedCount,
        label: `You and ${match.name} share ${match.sharedCount} buyers`.slice(0, 120),
      }, ts);
    }
    for (const tie of removed) emit(db, active, "tie.removed", { linkId: tie.id }, ts);
  }

  return {
    rows: parsed.rows,
    uniqueEmails: parsed.hashes.length,
    duplicates: parsed.duplicates,
    invalid: parsed.invalid,
    truncated: parsed.truncated,
    matches: matches.slice(0, MAX_MATCHES),
    newTies: changed.filter((c) => c.match.tie === "added").length,
    updatedTies: changed.filter((c) => c.match.tie === "updated").length,
    removedTies: removed.length,
    belowThreshold,
  };
}

/** The committed sample export, read server-side for POST /api/connect/sample. */
export const SAMPLE_BUYERS_FILE = path.join("public", "sample-buyers.csv");

export function readSampleBuyersCsv(root: string = process.cwd()): string {
  try {
    return fs.readFileSync(path.join(root, SAMPLE_BUYERS_FILE), "utf8");
  } catch {
    throw new ApiFailure("not_found", "The sample buyer list is missing on this server.");
  }
}
