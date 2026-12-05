// Managers feature: the manager-world seed. Invented names, .example domains, a closed
// subgraph (no new path from the requester to any brand insider), and the shapes phase 1
// (check the manager who DM'd you) and phase 2 (find a manager through a referral) need.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findPaths, insiderScores } from "@/lib/graph";
import type { Db } from "./connection";
import { loadAllEvidenceInputs, loadTargetBrandIds, loadTieInputs } from "./graph-input";
import { listManagers, listManagershipsForManager } from "./queries";
import { resetAndSeed } from "./seed";
import { buildManagerWorld, buildSeedData, DEMO_NOW, SEED_IDS } from "./seed-data";
import { openTempDb } from "./test-utils";
import type { AnswerRow, CreatorRow } from "./types";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const NOW = new Date(DEMO_NOW);
const creators = () => db.prepare("SELECT * FROM creators").all() as CreatorRow[];
const managerIds = new Set([SEED_IDS.managerTop, SEED_IDS.managerRisky, SEED_IDS.managerMid]);

function answersFor(managerId: string): (AnswerRow & { insider_id: string })[] {
  return db
    .prepare(
      `SELECT a.*, r.insider_id FROM answers a JOIN routes r ON r.id = a.route_id JOIN checks c ON c.id = r.check_id
       WHERE c.brand_id = ? ORDER BY a.id`,
    )
    .all(managerId) as (AnswerRow & { insider_id: string })[];
}

