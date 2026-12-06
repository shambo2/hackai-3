// Optional Stan connector (docs/DECISIONS.md 2026-12-06). Stan has no public API; creators
// export their customer list as a CSV (or collect it with Zapier). The file is parsed with the
// buyers CSV parser: only the Email column is read, each address is hashed on arrival and the
// raw text is dropped there. Name, Phone and Product are never read.
//
// Lumen safety: this import is read-only against the graph. It does NOT store the uploaded
// hashes, write ties or touch the customers table (beyond ensureSeedCustomers, which only
// rehashes the seeded lists when the salt changed, exactly as the buyers CSV does). The result
// lives in one app_state row (STAN_STATE_KEY) that scoring, routing and brief inputs never read.
import { MIN_LIST_FOR_MATCHES, SHARED_BUYERS_MIN } from "@/lib/api/contracts";
import { STAN_MAX_MATCHES, StanStoredSchema, type StanMatch, type StanResponse, type StanStored } from "@/lib/api/stan";
import { ensureSeedCustomers, hashEmail } from "@/lib/db/customers";
import type { Db } from "@/lib/db/open";
import { getAppState, setAppState } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { parseBuyerCsv, requireSalt } from "./buyers";
import { ApiFailure } from "./errors";
import { shortName } from "./linkedin";

export const STAN_STATE_KEY = "stan_customers";

interface Counter {
  uploads: number;
}
const g = globalThis as unknown as { __stanUploads?: Counter };
/** Imports one server process accepts (defence in depth behind the presenter session). */
export const STAN_UPLOADS_PER_PROCESS = 50;

function takeStanSlot(): void {
  const c = (g.__stanUploads ??= { uploads: 0 });
  if (c.uploads >= STAN_UPLOADS_PER_PROCESS) throw new ApiFailure("rate_limited", "Too many uploads. Restart the server to continue.");
  c.uploads++;
}

/** Tests only. */
export function resetStanLimitForTests(): void {
  g.__stanUploads = { uploads: 0 };
}

/** "Lucia Romano" -> "Lucia R."; a one-word name stays as it is. */
export function creatorShortName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return shortName(parts[0] ?? "", parts.slice(1).join(" "));
}

/**
 * Count, per creator (you excluded), how many of `hashes` are in their stored buyer list.
 * Read-only. Creators under SHARED_BUYERS_MIN are counted, never named.
 */
export function matchStanHashes(
  db: Db,
  hashes: readonly string[],
  youId: string = SEED_IDS.requester,
): Pick<StanResponse, "sharedCustomers" | "matches" | "belowThreshold"> {
  const mine = new Set(hashes);
  const perCreator = new Map<string, Set<string>>();
  const rows = db.prepare("SELECT creator_id, email_hash FROM customers WHERE creator_id <> ?").all(youId) as { creator_id: string; email_hash: string }[];
  for (const r of rows) {
    if (!mine.has(r.email_hash)) continue;
    let s = perCreator.get(r.creator_id);
    if (!s) perCreator.set(r.creator_id, (s = new Set()));
    s.add(r.email_hash);
  }
  const names = new Map(
    (db.prepare("SELECT id, name FROM creators").all() as { id: string; name: string }[]).map((c) => [c.id, c.name]),
  );
  const named: (StanMatch & { hashes: Set<string> })[] = [];
  let belowThreshold = 0;
  for (const [creatorId, set] of perCreator) {
    if (set.size < SHARED_BUYERS_MIN) {
      belowThreshold++;
      continue;
    }
    named.push({ creatorId, name: creatorShortName(names.get(creatorId) ?? ""), sharedCount: set.size, hashes: set });
  }
  named.sort((a, b) => b.sharedCount - a.sharedCount || a.name.localeCompare(b.name) || a.creatorId.localeCompare(b.creatorId));
  const listed = named.slice(0, STAN_MAX_MATCHES);
  // Distinct buyers shared with the LISTED creators only, so the count matches what the card shows.
  const shared = new Set<string>();
  for (const m of listed) for (const h of m.hashes) shared.add(h);
  return {
    sharedCustomers: shared.size,
    matches: listed.map(({ creatorId, name, sharedCount }) => ({ creatorId, name, sharedCount })),
    belowThreshold,
  };
}

/**
 * Parse a Stan customer export, hash each email, count overlaps with the network and keep the
 * result. Under MIN_LIST_FOR_MATCHES distinct emails: counts only, nothing matched. Replaces
 * the previous import. Throws ApiFailure: unavailable (no salt), invalid_input
 * (no email column), rate_limited.
 */
export function connectStan(db: Db, csvText: string, now: Date = new Date()): StanResponse {
  const salt = requireSalt();
  const parsed = parseBuyerCsv(csvText, (email) => hashEmail(salt, email));
  if (!parsed) throw new ApiFailure("invalid_input", "No email column found. Add a header row with an Email column.", "csvText");
  // Only a file that parsed spends an upload slot.
  takeStanSlot();
  ensureSeedCustomers(db, salt);

  // Too small a list gets counts only: matching it would show who bought from whom.
  const found =
    parsed.hashes.length < MIN_LIST_FOR_MATCHES ? { sharedCustomers: 0, matches: [], belowThreshold: 0 } : matchStanHashes(db, parsed.hashes);
  const stored: StanStored = { uploadedAt: now.toISOString(), customers: parsed.hashes.length, sharedCustomers: found.sharedCustomers, matches: found.matches };
  setAppState(db, STAN_STATE_KEY, JSON.stringify(stored));
  return {
    rows: parsed.rows,
    customers: parsed.hashes.length,
    duplicates: parsed.duplicates,
    invalid: parsed.invalid,
    truncated: parsed.truncated,
    ...found,
  };
}

/** The last import's result, or null. */
export function getStanCustomers(db: Db): StanStored | null {
  const raw = getAppState(db, STAN_STATE_KEY);
  if (!raw) return null;
  try {
    const r = StanStoredSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}
