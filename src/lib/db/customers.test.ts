import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./connection";
import {
  countCustomers,
  countSharedBuyers,
  emailHashSalt,
  ensureSeedCustomers,
  hashEmail,
  insertCustomerHashes,
  normalizeEmail,
  saltFingerprint,
} from "./customers";
import { resetAndSeed } from "./seed";
import { buildSampleBuyersCsv, buildSeedBuyerLists, SAMPLE_MATCH_CREATOR, SAMPLE_MATCH_SHARED } from "./seed-customers";
import { buildSeedData, SEED_IDS } from "./seed-data";
import { openTempDb } from "./test-utils";

const SALT = "unit-test-salt-not-a-real-secret-1";
const OTHER_SALT = "another-test-salt-not-real-22222";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
});
afterEach(() => cleanup());

/** Every TEXT value in every table, for "no raw email anywhere" checks. */
function allDbText(d: Db): string {
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => JSON.stringify(d.prepare(`SELECT * FROM "${t}"`).all())).join("\n");
}

describe("email hashing", () => {
  it("normalizes lower(trim(email)) and rejects junk", () => {
    expect(normalizeEmail("  Nina.Arkwell100@Mail.Example ")).toBe("nina.arkwell100@mail.example");
    expect(normalizeEmail("mailto:a@b.example")).toBe("a@b.example");
    expect(normalizeEmail("<a@b.example>")).toBe("a@b.example");
    for (const bad of ["", "   ", "not-an-email", "a@b", "@b.example", "a@@b.example", "a b@c.example", `${"x".repeat(250)}@b.example`]) {
      expect(normalizeEmail(bad), bad).toBeNull();
    }
  });

  it("is HMAC-SHA256 hex, salt-dependent and stable", () => {
    const h = hashEmail(SALT, "a@b.example");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashEmail(SALT, "a@b.example")).toBe(h);
    expect(hashEmail(OTHER_SALT, "a@b.example")).not.toBe(h);
    expect(hashEmail(SALT, normalizeEmail(" A@B.EXAMPLE ")!)).toBe(h);
    expect(saltFingerprint(SALT)).not.toContain(SALT);
  });

  it("treats an unset or short salt as missing", () => {
    expect(emailHashSalt({})).toBeNull();
    expect(emailHashSalt({ EMAIL_HASH_SALT: "" })).toBeNull();
    expect(emailHashSalt({ EMAIL_HASH_SALT: "short" })).toBeNull();
    expect(emailHashSalt({ EMAIL_HASH_SALT: SALT })).toBe(SALT);
  });

  it("the customers table refuses anything but a 64-hex hash (no raw email can land there)", () => {
    resetAndSeed(db, { emailSalt: null });
    const ins = db.prepare("INSERT INTO customers (creator_id, email_hash, first_seen) VALUES (?, ?, ?)");
    expect(() => ins.run(SEED_IDS.requester, "nina@mail.example", "2026-12-05")).toThrow(/CHECK/);
    expect(() => ins.run(SEED_IDS.requester, "A".repeat(64), "2026-12-05")).toThrow(/CHECK/);
    expect(() => ins.run(SEED_IDS.requester, "a".repeat(64), "2026-12-05")).not.toThrow();
  });
});