describe("manager world seed", () => {
  it("is deterministic and appended after the brand network", () => {
    expect(buildManagerWorld()).toEqual(buildManagerWorld());
    const d = buildSeedData();
    const firstManagerCreator = d.creators.findIndex((c) => c.network === "managers");
    expect(d.creators.slice(firstManagerCreator).every((c) => c.network === "managers")).toBe(true);
  });

  it("has 3 managers on .example domains, no parents, with fictional .demo clients", () => {
    const managers = listManagers(db);
    expect(managers.map((m) => m.id).sort()).toEqual([...managerIds].sort());
    for (const m of managers) {
      expect(m.domain).toMatch(/^[a-z0-9-]+\.example$/);
      expect(m.parent_brand_id).toBeNull();
    }
    const mw = creators().filter((c) => c.network === "managers");
    expect(mw).toHaveLength(11);
    for (const c of mw) {
      expect(c.handle).toMatch(/^[a-z0-9._]+\.demo$/);
      expect(c.is_judge).toBe(0);
      expect(c.followers).toBeGreaterThanOrEqual(1000);
      expect(c.niche).toMatch(/^(beauty|fitness|food|tech)$/);
    }
    // Names never repeat a brand-network name.
    const names = creators().map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    // Emails in manager evidence use .example only.
    const details = db.prepare("SELECT detail FROM evidence WHERE brand_id IN (?, ?, ?)").pluck().all(...managerIds) as string[];
    for (const e of details.flatMap((d) => d.match(/[\w.+-]+@[\w.-]+/g) ?? [])) expect(e).toMatch(/\.example$/);
  });

  it("is a closed subgraph: manager-world ties touch only manager-world creators or the requester", () => {
    const net = new Map(creators().map((c) => [c.id, c.network]));
    for (const t of loadTieInputs(db)) {
      const a = net.get(t.aId);
      const b = net.get(t.bId);
      if (a === "managers" || b === "managers") {
        const other = a === "managers" ? t.bId : t.aId;
        expect(net.get(other) === "managers" || other === SEED_IDS.requester, t.id).toBe(true);
      }
    }
    // Manager-world creators hold no brand evidence; brand-network creators hold no manager evidence.
    const crossed = db
      .prepare(
        `SELECT COUNT(*) FROM evidence e JOIN creators c ON c.id = e.creator_id JOIN brands b ON b.id = e.brand_id
         WHERE (c.network = 'managers') <> (b.kind = 'manager')`,
      )
      .pluck()
      .get();
    expect(crossed).toBe(0);
  });

  it("adds no path from the requester to any brand insider through the manager world", () => {
    const paths = findPaths(loadTieInputs(db), SEED_IDS.requester);
    const net = new Map(creators().map((c) => [c.id, c.network]));
    for (const [target, p] of paths) {
      if (net.get(target) === "brands") {
        // Every path to a brand-network creator stays in the brand network.
        for (const id of p.nodes) expect(net.get(id), `${target} via ${id}`).toBe("brands");
      }
    }
    // Lumen insiders: the judge-slot path is unchanged.
    expect(paths.get(SEED_IDS.judgeB)!.nodes).toEqual([SEED_IDS.requester, SEED_IDS.judgeA, SEED_IDS.judgeB]);
  });

  it("phase 2: the top manager has 2-3 similar happy clients, one reachable in <=3 hops", () => {
    const me = creators().find((c) => c.id === SEED_IDS.requester)!;
    const byId = new Map(creators().map((c) => [c.id, c]));
    const similar = (c: CreatorRow) => c.niche === me.niche && c.followers >= me.followers * 0.5 && c.followers <= me.followers * 2;
    const happy = answersFor(SEED_IDS.managerTop).filter((a) => a.again === "yes" && similar(byId.get(a.insider_id)!));
    expect(happy.length).toBeGreaterThanOrEqual(2);
    expect(happy.length).toBeLessThanOrEqual(3);
    for (const a of happy) {
      expect(a.commission_range).toMatch(/^\d+-\d+%$/);
      expect(a.deals_came_in).toBe("yes");
      expect(a.rate_range).toBeNull();
    }
    const paths = findPaths(loadTieInputs(db), SEED_IDS.requester);
    const reach = paths.get(SEED_IDS.managerHappyClient);
    expect(reach).toBeDefined();
    expect(reach!.hopCount).toBeLessThanOrEqual(3);
    expect(reach!.nodes).toEqual([SEED_IDS.requester, SEED_IDS.managerMutual, SEED_IDS.managerHappyClient]);
    expect(happy.map((a) => a.insider_id)).toContain(SEED_IDS.managerHappyClient);
    // followers_at_signing is set for every client (readiness: "signed at ...").
    const ms = listManagershipsForManager(db, SEED_IDS.managerTop);
    expect(ms.length).toBeGreaterThanOrEqual(3);
    for (const m of ms) expect(m.followers_at_signing).toBeGreaterThan(0);
  });

  it("phase 1: the risky manager's clients name the red flags and would not sign again", () => {
    const answers = answersFor(SEED_IDS.managerRisky);
    expect(answers.length).toBeGreaterThanOrEqual(2);
    for (const a of answers) expect(a.again).toBe("no");
    const flags = answers.map((a) => a.red_flags ?? "").join(" ").toLowerCase();
    expect(flags).toContain("upfront fee");
    expect(flags).toContain("cut of self-found deals");
    expect(flags).toMatch(/24 months exclusive/);
    const contracts = db.prepare("SELECT detail FROM evidence WHERE brand_id = ? AND type = 'contract'").pluck().all(SEED_IDS.managerRisky) as string[];
    expect(contracts.length).toBeGreaterThanOrEqual(2);
    // The requester reaches a Starpath client in <=3 hops (a live phase-1 route).
    const p = findPaths(loadTieInputs(db), SEED_IDS.requester).get(SEED_IDS.managerRiskyClient);
    expect(p?.hopCount).toBeLessThanOrEqual(3);
  });

  it("the existing scorer ranks managers' insiders from contract evidence", () => {
    for (const id of managerIds) {
      const scores = insiderScores(loadAllEvidenceInputs(db), loadTargetBrandIds(db, id), NOW);
      expect(scores.length, id).toBeGreaterThan(0);
      for (const s of scores) expect(creators().find((c) => c.id === s.creatorId)!.network).toBe("managers");
      expect(scores[0].score).toBeGreaterThan(0);
    }
    // Family of a manager is just itself.
    expect(loadTargetBrandIds(db, SEED_IDS.managerTop)).toEqual([SEED_IDS.managerTop]);
  });

  it("brand answers carry no manager fields", () => {
    const n = db
      .prepare(
        `SELECT COUNT(*) FROM answers a JOIN routes r ON r.id = a.route_id JOIN checks c ON c.id = r.check_id JOIN brands b ON b.id = c.brand_id
         WHERE b.kind <> 'manager' AND (a.commission_range IS NOT NULL OR a.contract_length IS NOT NULL OR a.exit_terms IS NOT NULL OR a.deals_came_in IS NOT NULL)`,
      )
      .pluck()
      .get();
    expect(n).toBe(0);
  });

  it("reset restores the manager world", () => {
    db.prepare("DELETE FROM managerships").run();
    resetAndSeed(db);
    expect(db.prepare("SELECT COUNT(*) FROM managerships").pluck().get()).toBe(9);
    expect(listManagers(db)).toHaveLength(3);
  });
});
