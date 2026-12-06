// QA (fix/starpath-contact): edge cases for the "print the address only when its cited excerpt
// shows it" rule in demoSynthesizeManagerBrief. The board's rule (views.ts hasAnsweredOnCheck) is
// by creator id; the fixture matches by name. These tests drive the real API in DEMO_MODE and
// check that every email a brief line prints shows in one of its cited excerpts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema } from "@/lib/api/contracts";
import { insertRoute, listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { settleBriefs } from "@/lib/server/brief";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as adminBuildBrief } from "../admin/build-brief/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest({ DEMO_BRIEF_SETTLE_MS: "1000" });
});
afterEach(async () => {
  await env.restore();
});

const EMAILS = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const TAPS = { commissionRange: "30% or more", contractLength: "24 months or more", exitTerms: "Had to pay to leave", dealsCameIn: "no", again: "no" };
const ADDR = "scouts@starpathtalent.example";

async function starpathCheck(): Promise<string> {
  const res = await createCheck(postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter));
  expect(res.status).toBe(201);
  return (await body<{ checkId: string }>(res)).checkId;
}

function routeTo(checkId: string, insiderId: string) {
  let r = listRoutesForCheck(env.db, checkId).find((x) => x.insider_id === insiderId);
  if (!r) {
    insertRoute(env.db, { checkId, insiderId, path: [SEED_IDS.requester, SEED_IDS.managerMutual, insiderId], score: 0.4 });
    r = listRoutesForCheck(env.db, checkId).find((x) => x.insider_id === insiderId);
  }
  return r!;
}

async function tap(checkId: string, insiderId: string, taps: Record<string, unknown>) {
  const r = routeTo(checkId, insiderId);
  return (await answer(postReq("", taps), ctx({ token: r.token_insider }))).status;
}

async function build(checkId: string) {
  await settleBriefs();
  expect((await adminBuildBrief(postReq("", { checkId }, adminHeaders))).status).toBe(200);
  const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
  return snap.brief.items;
}

function expectEmailsGrounded(items: Awaited<ReturnType<typeof build>>) {
  for (const i of items) {
    for (const tok of i.text.match(EMAILS) ?? []) {
      expect(
        i.citations.some((c) => (c.excerpt ?? "").includes(tok)),
        `"${i.text}" prints ${tok} but no cited excerpt shows it: ${i.citations.map((c) => `${c.id}=${c.excerpt}`).join(" | ")}`,
      ).toBe(true);
    }
  }
}

describe("Starpath contact line: live-answer matching edge cases", () => {
  it("brief built before the thread owner answers stays grounded after they answer (no rebuild: 409)", async () => {
    const checkId = await starpathCheck();
    const before = await build(checkId);
    expect(before.some((i) => i.text.includes(ADDR))).toBe(false);
    expectEmailsGrounded(before);
    expect(await tap(checkId, SEED_IDS.managerRiskyClient, TAPS)).toBe(200);
    await settleBriefs();
    // A ready brief is never rebuilt, so the no-address line stays; the now-revealed excerpt still supports it.
    expect((await adminBuildBrief(postReq("", { checkId }, adminHeaders))).status).toBe(409);
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
    expect(snap.brief.items.some((i) => i.text.includes(ADDR))).toBe(false);
    expectEmailsGrounded(snap.brief.items);
  });

  it("the thread owner answers twice (second answer replaces the first): address still grounded", async () => {
    const checkId = await starpathCheck();
    const first = await tap(checkId, SEED_IDS.managerRiskyClient, TAPS);
    expect(first).toBe(200);
    const second = await tap(checkId, SEED_IDS.managerRiskyClient, { ...TAPS, again: "unsure" });
    // A second answer on the same route is either accepted (replaces) or rejected (409); either way
    // the brief must stay grounded.
    expect([200, 409]).toContain(second);
    const items = await build(checkId);
    expectEmailsGrounded(items);
  });
});