describe("seeded buyer lists", () => {
  it("are deterministic, fictional (.example) and sized to the seeded shared_buyers ties", () => {
    const data = buildSeedData();
    const a = buildSeedBuyerLists(data);
    expect(buildSeedBuyerLists(data)).toEqual(a);
    for (const list of a.byCreator.values()) {
      for (const e of list) expect(e).toMatch(/^[a-z]+\.[a-z]+\d+@[a-z]+\.example$/);
      expect(new Set(list).size).toBe(list.length);
    }
    // Brand network only: manager-world creators get no seeded buyers (managers feature).
    expect(a.byCreator.size).toBe(data.creators.filter((c) => c.network === "brands").length);
    const youMaya = a.shared.get(`cr_05|${SEED_IDS.requester}`) ?? a.shared.get(`${SEED_IDS.requester}|cr_05`);
    expect(youMaya).toHaveLength(14);
  });

  it("are stored hashed only, with the seeded overlap (you and Maya share 14)", () => {
    const counts = resetAndSeed(db, { emailSalt: SALT });
    expect(counts.customers).toBeGreaterThan(500);
    expect(countCustomers(db)).toBe(counts.customers);
    expect(countSharedBuyers(db, SEED_IDS.requester)).toEqual([{ creatorId: "cr_05", name: "Maya Lindqvist", shared: 14 }]);
    expect(countSharedBuyers(db, "cr_02")).toEqual(expect.arrayContaining([{ creatorId: "cr_06", name: "Kofi Mensah", shared: 22 }]));
    expect(countSharedBuyers(db, SAMPLE_MATCH_CREATOR).some((r) => r.creatorId === SEED_IDS.requester)).toBe(false);

    const text = allDbText(db);
    for (const list of buildSeedBuyerLists(buildSeedData()).byCreator.values()) {
      for (const e of list) expect(text.includes(e)).toBe(false);
    }
    expect(text).not.toMatch(/@(mail|inbox|post|shopper)\.example/);
    expect(text).not.toContain(SALT);
  });

  it("are skipped without a salt and rebuilt when the salt appears or changes", () => {
    expect(resetAndSeed(db, { emailSalt: null }).customers).toBe(0);
    expect(ensureSeedCustomers(db, SALT)).toBe(true);
    const n = countCustomers(db);
    expect(n).toBeGreaterThan(500);
    expect(ensureSeedCustomers(db, SALT)).toBe(false); // same salt: no-op
    insertCustomerHashes(db, SEED_IDS.requester, [hashEmail(SALT, "late@mail.example")], "2026-12-05");
    expect(ensureSeedCustomers(db, OTHER_SALT)).toBe(true); // old hashes can never match again
    expect(countCustomers(db)).toBe(n);
    expect(countSharedBuyers(db, SEED_IDS.requester)).toEqual([{ creatorId: "cr_05", name: "Maya Lindqvist", shared: 14 }]);
  });

  it("insert is idempotent per (creator, hash)", () => {
    resetAndSeed(db, { emailSalt: null });
    const hs = [hashEmail(SALT, "a@b.example"), hashEmail(SALT, "c@d.example")];
    expect(insertCustomerHashes(db, SEED_IDS.requester, hs, "2026-12-05")).toBe(2);
    expect(insertCustomerHashes(db, SEED_IDS.requester, hs, "2026-12-06")).toBe(0);
    expect(countCustomers(db, SEED_IDS.requester)).toBe(2);
  });
});

describe("public/sample-buyers.csv", () => {
  it("matches the generator (run `npx tsx scripts/gen-sample-buyers.ts` after seed changes)", () => {
    const file = fs.readFileSync(path.resolve(__dirname, "../../../public/sample-buyers.csv"), "utf8");
    expect(file).toBe(buildSampleBuyersCsv(buildSeedBuyerLists(buildSeedData())));
  });

  it("uses only fictional .example addresses and includes the match creator's buyers", () => {
    const file = fs.readFileSync(path.resolve(__dirname, "../../../public/sample-buyers.csv"), "utf8");
    const emails = file.match(/[\w.+-]+@[\w.-]+/g) ?? [];
    expect(emails.length).toBeGreaterThan(50);
    for (const e of emails) expect(e.toLowerCase()).toMatch(/\.example$/);
    const ravi = buildSeedBuyerLists(buildSeedData()).own.get(SAMPLE_MATCH_CREATOR)!;
    const lower = file.toLowerCase();
    expect(ravi.filter((e) => lower.includes(e))).toHaveLength(SAMPLE_MATCH_SHARED);
  });
});
