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
import { currentVersion, MIGRATIONS } from "./migrations";
import { openDb } from "./open";
import { resetAndSeed, seedDatabase } from "./seed";
import { SEED_IDS } from "./seed-data";
import { insertCheck } from "./queries";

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
  seedDatabase(db);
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
      expect(triggers(db)).toEqual(["trg_brief_items_citations_insert", "trg_brief_items_citations_update"]);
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
      expect(seeded.creators).toBe(before.creators);
      expect(currentVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
      expect(triggers(db)).toEqual(["trg_brief_items_citations_insert", "trg_brief_items_citations_update"]);
      expect(counts(db).brief_items).toBe(0);
      // Twice in a row, as a demo reset would.
      resetAndSeed(db);
      expect(triggers(db)).toHaveLength(2);
    } finally {
      db.close();
    }
  });
});
