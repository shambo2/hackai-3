/**
 * QA: upgrading an EXISTING v2 database (migrations 1-2 + seed data, as `npm run seed`
 * produced before migration 3) through openDb. Data must survive, migration 3's
 * brief_items triggers must be live, and a reseed (`npm run seed` path) must still work.
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { insertGroundedBriefItems } from "./brief-items";
import { currentVersion, migrate, MIGRATIONS } from "./migrations";
import { openDb } from "./open";
import { resetAndSeed, seedDatabase } from "./seed";
import { buildSeedData, SEED_IDS } from "./seed-data";
import { seedLegacy } from "./test-utils";
import { insertAnswer, insertCheck, insertRoute } from "./queries";

const COUNTED = ["creators", "brands", "evidence", "ties", "checks", "routes", "answers", "brief_items"] as const;

let dir: string;
let file: string;

function counts(db: Database.Database): Record<string, number> {
  return Object.fromEntries(
    COUNTED.map((t) => [t, (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n]),
  );
}

function triggers(db: Database.Database): string[] {
  return (db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name").all() as { name: string }[]).map(
    (r) => r.name,
  );
}

/** Build a v2 DB by hand: migrations 1-2 only, then the seed, plus a legacy uncited brief row. */
function buildV2(): Record<string, number> {
  const db = new Database(file);
  db.pragma("foreign_keys = ON");
  for (const m of MIGRATIONS.filter((x) => x.version <= 2)) {
    db.exec(m.sql);
    db.pragma(`user_version = ${m.version}`);
  }
  expect(currentVersion(db)).toBe(2);
  // What `npm run seed` produced at v2: the brand network only, v2 columns only.
  seedLegacy(db, buildSeedData());
  // Allowed under v2 (no trigger yet): must be left untouched by migration 3.
  db.prepare("INSERT INTO brief_items (id, check_id, kind, text, citations_json) VALUES ('bi_legacy', ?, 'opener', 'legacy', '[]')").run(
    SEED_IDS.backgroundCheck,
  );
  const before = counts(db);
  db.close();
  return before;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-upgrade-"));
  file = path.join(dir, "app.db");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("migration 3 on an existing v2 database", () => {
  it("upgrades in place: version 3, data intact, legacy rows untouched, triggers present", () => {
    const before = buildV2();
    expect(before.creators).toBeGreaterThan(0);
    const db = openDb(file);
    try {
      expect(currentVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
      expect(currentVersion(db)).toBeGreaterThanOrEqual(3);
      expect(counts(db)).toEqual(before);
      expect(db.prepare("SELECT citations_json FROM brief_items WHERE id='bi_legacy'").get()).toEqual({ citations_json: "[]" });
      expect(triggers(db)).toEqual(["trg_brief_items_citations_insert", "trg_brief_items_citations_update", "trg_managerships_kind", "trg_managerships_kind_update"]);
      // Reopening is a no-op.
      db.close();
      const again = openDb(file);
      expect(currentVersion(again)).toBe(MIGRATIONS.at(-1)!.version);
      expect(counts(again)).toEqual(before);
      again.close();
    } finally {
      if (db.open) db.close();
    }
  });

  it("the upgraded DB's triggers reject bad citations and accept good ones", () => {
    buildV2();
    const db = openDb(file);
    try {
      const ins = db.prepare("INSERT INTO brief_items (id, check_id, kind, text, citations_json) VALUES (?, ?, 'ask_for', 't', ?)");
      let n = 0;
      for (const bad of ["[]", "not json", '{"a":1}', "[1]", '[" "]', '["ans_seed_ok", null]', '""']) {
        expect(() => ins.run(`bi_bad_${n++}`, SEED_IDS.backgroundCheck, bad), bad).toThrow(/non-empty JSON array of ids/);
      }
      ins.run("bi_good", SEED_IDS.backgroundCheck, '["ans_seed_ok"]');

      const upd = db.prepare("UPDATE brief_items SET citations_json = ? WHERE id = 'bi_good'");
      expect(() => upd.run("[]")).toThrow(/non-empty JSON array of ids/);
      upd.run('["ans_seed_ok","ans_seed_late"]');
      // Updating other columns of a legacy uncited row is still allowed (trigger is OF citations_json).
      db.prepare("UPDATE brief_items SET text = 'legacy edited' WHERE id = 'bi_legacy'").run();

      // The app write path works on the upgraded DB.
      const checkId = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal" }).id;
      const res = insertGroundedBriefItems(db, checkId, [
        { kind: "ask_for", text: "ok", citations: ["ev_lumen_invoice_1"] },
        { kind: "opener", text: "dropped", citations: ["ans_judgeB"] },
        { kind: "avoid", text: "dropped", citations: [] },
      ]);
      expect(res.kept.map((r) => r.text)).toEqual(["ok"]);
      expect(res.dropped.map((d) => d.reason)).toEqual(["unknown_citation", "no_citations"]);
    } finally {
      db.close();
    }
  });

  it("reseeding the upgraded DB (npm run seed path) succeeds and recreates exactly the triggers", () => {
    const before = buildV2();
    const db = openDb(file);
    try {
      const seeded = resetAndSeed(db);
      expect(seeded.creators).toBe(buildSeedData().creators.length);
      expect(seeded.creators).toBeGreaterThan(before.creators); // + the manager world
      expect(currentVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
      expect(triggers(db)).toEqual(["trg_brief_items_citations_insert", "trg_brief_items_citations_update", "trg_managerships_kind", "trg_managerships_kind_update"]);
      expect(counts(db).brief_items).toBe(0);
      // Twice in a row, as a demo reset would.
      resetAndSeed(db);
      expect(triggers(db)).toHaveLength(4);
    } finally {
      db.close();
    }
  });
});

describe("migration 5 (answers.again optional) on an existing v2 database", () => {
  it("keeps every answer, allows a null again, still rejects an unknown value", () => {
    buildV2();
    const db = openDb(file);
    try {
      const seeded = db.prepare("SELECT id, again, rate_range, note FROM answers ORDER BY id").all();
      expect(seeded.length).toBeGreaterThan(0);
      const cols = db.prepare("PRAGMA table_info(answers)").all() as { name: string; notnull: number }[];
      expect(cols.find((c) => c.name === "again")!.notnull).toBe(0);
      expect(cols.map((c) => c.name)).toContain("days_to_pay_label");
      const checkId = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal" }).id;
      const route = insertRoute(db, { checkId, insiderId: SEED_IDS.judgeB, path: [SEED_IDS.requester, SEED_IDS.judgeA, SEED_IDS.judgeB], score: 1, deadlineAt: null });
      const row = insertAnswer(db, { routeId: route.id, rateRange: "$2,000+" });
      expect(row.again).toBeNull();
      expect(db.prepare("SELECT again FROM answers WHERE id = ?").pluck().get(row.id)).toBeNull();
      expect(() =>
        db.prepare("INSERT INTO answers (id, route_id, again, created_at) VALUES ('ans_bad', ?, 'maybe', 'x')").run(route.id),
      ).toThrow(/CHECK/);
      // Seeded answers survived the table rebuild unchanged.
      expect(db.prepare("SELECT id, again, rate_range, note FROM answers WHERE id <> ? ORDER BY id").all(row.id)).toEqual(seeded);
    } finally {
      db.close();
    }
  });
});

describe("migration 7 (managers) on an existing v6 database", () => {
  const TABLES = ["creators", "brands", "evidence", "ties", "checks", "routes", "answers", "customers"] as const;
  /** customers is WITHOUT ROWID: order by its key instead. */
  const orderOf = (t: string) => (t === "customers" ? "creator_id, email_hash" : "rowid");

  function buildV6(): Record<string, unknown[]> {
    const db = new Database(file);
    db.pragma("foreign_keys = ON");
    for (const m of MIGRATIONS.filter((x) => x.version <= 6)) {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    }
    expect(currentVersion(db)).toBe(6);
    seedLegacy(db, buildSeedData());
    db.prepare("INSERT INTO customers (creator_id, email_hash, first_seen) VALUES (?, ?, ?)").run(SEED_IDS.requester, "a".repeat(64), "2026-12-01T00:00:00.000Z");
    const snap = Object.fromEntries(TABLES.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY ${orderOf(t)}`).all()]));
    db.close();
    return snap;
  }

  it("rebuilds brands + evidence without losing rows, order or foreign keys, and adds the new columns", () => {
    const before = buildV6();
    const db = openDb(file);
    try {
      expect(currentVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(db.pragma("foreign_key_check")).toEqual([]);
      for (const t of TABLES) {
        const after = db.prepare(`SELECT * FROM ${t} ORDER BY ${orderOf(t)}`).all() as Record<string, unknown>[];
        // Same rows, same order, same values for every old column.
        const old = before[t] as Record<string, unknown>[];
        expect(after.map((r) => Object.fromEntries(Object.keys(old[0] ?? {}).map((k) => [k, r[k]])))).toEqual(old);
      }
      // New defaults on old rows.
      expect(db.prepare("SELECT DISTINCT network FROM creators").pluck().all()).toEqual(["brands"]);
      expect(db.prepare("SELECT COUNT(*) FROM answers WHERE commission_range IS NOT NULL OR deals_came_in IS NOT NULL").pluck().get()).toBe(0);
      // Indexes recreated by the rebuild.
      const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name").pluck().all();
      expect(idx).toEqual(expect.arrayContaining(["idx_brands_parent", "idx_evidence_brand", "idx_evidence_creator", "idx_managerships_pair"]));

      // FKs still point at the rebuilt tables: cascades and rejections work.
      expect(() =>
        db.prepare("INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, weight) VALUES ('ev_x', 'cr_you', 'br_nope', 'post', 'x', 'a', 'a', 1)").run(),
      ).toThrow(/FOREIGN KEY/);
      // New enum values.
      db.prepare("INSERT INTO brands (id, name, domain, kind, parent_brand_id) VALUES ('br_m', 'M Mgmt', 'm.example', 'manager', NULL)").run();
      db.prepare("INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, weight) VALUES ('ev_c', 'cr_01', 'br_m', 'contract', 'x', 'a', 'a', 1)").run();
      expect(() =>
        db.prepare("INSERT INTO brands (id, name, domain, kind, parent_brand_id) VALUES ('br_m2', 'M2', 'm2.example', 'manager', 'br_lumen')").run(),
      ).toThrow(/CHECK/);
      expect(() => db.prepare("UPDATE answers SET deals_came_in = 'maybe' WHERE id = 'ans_seed_ok'").run()).toThrow(/CHECK/);
      // managerships: manager must be kind 'manager'.
      db.prepare("INSERT INTO managerships (id, creator_id, manager_id, signed_at) VALUES ('ms_1', 'cr_01', 'br_m', '2026-01-01')").run();
      expect(() =>
        db.prepare("INSERT INTO managerships (id, creator_id, manager_id, signed_at) VALUES ('ms_2', 'cr_01', 'br_lumen', '2026-01-01')").run(),
      ).toThrow(/kind manager/);
      // Deleting a brand still cascades to its evidence (FK clause survived the rename).
      db.prepare("DELETE FROM brands WHERE id = 'br_m'").run();
      expect(db.prepare("SELECT COUNT(*) FROM evidence WHERE id = 'ev_c'").pluck().get()).toBe(0);
      expect(db.prepare("SELECT COUNT(*) FROM managerships").pluck().get()).toBe(0);
    } finally {
      db.close();
    }
  });

  it("a failed FK check rolls the migration back and leaves foreign_keys on", () => {
    // Orphan evidence (inserted with FKs off) must make migration 7 refuse to commit.
    const db = new Database(file);
    for (const m of MIGRATIONS.filter((x) => x.version <= 6)) {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    }
    db.pragma("foreign_keys = OFF");
    db.prepare("INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, weight) VALUES ('ev_orphan', 'cr_gone', 'br_gone', 'post', 'x', 'a', 'a', 1)").run();
    db.pragma("foreign_keys = ON");
    try {
      expect(() => migrate(db)).toThrow(/foreign key violation/);
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(currentVersion(db)).toBe(6);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'managerships'").get()).toBeUndefined();
      expect(db.prepare("SELECT COUNT(*) FROM evidence").pluck().get()).toBe(1);
    } finally {
      db.close();
    }
  });
});

describe("migration 8 (managerships kind on UPDATE) on a copy of a seeded v7 database", () => {
  const SNAP = ["creators", "brands", "evidence", "answers", "managerships"] as const;
  const snapshot = (db: Database.Database) => Object.fromEntries(SNAP.map((t) => [t, db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]));

  /** Migrations 1-7 plus the full seed (manager world included), then the file is copied. */
  function buildV7Copy(): { copy: string; before: Record<string, unknown[]> } {
    const db = new Database(file);
    db.pragma("foreign_keys = ON");
    for (const m of MIGRATIONS.filter((x) => x.version <= 7)) {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    }
    expect(currentVersion(db)).toBe(7);
    seedDatabase(db, buildSeedData(), { emailSalt: null });
    // Under v7 an UPDATE can repoint a managership at a brand: the gap migration 8 closes.
    const ms = db.prepare("SELECT id, manager_id FROM managerships ORDER BY rowid LIMIT 1").get() as { id: string; manager_id: string };
    db.prepare("UPDATE managerships SET manager_id = 'br_lumen' WHERE id = ?").run(ms.id);
    db.prepare("UPDATE managerships SET manager_id = ? WHERE id = ?").run(ms.manager_id, ms.id);
    const before = snapshot(db);
    db.close();
    const copy = path.join(dir, "copy.db");
    fs.copyFileSync(file, copy);
    return { copy, before };
  }

  it("upgrades the copy to 10 (8: trigger, 9: domain_lookups, 10: evidence.source), keeps every row, and rejects repointing a managership at a non-manager", () => {
    const { copy, before } = buildV7Copy();
    const db = openDb(copy);
    try {
      expect(currentVersion(db)).toBe(10);
      // Migration 10 adds evidence.source; every old row is 'seed'.
      const evidence = (before.evidence as Record<string, unknown>[]).map((r) => ({ ...r, source: "seed" }));
      expect(snapshot(db)).toEqual({ ...before, evidence });
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'domain_lookups'").pluck().get()).toBe("domain_lookups");
      expect(triggers(db)).toContain("trg_managerships_kind_update");
      const ms = db.prepare("SELECT id, manager_id FROM managerships ORDER BY rowid LIMIT 1").get() as { id: string; manager_id: string };
      expect(() => db.prepare("UPDATE managerships SET manager_id = 'br_lumen' WHERE id = ?").run(ms.id)).toThrow(/kind manager/);
      // An agency is not a manager either; a missing brand is caught too (kind IS NULL).
      const agency = db.prepare("SELECT id FROM brands WHERE kind = 'agency' LIMIT 1").pluck().get() as string;
      expect(() => db.prepare("UPDATE managerships SET manager_id = ? WHERE id = ?").run(agency, ms.id)).toThrow(/kind manager/);
      expect(db.prepare("SELECT manager_id FROM managerships WHERE id = ?").pluck().get(ms.id)).toBe(ms.manager_id);
      // Repointing to another manager and updating other columns still work.
      const other = db.prepare("SELECT id FROM brands WHERE kind = 'manager' AND id <> ? LIMIT 1").pluck().get(ms.manager_id) as string;
      db.prepare("UPDATE managerships SET manager_id = ? WHERE id = ?").run(other, ms.id);
      db.prepare("UPDATE managerships SET ended_at = '2099-01-01' WHERE id = ?").run(ms.id);
      expect(db.prepare("SELECT manager_id FROM managerships WHERE id = ?").pluck().get(ms.id)).toBe(other);
      // Reopening is a no-op; the original v7 file was not touched.
      db.close();
      const again = openDb(copy);
      expect(currentVersion(again)).toBe(10);
      again.close();
      const orig = new Database(file, { readonly: true });
      expect(currentVersion(orig)).toBe(7);
      orig.close();
    } finally {
      if (db.open) db.close();
    }
  });
});

describe("migration 10 (evidence.source) on an existing v9 database", () => {
  it("keeps every evidence row and marks it 'seed'", () => {
    const db = new Database(file);
    db.pragma("foreign_keys = ON");
    for (const m of MIGRATIONS.filter((x) => x.version <= 9)) {
      db.exec(m.sql);
      db.pragma(`user_version = ${m.version}`);
    }
    seedLegacy(db, buildSeedData());
    const before = db.prepare("SELECT * FROM evidence ORDER BY rowid").all() as Record<string, unknown>[];
    expect(before.length).toBeGreaterThan(0);
    db.close();
    const up = openDb(file);
    try {
      expect(currentVersion(up)).toBe(10);
      const after = up.prepare("SELECT * FROM evidence ORDER BY rowid").all() as Record<string, unknown>[];
      expect(after).toEqual(before.map((r) => ({ ...r, source: "seed" })));
      expect(() => up.prepare("UPDATE evidence SET source = 'inbox' WHERE rowid = 1").run()).toThrow(/CHECK/);
    } finally {
      up.close();
    }
  });
});
