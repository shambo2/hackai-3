import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "./connection";
import { expandBrandIds, findPaths, insiderScores, rankRoutes } from "@/lib/graph";
import { loadAllEvidenceInputs, loadBrandInputs, loadTargetBrandIds, loadTargetEvidenceInputs, loadTieInputs } from "./graph-input";
import { listAnswersForBrands, getBrandFamilyIds } from "./queries";
import { resetAndSeed } from "./seed";
import { buildSeedData, DEMO_NOW, SEED_IDS } from "./seed-data";
import { openTempDb } from "./test-utils";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;

describe("seed data", () => {
  it("is deterministic", () => {
    expect(buildSeedData()).toEqual(buildSeedData());
    const { db: db2, cleanup: c2 } = openTempDb();
    try {
      resetAndSeed(db2);
      for (const t of ["creators", "brands", "evidence", "ties", "checks", "answers"]) {
        expect(db2.prepare(`SELECT * FROM ${t} ORDER BY id`).all()).toEqual(db.prepare(`SELECT * FROM ${t} ORDER BY id`).all());
      }
      const routeCols = "id, check_id, insider_id, path_json, score, status, deadline_at";
      expect(db2.prepare(`SELECT ${routeCols} FROM routes ORDER BY id`).all()).toEqual(
        db.prepare(`SELECT ${routeCols} FROM routes ORDER BY id`).all(),
      );
    } finally {
      c2();
    }
  });

  it("reseeding is idempotent", () => {
    const before = count("ties");
    resetAndSeed(db);
    expect(count("ties")).toBe(before);
    expect(count("events")).toBe(0);
  });

  it("has counts in range", () => {
    const brandNet = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE network = 'brands'`).get() as { n: number }).n;
    expect(brandNet("creators")).toBe(41); // 40 + requester (brand network, F2)
    expect(count("creators")).toBe(52); // + 11 manager-world creators (managers feature)
    expect(count("brands")).toBe(11); // 8 brands/agencies + 3 managers
    expect(count("managerships")).toBe(9);
    expect(count("evidence")).toBeGreaterThanOrEqual(22);
    expect(count("evidence")).toBeLessThanOrEqual(38); // 25 brand + 10 manager-world
    expect(count("ties")).toBeGreaterThanOrEqual(110);
    expect(count("ties")).toBeLessThanOrEqual(135); // 120 brand + 12 manager-world
    expect(count("answers")).toBe(10); // 2 brand background + 8 manager client answers
  });

  it("covers every niche, tie type and evidence type; followers 1K-100K; Toronto-heavy", () => {
    const niches = db.prepare("SELECT DISTINCT niche FROM creators ORDER BY niche").all() as { niche: string }[];
    expect(niches.map((n) => n.niche)).toEqual(["beauty", "fitness", "food", "tech"]);
    const types = db.prepare("SELECT DISTINCT type FROM ties ORDER BY type").all() as { type: string }[];
    expect(types.map((t) => t.type)).toEqual(["community", "contact", "email", "met", "shared_buyers"]);
    const evTypes = db.prepare("SELECT DISTINCT type FROM evidence").all() as { type: string }[];
    expect(evTypes.map((t) => t.type).sort()).toEqual(expect.arrayContaining(["email", "invoice", "post"]));
    const bad = db.prepare("SELECT COUNT(*) n FROM creators WHERE followers < 1000 OR followers > 100000").get() as { n: number };
    expect(bad.n).toBe(0);
    const toronto = db.prepare("SELECT COUNT(*) n FROM creators WHERE city = 'Toronto'").get() as { n: number };
    expect(toronto.n / count("creators")).toBeGreaterThan(0.6);
    const invoices = db.prepare("SELECT * FROM evidence WHERE type='invoice'").all() as { amount_usd: number | null; days_to_pay: number | null }[];
    for (const i of invoices) {
      expect(i.amount_usd).toBeGreaterThan(0);
      expect(i.days_to_pay).not.toBeNull();
    }
  });

  it("handles are unmistakably fictional (.demo suffix) and unique", () => {
    const handles = (db.prepare("SELECT handle FROM creators").all() as { handle: string }[]).map((r) => r.handle);
    expect(handles).toHaveLength(52);
    for (const h of handles) expect(h).toMatch(/^[a-z0-9._]+\.demo$/);
  });

  it("uses .example domains only and has Lumen + Glow Agency", () => {
    const brands = db.prepare("SELECT * FROM brands").all() as { id: string; name: string; domain: string; kind: string; parent_brand_id: string | null }[];
    for (const b of brands) expect(b.domain).toMatch(/\.example$/);
    const lumen = brands.find((b) => b.id === SEED_IDS.lumen)!;
    const glow = brands.find((b) => b.id === SEED_IDS.glow)!;
    expect(lumen).toMatchObject({ name: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand" });
    expect(glow).toMatchObject({ name: "Glow Agency", domain: "glowagency.example", kind: "agency", parent_brand_id: SEED_IDS.lumen });
    const emails = (db.prepare("SELECT detail FROM evidence").all() as { detail: string }[])
      .flatMap((r) => r.detail.match(/[\w.+-]+@[\w.-]+/g) ?? []);
    for (const e of emails) expect(e).toMatch(/\.example$/);
  });

  it("every tie/evidence references existing rows; no self-ties; no duplicate pairs", () => {
    const fk = db.pragma("foreign_key_check") as unknown[];
    expect(fk).toEqual([]);
    const orphanTies = db.prepare(
      "SELECT COUNT(*) n FROM ties WHERE a_id NOT IN (SELECT id FROM creators) OR b_id NOT IN (SELECT id FROM creators)",
    ).get() as { n: number };
    expect(orphanTies.n).toBe(0);
    const orphanEv = db.prepare(
      "SELECT COUNT(*) n FROM evidence WHERE creator_id NOT IN (SELECT id FROM creators) OR brand_id NOT IN (SELECT id FROM brands)",
    ).get() as { n: number };
    expect(orphanEv.n).toBe(0);
    const self = db.prepare("SELECT COUNT(*) n FROM ties WHERE a_id = b_id").get() as { n: number };
    expect(self.n).toBe(0);
    const dup = db.prepare("SELECT COUNT(*) n FROM (SELECT a_id, b_id FROM ties GROUP BY a_id, b_id HAVING COUNT(*) > 1)").get() as { n: number };
    expect(dup.n).toBe(0);
    const isolated = db.prepare(
      "SELECT COUNT(*) n FROM creators c WHERE NOT EXISTS (SELECT 1 FROM ties t WHERE t.a_id = c.id OR t.b_id = c.id)",
    ).get() as { n: number };
    expect(isolated.n).toBe(0);
  });

  it("dates are relative to DEMO_NOW and never in the future", () => {
    const rows = db.prepare("SELECT first_at, last_at FROM evidence").all() as { first_at: string; last_at: string }[];
    for (const r of rows) {
      expect(Date.parse(r.last_at)).toBeLessThanOrEqual(Date.parse(DEMO_NOW));
      expect(Date.parse(r.first_at)).toBeLessThanOrEqual(Date.parse(r.last_at));
    }
  });

  it("judge slots: exactly two, Judge B has strong Lumen evidence", () => {
    const judges = db.prepare("SELECT id FROM creators WHERE is_judge = 1 ORDER BY id").all() as { id: string }[];
    expect(judges.map((j) => j.id)).toEqual([SEED_IDS.judgeA, SEED_IDS.judgeB]);
    const ev = loadTargetEvidenceInputs(db, SEED_IDS.lumen).filter((e) => e.creatorId === SEED_IDS.judgeB);
    expect(ev.map((e) => e.type).sort()).toEqual(["email", "invoice"]);
    expect(ev.find((e) => e.type === "invoice")).toMatchObject({ amountUsd: 1800, daysToPay: 58 });
    const judgeAEvidence = db.prepare("SELECT COUNT(*) n FROM evidence WHERE creator_id = ?").get(SEED_IDS.judgeA) as { n: number };
    expect(judgeAEvidence.n).toBe(0);
  });

  it("there is a <=3-hop path requester -> Judge A -> Judge B", () => {
    const paths = findPaths(loadTieInputs(db), SEED_IDS.requester);
    const p = paths.get(SEED_IDS.judgeB);
    expect(p).toBeDefined();
    expect(p!.hopCount).toBeLessThanOrEqual(3);
    expect(p!.nodes).toEqual([SEED_IDS.requester, SEED_IDS.judgeA, SEED_IDS.judgeB]);
  });

  it("rankRoutes selects Judge B first with Judge A as the mutual, 3 distinct first hops", () => {
    const now = new Date(DEMO_NOW);
    const targets = expandBrandIds(SEED_IDS.lumen, loadBrandInputs(db));
    expect(targets).toEqual(loadTargetBrandIds(db, SEED_IDS.lumen));
    const scores = insiderScores(loadAllEvidenceInputs(db), targets, now);
    expect(scores.map((s) => s.creatorId).sort()).toEqual(["cr_01", "cr_02", "cr_03", "cr_04", SEED_IDS.judgeB].sort());
    expect(scores[0].creatorId).toBe(SEED_IDS.judgeB);

    const paths = findPaths(loadTieInputs(db), SEED_IDS.requester);
    const { selected, queue, unreachable } = rankRoutes(scores, paths);
    expect(unreachable).toEqual([]);
    expect(selected).toHaveLength(3);
    expect(selected[0]).toMatchObject({ insiderId: SEED_IDS.judgeB, mutualId: SEED_IDS.judgeA, rank: 1 });
    expect(selected.map((r) => r.insiderId)).toEqual([SEED_IDS.judgeB, SEED_IDS.insiderStall, SEED_IDS.insiderLate]);
    expect(new Set(selected.map((r) => r.firstHop)).size).toBe(3);
    // Every selected route goes through a mutual (no cold direct asks).
    for (const r of selected) expect(r.mutualId).not.toBeNull();
    // The moderate-tie bonus shows up on the demo board.
    expect(selected.some((r) => r.path.bonusApplied)).toBe(true);
    // Weak direct ties exist but lose to 2-hop paths through a mutual.
    expect(paths.get("cr_03")!.direct).toBe(false);
    expect(paths.get("cr_02")!.direct).toBe(false);
    expect(queue.map((r) => r.insiderId)).toEqual(expect.arrayContaining(["cr_03", "cr_04"]));
  });

  it("recency decay matters: evidence spans 0-2 years and old evidence scores lower", () => {
    const ages = loadAllEvidenceInputs(db).map((e) => (Date.parse(DEMO_NOW) - Date.parse(e.lastAt)) / 86_400_000);
    expect(Math.min(...ages)).toBeLessThan(30);
    expect(Math.max(...ages)).toBeGreaterThan(540);
    expect(Math.max(...ages)).toBeLessThanOrEqual(730);
    for (const e of loadAllEvidenceInputs(db)) {
      expect(e.weight).toBeGreaterThan(0);
      expect(e.weight).toBeLessThanOrEqual(1);
    }
    // Dev's Lumen invoice is 480 days old: an invoice, yet ranked below a 55-day-old email+post.
    const scores = insiderScores(loadAllEvidenceInputs(db), loadTargetBrandIds(db, SEED_IDS.lumen), new Date(DEMO_NOW));
    const idx = (id: string) => scores.findIndex((s) => s.creatorId === id);
    expect(idx("cr_04")).toBeGreaterThan(idx("cr_03"));
  });

  it("has 2 background answers for Lumen, one contradicting (agency paid 97 days late)", () => {
    const answers = listAnswersForBrands(db, getBrandFamilyIds(db, SEED_IDS.lumen));
    expect(answers).toHaveLength(2);
    const byInsider = new Map(answers.map((a) => [a.insider_id, a]));
    expect(byInsider.get(SEED_IDS.insiderOnTime)).toMatchObject({ again: "yes", days_to_pay: 42, rate_range: "$1,500-$2,000 per reel" });
    const late = byInsider.get(SEED_IDS.insiderLate)!;
    expect(late).toMatchObject({ again: "no", days_to_pay: 97 });
    expect(late.note).toMatch(/agency paid 97 days late/i);
    const lateInvoice = db.prepare("SELECT * FROM evidence WHERE creator_id = ? AND type = 'invoice'").get(SEED_IDS.insiderLate) as { brand_id: string; days_to_pay: number };
    expect(lateInvoice).toMatchObject({ brand_id: SEED_IDS.glow, days_to_pay: 97 });
  });

  it("the positive background answer belongs to a creator on no live route (not the stall insider)", () => {
    const ok = listAnswersForBrands(db, getBrandFamilyIds(db, SEED_IDS.lumen)).find((a) => a.id === "ans_seed_ok")!;
    expect(ok.insider_id).toBe(SEED_IDS.insiderOnTime);
    expect(ok.insider_id).not.toBe(SEED_IDS.insiderStall);
    const scores = insiderScores(loadAllEvidenceInputs(db), loadTargetBrandIds(db, SEED_IDS.lumen), new Date(DEMO_NOW));
    const { selected, queue } = rankRoutes(scores, findPaths(loadTieInputs(db), SEED_IDS.requester));
    for (const r of [...selected, ...queue]) expect(r.path.nodes).not.toContain(SEED_IDS.insiderOnTime);
  });
});
