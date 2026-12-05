// Hashed buyer lists (F14, migration 6). The only form an email takes past the request
// handler is HMAC-SHA256(EMAIL_HASH_SALT, lower(trim(email))) as lowercase hex. Raw
// addresses are never stored, logged, emitted or returned.
//
// Salt changes make every stored hash useless (they can no longer match a new upload), so
// app_state keeps a fingerprint of the salt the table was built with; ensureSeedCustomers
// rebuilds the seeded lists when it differs (or after a seed run without a salt).
import { createHmac } from "node:crypto";
import type { Db } from "./open";
import { getAppState, setAppState } from "./queries";
import { buildSeedBuyerLists } from "./seed-customers";
import { buildSeedData, DEMO_NOW, type SeedData } from "./seed-data";

/** A shorter salt is treated as unset (a short key makes dictionary attacks cheap). */
export const MIN_SALT_LENGTH = 16;
const SALT_FP_KEY = "customers_salt_fp";
const MAX_EMAIL_LENGTH = 254;
const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/** EMAIL_HASH_SALT from env, or null when unset or too short. Never logged. */
export function emailHashSalt(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.EMAIL_HASH_SALT?.trim() ?? "";
  return s.length >= MIN_SALT_LENGTH ? s : null;
}

/** lower(trim(email)), optional `mailto:` / `<...>` stripped; null when not a plausible address. */
export function normalizeEmail(raw: string): string | null {
  let s = raw.trim().toLowerCase();
  if (s.startsWith("mailto:")) s = s.slice(7);
  if (s.startsWith("<") && s.endsWith(">")) s = s.slice(1, -1).trim();
  if (!s || s.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(s)) return null;
  return s;
}

/** HMAC-SHA256(salt, normalizedEmail), 64 lowercase hex chars. Pass a normalizeEmail() result. */
export function hashEmail(salt: string, normalizedEmail: string): string {
  return createHmac("sha256", salt).update(normalizedEmail, "utf8").digest("hex");
}

/** Short, non-reversible id of the salt (HMAC of a constant), kept in app_state. */
export function saltFingerprint(salt: string): string {
  return createHmac("sha256", salt).update("customers-salt-fingerprint/v1", "utf8").digest("hex").slice(0, 16);
}

/** Insert hashes for one creator; existing (creator, hash) pairs are left as they are. Returns rows added. */
export function insertCustomerHashes(db: Db, creatorId: string, hashes: Iterable<string>, firstSeen: string): number {
  const ins = db.prepare("INSERT OR IGNORE INTO customers (creator_id, email_hash, first_seen) VALUES (?, ?, ?)");
  let added = 0;
  for (const h of hashes) added += ins.run(creatorId, h, firstSeen).changes;
  return added;
}

export function countCustomers(db: Db, creatorId?: string): number {
  const row = creatorId
    ? db.prepare("SELECT COUNT(*) AS n FROM customers WHERE creator_id = ?").get(creatorId)
    : db.prepare("SELECT COUNT(*) AS n FROM customers").get();
  return (row as { n: number }).n;
}

/** Shared buyer counts between `creatorId` and every other creator with at least one in common. */
export function countSharedBuyers(db: Db, creatorId: string): { creatorId: string; name: string; shared: number }[] {
  return db
    .prepare(
      `SELECT o.creator_id AS creatorId, c.name AS name, COUNT(*) AS shared
         FROM customers me
         JOIN customers o ON o.email_hash = me.email_hash AND o.creator_id <> me.creator_id
         JOIN creators c ON c.id = o.creator_id
        WHERE me.creator_id = ?
        GROUP BY o.creator_id
        ORDER BY shared DESC, c.name ASC, o.creator_id ASC`,
    )
    .all(creatorId) as { creatorId: string; name: string; shared: number }[];
}

/** Hash and insert the fictional seeded buyer lists. Returns rows inserted. */
export function seedCustomers(db: Db, salt: string, data: Pick<SeedData, "creators" | "ties"> = buildSeedData()): number {
  const lists = buildSeedBuyerLists(data);
  let n = 0;
  db.transaction(() => {
    for (const [creatorId, emails] of lists.byCreator) {
      n += insertCustomerHashes(db, creatorId, emails.map((e) => hashEmail(salt, e)), DEMO_NOW);
    }
    setAppState(db, SALT_FP_KEY, saltFingerprint(salt));
  })();
  return n;
}

/**
 * Make sure the seeded buyer lists are hashed with the CURRENT salt. No-op when they are.
 * Otherwise (seeded without a salt, or the salt changed) every customers row is dropped,
 * since old hashes can never match again, and the seed lists are re-inserted. Returns true
 * when it rebuilt.
 */
export function ensureSeedCustomers(db: Db, salt: string): boolean {
  if (getAppState(db, SALT_FP_KEY) === saltFingerprint(salt)) return false;
  db.transaction(() => {
    db.prepare("DELETE FROM customers").run();
    seedCustomers(db, salt);
  })();
  return true;
}
