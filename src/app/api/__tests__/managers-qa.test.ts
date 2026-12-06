// QA (managers, phase 1): the brief on a manager check is grounded by code (F9) even when the
// model invents a source, and a manager check with more than one route waits for ALL of them
// before the brief auto-builds (briefDueAt). The model is replaced by a stub so the test
// controls the citations; everything after the model is the real server code.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, type BriefItem as LlmBriefItem } from "@/lib/api/contracts";
import { insertRoute, listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { briefDueAt, settleBriefs } from "@/lib/server/brief";
import { schedulerTick } from "@/lib/server/scheduler";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

// Stub output for synthesizeBrief; `null` = use the real (DEMO_MODE) implementation.
const stub: { items: ((answerId: string) => unknown[]) | null; lastAnswerId: string } = { items: null, lastAnswerId: "" };

vi.mock("@/lib/llm", async (orig) => {
  const real = await orig<typeof import("@/lib/llm")>();
  return {
    ...real,
    synthesizeBrief: async (...args: Parameters<typeof real.synthesizeBrief>) =>
      stub.items ? stub.items(stub.lastAnswerId) : real.synthesizeBrief(...args),
  };
});

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest({ DEMO_STALL_AFTER_MS: "100000", DEMO_LATE_ANSWER_AFTER_MS: "110000", DEMO_BRIEF_SETTLE_MS: "1000" });
  stub.items = null;
  stub.lastAnswerId = "";
});
afterEach(async () => {
  await env.restore();
});

const TAPS = { commissionRange: "30% or more", contractLength: "24 months or more", exitTerms: "Had to pay to leave", dealsCameIn: "no", again: "no" };

async function newManagerCheck(): Promise<string> {
  const res = await createCheck(
    postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter),
  );
  expect(res.status).toBe(201);
  return (await body<{ checkId: string }>(res)).checkId;
}

async function tap(token: string, taps: Record<string, string> = TAPS): Promise<string> {
  const res = await answer(postReq(`/api/routes/${token}/answer`, taps), ctx({ token }));
  expect(res.status).toBe(200);
  return (await body<{ answerId: string }>(res)).answerId;
}

describe("manager brief grounding (F9)", () => {
  it("drops lines citing an unknown id or nothing, keeps the cited line untouched", async () => {
    const checkId = await newManagerCheck();
    const route = listRoutesForCheck(env.db, checkId)[0];
    stub.lastAnswerId = await tap(route.token_insider);
    stub.items = (aid) => [
      { kind: "ask_for", text: "Commission was 30% or more.", citations: [aid] },
      { kind: "red_flag", text: "They sue clients who leave.", citations: ["ans_does_not_exist"] },
      { kind: "red_flag", text: "Nobody got paid.", citations: [] },
    ];

    const due = briefDueAt(env.db, checkId);
    expect(due).not.toBeNull();
    schedulerTick(env.db, new Date(due!));
    await settleBriefs();

    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
    expect(snap.brief.ready).toBe(true);
    const items: LlmBriefItem[] = snap.brief.items;
    expect(items.map((i) => i.text)).toEqual(["Commission was 30% or more."]);
    expect(items[0].citations.map((c) => c.id)).toEqual([stub.lastAnswerId]);
    const rows = env.db.prepare("SELECT text FROM brief_items WHERE check_id = ?").pluck().all(checkId) as string[];
    expect(rows).toEqual(["Commission was 30% or more."]);
    const grounding = snap.aiSteps.find((s) => s.id === "ai_grounding");
    expect(grounding?.summary).toMatch(/removed 2 lines/);
  });
});

describe("manager brief waits for every route", () => {
  it("one of two routes answered: no brief; both closed: brief due after the last one", async () => {
    const checkId = await newManagerCheck();
    const [first] = listRoutesForCheck(env.db, checkId);
    // A second open route on the same manager check (another of the manager's clients).
    const second = insertRoute(env.db, {
      checkId,
      insiderId: SEED_IDS.managerHappyClient,
      path: JSON.parse(first.path_json),
      score: first.score / 2,
    });
    expect(listRoutesForCheck(env.db, checkId)).toHaveLength(2);

    await tap(first.token_insider);
    expect(briefDueAt(env.db, checkId)).toBeNull();
    schedulerTick(env.db, new Date(Date.now() + 300_000));
    await settleBriefs();
    expect(env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type = 'brief.ready'").pluck().get(checkId)).toBe(0);
    // Nothing stalled or rerouted the open one.
    expect(listRoutesForCheck(env.db, checkId).find((r) => r.id === second.id)?.status).toBe("pending");

    await tap(second.token_insider, { commissionRange: "15-19%", again: "yes" });
    const due = briefDueAt(env.db, checkId);
    expect(due).not.toBeNull();
    schedulerTick(env.db, new Date(due!));
    await settleBriefs();
    expect(env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type = 'brief.ready'").pluck().get(checkId)).toBe(1);
  });
});
