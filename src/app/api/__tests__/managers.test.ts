// Managers feature, route level: a manager check is created through POST /api/checks with
// kind "manager", its insiders are scored by the existing scorer from contract evidence, its
// board shows only the manager world, and the insider answers with commission as the one tap.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, InsiderPageSchema, MutualPageSchema, type ApiError } from "@/lib/api/contracts";
import { getAnswerForRoute, listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { CreatorRow } from "@/lib/db/types";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { GET as insiderPage } from "../a/[token]/route";
import { GET as mutualPage } from "../f/[token]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

async function newManagerCheck(name = "Starpath Talent Group") {
  const res = await createCheck(postReq("/api/checks", { brand: name, goal: "they sent me a DM", kind: "manager" }, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  return { checkId, routes: listRoutesForCheck(env.db, checkId) };
}

const network = (id: string) => (env.db.prepare("SELECT network FROM creators WHERE id = ?").pluck().get(id) as CreatorRow["network"]);

describe("manager checks", () => {
  it("creates a manager check: insiders from contract evidence, paths through the manager world", async () => {
    const { checkId, routes } = await newManagerCheck();
    expect(routes.length).toBeGreaterThan(0);
    expect(routes.map((r) => r.insider_id)).toContain(SEED_IDS.managerRiskyClient);
    for (const r of routes) {
      const path = JSON.parse(r.path_json) as string[];
      expect(path[0]).toBe(SEED_IDS.requester);
      for (const id of path.slice(1)) expect(network(id)).toBe("managers");
      expect(r.score).toBeGreaterThan(0);
    }
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
    expect(snap.target).toMatchObject({ id: SEED_IDS.managerRisky, kind: "manager", related: [] });
    // The map: requester + manager world + the manager node, nothing from the brand network.
    for (const n of snap.graph.nodes) {
      if (n.kind === "brand") expect(n.id).toBe(SEED_IDS.managerRisky);
      else if (n.kind === "creator") expect(network(n.id)).toBe("managers");
      else expect(n.id).toBe(SEED_IDS.requester);
    }
    expect(snap.graph.nodes.some((n) => n.id === SEED_IDS.judgeB)).toBe(false);
    expect(snap.insiders.flatMap((i) => i.evidence.map((e) => e.type))).toContain("contract");
    // Chips stay redacted before an answer: no terms leak.
    for (const e of snap.insiders.flatMap((i) => i.evidence)) {
      expect(e.redacted).toBe(true);
      expect(e.detail).not.toMatch(/\$|%/);
    }
    // No AI step is claimed for managers yet.
    expect(env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type = 'ai.step'").pluck().get(checkId)).toBe(0);
  });

  it("brand stays the default; a manager name is not a brand and vice versa", async () => {
    const asBrand = await createCheck(postReq("/api/checks", { brand: "Starpath Talent Group", goal: "x" }, presenter));
    expect(asBrand.status).toBe(404);
    const asManager = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "x", kind: "manager" }, presenter));
    expect(asManager.status).toBe(404);
    expect((await body<ApiError>(asManager)).error.code).toBe("not_found");
    const bad = await createCheck(postReq("/api/checks", { brand: "Starpath Talent Group", goal: "x", kind: "talent" }, presenter));
    expect(bad.status).toBe(400);
    // Manager by domain works too.
    expect((await newManagerCheck("starpathtalent.example")).routes.length).toBeGreaterThan(0);
  });

  it("insider page asks manager questions; commission is the one required tap; fields are stored", async () => {
    const { routes } = await newManagerCheck();
    const route = routes.find((r) => r.insider_id === SEED_IDS.managerRiskyClient)!;
    const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(`/api/a/${route.token_insider}`), ctx({ token: route.token_insider }))));
    if (page.state === "waiting") throw new Error("expected a ready page");
    // The kind comes from the target row, not the goal text ("they sent me a DM").
    expect(page.brand.kind).toBe("manager");
    if (route.token_mutual) {
      const f = MutualPageSchema.parse(await body(await mutualPage(getReq(""), ctx({ token: route.token_mutual }))));
      if (f.state === "waiting") throw new Error("expected a ready page");
      expect(f.brand.kind).toBe("manager");
    }
    expect(page.questions[0].field).toBe("commission_range");
    expect(page.questions.map((q) => q.field)).toEqual(["commission_range", "contract_length", "exit_terms", "deals_came_in", "again"]);

    // A brand-style answer (rate only) is rejected on a manager check.
    const rateOnly = await answer(postReq(`/api/routes/${route.token_insider}/answer`, { rateRange: "$500-$1,500" }), ctx({ token: route.token_insider }));
    expect(rateOnly.status).toBe(400);
    expect((await body<ApiError>(rateOnly)).error.field).toBe("commissionRange");
    const tooLong = await answer(
      postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "x".repeat(500) }),
      ctx({ token: route.token_insider }),
    );
    expect(tooLong.status).toBe(400);

    const ok = await answer(
      postReq(`/api/routes/${route.token_insider}/answer`, {
        commissionRange: "30% or more",
        contractLength: "24 months or more",
        exitTerms: "Had to pay to leave",
        dealsCameIn: "no",
        again: "no",
        redFlags: "Upfront fee",
      }),
      ctx({ token: route.token_insider }),
    );
    expect(ok.status).toBe(200);
    const row = getAnswerForRoute(env.db, route.id)!;
    expect(row).toMatchObject({ commission_range: "30% or more", contract_length: "24 months or more", exit_terms: "Had to pay to leave", deals_came_in: "no", again: "no", rate_range: null });
    // Double answer -> 409.
    const again = await answer(postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "15-19%" }), ctx({ token: route.token_insider }));
    expect(again.status).toBe(409);
    // The board's answer carries the manager fields.
    const ev = env.db.prepare("SELECT payload_json FROM events WHERE type = 'route.answered' ORDER BY id DESC LIMIT 1").pluck().get() as string;
    expect(JSON.parse(ev).answer).toMatchObject({ commissionRange: "30% or more", contractLength: "24 months or more", dealsCameIn: "no" });
  });

  it("a brand check still requires the rate (commission alone is not enough)", async () => {
    const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
    const { checkId } = await body<{ checkId: string }>(res);
    const route = listRoutesForCheck(env.db, checkId)[0];
    const r = await answer(postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "15-19%" }), ctx({ token: route.token_insider }));
    expect(r.status).toBe(400);
    expect((await body<ApiError>(r)).error.field).toBe("rateRange");
    const none = await answer(postReq(`/api/routes/${route.token_insider}/answer`, {}), ctx({ token: route.token_insider }));
    expect(none.status).toBe(400);
    expect((await body<ApiError>(none)).error.field).toBe("rateRange");
  });
});
