import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { currentVersion, dropAll, migrate, MIGRATIONS } from "./migrations";
import { getBrandFamilyIds, getRouteByInsiderToken, insertAnswer, insertCheck, insertRoute, listDueRoutes, updateRouteStatus } from "./queries";
import { resetAndSeed } from "./seed";
import { openTempDb } from "./test-utils";
import type { Db } from "./connection";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
});
afterEach(() => cleanup());

const tableNames = (d: Db) =>
  (d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);

const columns = (d: Db, t: string) =>
  (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);

describe("schema", () => {
  it("has exactly the Build Plan tables and columns", () => {
    expect(tableNames(db)).toEqual(
      ["answers", "app_state", "brands", "brief_items", "checks", "creators", "customers", "domain_lookups", "events", "evidence", "managerships", "routes", "ties"],
    );
    expect(columns(db, "creators")).toEqual(["id", "name", "handle", "niche", "followers", "city", "is_judge", "token", "network"]);
    expect(columns(db, "brands")).toEqual(["id", "name", "domain", "kind", "parent_brand_id"]);
    expect(columns(db, "evidence")).toEqual(["id", "creator_id", "brand_id", "type", "detail", "first_at", "last_at", "amount_usd", "days_to_pay", "weight", "source"]);
    expect(columns(db, "ties")).toEqual(["id", "a_id", "b_id", "type", "weight", "detail"]);
    expect(columns(db, "checks")).toEqual(["id", "requester_id", "brand_id", "goal", "offer_text", "status", "created_at"]);
    expect(columns(db, "routes")).toEqual(["id", "check_id", "insider_id", "path_json", "score", "status", "token_mutual", "token_insider", "deadline_at"]);
    expect(columns(db, "answers")).toEqual(["id", "route_id", "rate_range", "days_to_pay", "contact", "again", "red_flags", "note", "created_at", "days_to_pay_label",
      "commission_range", "contract_length", "exit_terms", "deals_came_in"]);
    // Managers feature (migration 7).
    expect(columns(db, "managerships")).toEqual(["id", "creator_id", "manager_id", "signed_at", "ended_at", "followers_at_signing"]);
    expect(columns(db, "brief_items")).toEqual(["id", "check_id", "kind", "text", "citations_json"]);
    expect(columns(db, "events")).toEqual(["id", "check_id", "ts", "type", "payload_json"]);
    // F14 (migration 6): hashes only, never a raw email column.
    expect(columns(db, "customers")).toEqual(["creator_id", "email_hash", "first_seen"]);
    // Offer check domain registration cache (migration 9; survives reset like llm_cache).
    expect(columns(db, "domain_lookups")).toEqual(["domain", "status", "registered_at", "checked_at"]);
  });

  it("has the required indexes", () => {
    const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all() as { name: string }[]).map((r) => r.name);
    for (const n of ["idx_ties_a", "idx_ties_b", "idx_evidence_brand", "idx_events_check_id"]) expect(idx).toContain(n);
  });

  it("migrate is idempotent and dropAll resets", () => {
    expect(currentVersion(db)).toBe(MIGRATIONS.at(-1)!.version);
    expect(migrate(db)).toEqual([]);
    dropAll(db);
    // Caches survive a reset on purpose (domain_lookups, like llm_cache): every app table is gone.
    expect(tableNames(db)).toEqual(["domain_lookups"]);
    expect(currentVersion(db)).toBe(0);
    expect(migrate(db)).toEqual(MIGRATIONS.map((m) => m.version));
  });

  it("enforces enums, self-ties and FKs with CHECK/FK constraints", () => {
    resetAndSeed(db);
    expect(() => db.prepare("INSERT INTO brands (id,name,domain,kind) VALUES ('x','X','x.example','studio')").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO ties (id,a_id,b_id,type,weight,detail) VALUES ('t','cr_01','cr_01','met',0.5,'')").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO ties (id,a_id,b_id,type,weight,detail) VALUES ('t','cr_01','cr_02','met',1.5,'')").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO ties (id,a_id,b_id,type,weight,detail) VALUES ('t','cr_01','cr_02','dm',0.5,'')").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO evidence (id,creator_id,brand_id,type,detail,first_at,last_at,weight) VALUES ('e','nobody','br_lumen','post','', '', '', 1)").run()).toThrow(/FOREIGN KEY/);
    expect(() => db.prepare("UPDATE evidence SET source='inbox' WHERE id='ev_03'").run()).toThrow(/CHECK/);
    expect(db.prepare("SELECT DISTINCT source FROM evidence").pluck().all()).toEqual(["seed"]);
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel deal" });
    expect(() => db.prepare("UPDATE checks SET status='weird' WHERE id=?").run(check.id)).toThrow(/CHECK/);
    const route = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_a", "cr_judge_b"], score: 0.8 });
    expect(() => db.prepare("UPDATE routes SET status='lost' WHERE id=?").run(route.id)).toThrow(/CHECK/);
    expect(() => insertAnswer(db, { routeId: route.id, again: "maybe" as never })).toThrow(/CHECK/);
  });
});

describe("queries", () => {
  beforeEach(() => {
    resetAndSeed(db);
  });

  it("resolves Lumen and Glow Agency to the same target family", () => {
    expect(getBrandFamilyIds(db, "br_lumen")).toEqual(["br_glow", "br_lumen"]);
    expect(getBrandFamilyIds(db, "br_glow")).toEqual(["br_glow", "br_lumen"]);
    expect(getBrandFamilyIds(db, "br_kettle")).toEqual(["br_kettle"]);
    expect(getBrandFamilyIds(db, "nope")).toEqual([]);
  });

  it("route tokens are unique, URL-safe and >=128 bits", () => {
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "g" });
    const r = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_a", "cr_judge_b"], score: 1 });
    for (const t of [r.token_mutual, r.token_insider]) {
      expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(Buffer.from(t, "base64url").length * 8).toBeGreaterThanOrEqual(128);
    }
    expect(r.token_mutual).not.toBe(r.token_insider);
    expect(getRouteByInsiderToken(db, r.token_insider)?.id).toBe(r.id);
  });

  it("compare-and-set status update rejects a second answer transition; answers are unique per route", () => {
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "g" });
    const r = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_a", "cr_judge_b"], score: 1, deadlineAt: "2026-12-05T17:00:45.000Z" });
    expect(listDueRoutes(db, "2026-12-05T17:00:44.000Z")).toHaveLength(0);
    expect(listDueRoutes(db, "2026-12-05T17:00:45.000Z").map((x) => x.id)).toEqual([r.id]);
    expect(updateRouteStatus(db, r.id, "answered", ["pending", "forwarded"])).toBe(true);
    expect(updateRouteStatus(db, r.id, "answered", ["pending", "forwarded"])).toBe(false);
    insertAnswer(db, { routeId: r.id, again: "yes" });
    expect(() => insertAnswer(db, { routeId: r.id, again: "yes" })).toThrow(/UNIQUE/);
  });
});
