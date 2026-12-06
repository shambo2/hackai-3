// Answer field rules per check kind (review follow-up): on a manager check contractLength and
// exitTerms must be one of the /a options (they show verbatim in excerpts, incl.
// /api/managers/find); on a brand check the manager-only fields are rejected, since the brand
// /a page never asks them. Nothing is stored and no event is emitted on a 400.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  InsiderPageSchema,
  MANAGER_CONTRACT_LENGTH_OPTIONS,
  MANAGER_EXIT_TERMS_OPTIONS,
  MANAGER_ONLY_ANSWER_KEYS,
  type ApiError,
} from "@/lib/api/contracts";
import { getAnswerForRoute, listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { RouteRow } from "@/lib/db/types";
import { POST as createCheck } from "../checks/route";
import { GET as insiderPage } from "../a/[token]/route";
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

async function firstRoute(payload: Record<string, unknown>): Promise<RouteRow> {
  const res = await createCheck(postReq("/api/checks", payload, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  return listRoutesForCheck(env.db, checkId)[0];
}
const managerRoute = async () => {
  const res = await createCheck(postReq("/api/checks", { brand: "Starpath Talent Group", goal: "they sent me a DM", kind: "manager" }, presenter));
  const { checkId } = await body<{ checkId: string }>(res);
  return listRoutesForCheck(env.db, checkId).find((r) => r.insider_id === SEED_IDS.managerRiskyClient)!;
};
const send = (route: RouteRow, payload: Record<string, unknown>) =>
  answer(postReq(`/api/routes/${route.token_insider}/answer`, payload), ctx({ token: route.token_insider }));
const answeredEvents = (checkId: string) =>
  env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type IN ('route.answered','route.stalled')").pluck().get(checkId);

describe("manager answers: contract length and exit terms must be /a options", () => {
  it("the /a page serves exactly the shared option lists", async () => {
    const route = await managerRoute();
    const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(`/api/a/${route.token_insider}`), ctx({ token: route.token_insider }))));
    if (page.state === "waiting") throw new Error("expected a ready page");
    expect(page.questions.find((q) => q.field === "contract_length")?.options).toEqual([...MANAGER_CONTRACT_LENGTH_OPTIONS]);
    expect(page.questions.find((q) => q.field === "exit_terms")?.options).toEqual([...MANAGER_EXIT_TERMS_OPTIONS]);
  });

  it.each([
    ["contractLength", { contractLength: "36 months, call 555-0100" }],
    ["contractLength", { contractLength: "12 Months" }],
    ["exitTerms", { exitTerms: "Email me at someone@example.test" }],
    ["exitTerms", { exitTerms: "had to pay to leave" }],
  ])("rejects free text in %s with a 400 and stores nothing", async (field, extra) => {
    const route = await managerRoute();
    const r = await send(route, { commissionRange: "20-24%", ...extra });
    expect(r.status).toBe(400);
    const err = (await body<ApiError>(r)).error;
    expect(err.code).toBe("invalid_input");
    expect(err.field).toBe(field);
    expect(getAnswerForRoute(env.db, route.id)).toBeUndefined();
    expect(answeredEvents(route.check_id)).toBe(0);
  });

  it("accepts every listed option, and leaving them out", async () => {
    const route = await managerRoute();
    const ok = await send(route, { commissionRange: "20-24%", contractLength: MANAGER_CONTRACT_LENGTH_OPTIONS[0], exitTerms: MANAGER_EXIT_TERMS_OPTIONS[3] });
    expect(ok.status).toBe(200);
    expect(getAnswerForRoute(env.db, route.id)).toMatchObject({ contract_length: "6 months or less", exit_terms: "Could not leave early" });
    const route2 = await managerRoute();
    expect(route2.id).not.toBe(route.id);
    const bare = await send(route2, { commissionRange: "Under 15%" });
    expect(bare.status).toBe(200);
    expect(getAnswerForRoute(env.db, route2.id)).toMatchObject({ contract_length: null, exit_terms: null });
  });
});

describe("brand answers: manager-only fields are rejected", () => {
  const extras: Record<(typeof MANAGER_ONLY_ANSWER_KEYS)[number], string> = {
    commissionRange: "20-24%",
    contractLength: "12 months",
    exitTerms: "Had to pay to leave",
    dealsCameIn: "yes",
  };

  it.each(MANAGER_ONLY_ANSWER_KEYS.map((k) => [k]))("400 when a brand answer also sends %s; nothing stored or shown", async (key) => {
    const route = await firstRoute({ brand: "Lumen Skincare", goal: "paid reel deal" });
    const r = await send(route, { rateRange: "$500-$1,500", again: "yes", [key]: extras[key] });
    expect(r.status).toBe(400);
    expect((await body<ApiError>(r)).error.field).toBe(key);
    expect(getAnswerForRoute(env.db, route.id)).toBeUndefined();
    expect(answeredEvents(route.check_id)).toBe(0);
    // The same answer without the extra field goes through (the route is still open).
    const ok = await send(route, { rateRange: "$500-$1,500", again: "yes" });
    expect(ok.status).toBe(200);
  });

  it("the brand /a page never asks a manager-only question", async () => {
    const route = await firstRoute({ brand: "Lumen Skincare", goal: "paid reel deal" });
    const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(`/api/a/${route.token_insider}`), ctx({ token: route.token_insider }))));
    if (page.state === "waiting") throw new Error("expected a ready page");
    for (const q of page.questions) expect(["commission_range", "contract_length", "exit_terms", "deals_came_in"]).not.toContain(q.field);
  });
});
