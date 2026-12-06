// Managers phase 1, end to end through the API (DEMO_MODE): a Starpath manager check has one
// route that never stalls, the client's answer closes it, the scheduler writes a grounded
// manager brief (synthesizeManagerBrief), and the rehearsed Starpath pitch comes back with
// fee / exclusive contract / self-found cut Contradicted, each with citations (checkManagerOffer).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, type OfferFlag } from "@/lib/api/contracts";
import { listCitableIdsForCheck, listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { configureLlm } from "@/lib/llm";
import type { LlmLogEvent } from "@/lib/llm/logger";
import { DEMO_MANAGER_ENTITIES, DEMO_MANAGER_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { briefDueAt, settleBriefs } from "@/lib/server/brief";
import { listCitableIdsForOfferCheck } from "@/lib/server/synthesis-input";
import { schedulerTick } from "@/lib/server/scheduler";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as adminStall } from "../admin/stall/route";
import { POST as adminTrigger } from "../admin/trigger-answer/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
let calls: string[];
beforeEach(() => {
  // Demo timers on (as in a real run): stall after 100 s, late answer after 110 s, brief 1 s after.
  env = setupApiTest({ DEMO_STALL_AFTER_MS: "100000", DEMO_LATE_ANSWER_AFTER_MS: "110000", DEMO_BRIEF_SETTLE_MS: "1000" });
  calls = [];
  configureLlm({ logger: (e: LlmLogEvent) => calls.push(e.call) });
});
afterEach(async () => {
  await env.restore();
});

const at = (t0: string, ms: number) => new Date(Date.parse(t0) + ms);
const eventCount = (checkId: string, type: string) =>
  env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type = ?").pluck().get(checkId, type) as number;

async function snapshot(checkId: string) {
  return BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
}

describe("manager check reaches a brief and an offer check", () => {
  it("one route, no stall, answer -> grounded manager brief -> offer flags contradicted with citations", async () => {
    // The home form sends exactly this goal for managers (DEFAULT_MANAGER_GOAL).
    const res = await createCheck(
      postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter),
    );
    expect(res.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(res);
    const routes = listRoutesForCheck(env.db, checkId);
    expect(routes).toHaveLength(1);
    const route = routes[0];
    expect(route.insider_id).toBe(SEED_IDS.managerRiskyClient);
    expect(route.deadline_at).toBeNull(); // no demo stall on a manager check
    const t0 = env.db.prepare("SELECT created_at FROM checks WHERE id = ?").pluck().get(checkId) as string;

    // Well past every demo timer: nothing stalls, reroutes or answers by script.
    schedulerTick(env.db, at(t0, 300_000));
    expect(listRoutesForCheck(env.db, checkId).map((r) => r.status)).toEqual(["pending"]);
    for (const t of ["route.stalled", "route.rerouted", "route.answered", "brief.ready"]) expect(eventCount(checkId, t)).toBe(0);
    expect(briefDueAt(env.db, checkId)).toBeNull();

    // /admin cannot stall it or fire the scripted answers on it either.
    expect((await adminStall(postReq("/api/admin/stall", { checkId }, adminHeaders))).status).toBe(409);
    expect((await adminTrigger(postReq("/api/admin/trigger-answer", { checkId, who: "late" }, adminHeaders))).status).toBe(409);
    expect((await adminTrigger(postReq("/api/admin/trigger-answer", { checkId, who: "judge_b" }, adminHeaders))).status).toBe(404);
    expect(listRoutesForCheck(env.db, checkId)[0].status).toBe("pending");

    // The client answers on their phone.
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
    const { answerId } = await body<{ answerId: string }>(ok);

    // Brief auto-builds DEMO_BRIEF_SETTLE_MS after the route closes.
    const due = briefDueAt(env.db, checkId);
    expect(due).not.toBeNull();
    schedulerTick(env.db, at(due!, -1));
    await settleBriefs();
    expect(eventCount(checkId, "brief.ready")).toBe(0);
    schedulerTick(env.db, new Date(due!));
    await settleBriefs();
    expect(eventCount(checkId, "brief.ready")).toBe(1);
    expect(calls).toContain("synthesizeManagerBrief");
    expect(calls).not.toContain("synthesizeBrief");
    expect(calls).not.toContain("draftIntro");

    const snap = await snapshot(checkId);
    expect(snap.check.status).toBe("complete");
    expect(snap.brief.ready).toBe(true);
    expect(snap.brief.items.length).toBeGreaterThan(0);
    const citable = listCitableIdsForCheck(env.db, checkId);
    for (const item of snap.brief.items) {
      expect(item.citations.length).toBeGreaterThan(0);
      for (const c of item.citations) expect(citable.has(c.id)).toBe(true);
    }
    const texts = snap.brief.items.map((i) => i.text).join("\n");
    expect(texts).toMatch(/commission/i);
    expect(texts).toMatch(/upfront fee/i);
    // The live answer is cited.
    expect(snap.brief.items.some((i) => i.citations.some((c) => c.id === answerId))).toBe(true);
    const step = snap.aiSteps.find((s) => s.id === "ai_brief");
    expect(step).toMatchObject({ step: "synthesizeBrief", source: "demo" });
    expect(snap.aiSteps.find((s) => s.id === "ai_grounding")).toBeDefined();
    expect(snap.routes[0].intro).toBeNull();

    // The rehearsed Starpath pitch.
    const offerRes = await offer(postReq("", { offerText: DEMO_MANAGER_OFFER_TEXT }, presenter), ctx({ id: checkId }));
    expect(offerRes.status).toBe(200);
    expect(calls).toContain("checkManagerOffer");
    expect(calls).not.toContain("checkOffer");
    const flags = (await snapshot(checkId)).offerFlags;
    const offerCitable = listCitableIdsForOfferCheck(env.db, checkId);
    const flag = (re: RegExp): OfferFlag => {
      const f = flags.find((x) => re.test(x.claim));
      if (!f) throw new Error(`no flag for ${re}: ${flags.map((x) => x.claim).join(" | ")}`);
      return f;
    };
    // checkManagerOffer@5: claims are the offer's own words ("$299 onboarding fee ...").
    for (const f of [flag(/onboarding fee/i), flag(/24-month exclusive/i), flag(/deals you find yourself/i)]) {
      expect(f.status).toBe("contradicted");
      expect(f.citations.length).toBeGreaterThan(0);
      for (const c of f.citations) expect(offerCitable.has(c.id)).toBe(true);
    }
  });

  it("an unsure answer closes the one route without a reroute and still gets a brief", async () => {
    const { checkId } = await body<{ checkId: string }>(
      await createCheck(postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter)),
    );
    const route = listRoutesForCheck(env.db, checkId)[0];
    const res = await answer(
      postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "20-24%", again: "unsure" }),
      ctx({ token: route.token_insider }),
    );
    expect(res.status).toBe(200);
    schedulerTick(env.db, at(new Date().toISOString(), 60_000));
    await settleBriefs();
    expect(listRoutesForCheck(env.db, checkId).map((r) => r.status)).toEqual(["stalled"]);
    expect(eventCount(checkId, "route.rerouted")).toBe(0);
    expect(eventCount(checkId, "brief.ready")).toBe(1);
  });
});
