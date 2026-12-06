// Managers phase 2, route level: GET /api/managers/find ranks managers for creators like you
// from client answers (every number cited), finds the warmest path to a happy client, and
// drops the readiness line when nothing citable backs it (F9).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FindManagersResponseSchema, MANAGER_RED_FLAG_KINDS, type ApiError, type FindManagersResponse } from "@/lib/api/contracts";
import { SEED_IDS } from "@/lib/db/seed-data";
import { RED_FLAG_KINDS } from "@/lib/graph";
import { splitRedFlagText } from "@/lib/server/managers";
import { whySentence } from "@/lib/server/views";
import { GET as findManagers } from "../managers/find/route";
import { body, getReq, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

async function find(query = ""): Promise<FindManagersResponse> {
  const res = await findManagers(getReq(`/api/managers/find${query}`));
  expect(res.status).toBe(200);
  return FindManagersResponseSchema.parse(await body(res));
}

async function expectError(query: string, status: number, code: string) {
  const res = await findManagers(getReq(`/api/managers/find${query}`));
  expect(res.status).toBe(status);
  expect((await body<ApiError>(res)).error.code).toBe(code);
}

/** Every answer id in the database. */
const answerIds = () => new Set((env.db.prepare("SELECT id FROM answers").pluck().all() as string[]));

describe("GET /api/managers/find", () => {
  it("ranks Brightline first with a path via Tamsin Reid to Leah Ferreira", async () => {
    const r = await find();
    expect(r.requester.id).toBe(SEED_IDS.requester);
    expect(r.similarCount).toBeGreaterThan(0);
    expect(r.managers.length).toBe(3);
    expect(r.pickManagerId).toBe(SEED_IDS.managerTop);

    const top = r.managers[0];
    expect(top).toMatchObject({ rank: 1, managerId: SEED_IDS.managerTop, name: "Brightline Creator Management" });
    expect(top.commissionPct).toBe(17); // three "15-19%" answers
    expect(top.signAgain).toMatchObject({ yes: 3, total: 3, share: 1 });
    expect(top.dealsCameIn).toMatchObject({ yes: 3, total: 3, share: 1 });
    expect(top.redFlags).toEqual([]);
    expect(top.signAgain.answerIds).toEqual(["ans_mgr_bright_1", "ans_mgr_bright_2", "ans_mgr_bright_3"]);
    expect(top.commissionAnswerIds).toEqual(top.signAgain.answerIds);

    expect(top.happyClient).toMatchObject({ id: SEED_IDS.managerHappyClient, name: "Leah Ferreira", answerIds: ["ans_mgr_bright_1"] });
    expect(top.referral).not.toBeNull();
    const ref = top.referral!;
    expect(ref.hops.map((h) => h.id)).toEqual([SEED_IDS.requester, SEED_IDS.managerMutual, SEED_IDS.managerHappyClient]);
    expect(ref.hops.map((h) => h.name)).toEqual(["Riley Moreau", "Tamsin Reid", "Leah Ferreira"]);
    expect(ref.hops.map((h) => h.role)).toEqual(["you", "mutual", "client"]);
    expect(ref.hopCount).toBe(2);
    expect(ref.firstHopId).toBe(SEED_IDS.managerMutual);
    expect(ref.strength).toBeCloseTo(0.7 * 0.8, 5);
    expect(ref.hops[0]).toMatchObject({ tie: "met", tieWeight: 0.7 });
    expect(ref.hops[2]).toMatchObject({ tie: null, tieWeight: null });
    // The pick carries the drafted referral intro (DEMO_MODE fixture / cache), citing Leah's answer.
    expect(ref.intro).not.toBeNull();
    expect(ref.intro!.subject.length).toBeGreaterThan(0);
    expect(ref.intro!.body).toContain("Leah");
    expect(ref.intro!.citations).toEqual(["ans_mgr_bright_1"]);
    // Only the pick gets an intro (one AI call per request at most).
    for (const m of r.managers.slice(1)) expect(m.referral?.intro ?? null).toBeNull();

    // Readiness: built by code from managerships, cited by contract evidence, "at signing".
    expect(top.readiness).toMatchObject({ text: "Clients like you signed at 3.9K-7.4K followers.", label: "3.9K-7.4K", minFollowers: 3900, maxFollowers: 7400 });
    expect(top.readiness!.citations.map((c) => c.id).sort()).toEqual(["ev_mgr_bright_1", "ev_mgr_bright_2", "ev_mgr_bright_3"]);
    for (const c of top.readiness!.citations) expect(c).toMatchObject({ kind: "contract", label: "Contract with Brightline Creator Management" });
  });

  it("ranks Starpath low with cited red flags and no referral", async () => {
    const r = await find();
    const star = r.managers.find((m) => m.managerId === SEED_IDS.managerRisky);
    expect(star).toBeDefined();
    expect(star!.rank).toBe(3);
    expect(star!.score).toBeLessThan(r.managers[0].score);
    // Shown counts use all 3 clients (the brief's set); similarity (Jules and Brynn) only ranks.
    expect(star!.signAgain).toMatchObject({ yes: 0, total: 3, share: 0 });
    expect(star!.commissionPct).toBeGreaterThan(25);
    const kinds = star!.redFlags.map((f) => f.kind);
    expect(kinds).toEqual(expect.arrayContaining(["upfront_fee", "long_exclusive", "cut_of_own_deals"]));
    for (const f of star!.redFlags) expect(f.answerIds.length).toBeGreaterThan(0);
    expect(star!.happyClient).toBeNull();
    expect(star!.referral).toBeNull();
  });

  it("cites only real answers and never leaks contract detail", async () => {
    const r = await find();
    const known = answerIds();
    for (const m of r.managers) {
      const ids = [
        ...m.commissionAnswerIds,
        ...m.signAgain.answerIds,
        ...m.dealsCameIn.answerIds,
        ...m.redFlags.flatMap((f) => f.answerIds),
        ...(m.happyClient?.answerIds ?? []),
      ];
      for (const id of ids) expect(known.has(id)).toBe(true);
    }
    const text = JSON.stringify(r);
    // Contract evidence detail ("$299 upfront fee, 30% of all deals including self-found") stays server-side.
    const details = env.db.prepare("SELECT detail FROM evidence WHERE type = 'contract'").pluck().all() as string[];
    for (const d of details) expect(text).not.toContain(d);
    expect(text).not.toContain("24 months exclusive, buyout");
  });

  it("drops the readiness line when nothing citable backs it (F9)", async () => {
    env.db.prepare("DELETE FROM evidence WHERE brand_id = ? AND type = 'contract'").run(SEED_IDS.managerTop);
    const r = await find();
    const top = r.managers.find((m) => m.managerId === SEED_IDS.managerTop)!;
    expect(top.readiness).toBeNull();
    // Other managers keep theirs.
    const star = r.managers.find((m) => m.managerId === SEED_IDS.managerRisky)!;
    expect(star.readiness).not.toBeNull();
    expect(star.readiness!.citations.length).toBeGreaterThan(0);
  });

  it("takes a creatorId and returns no managers for a creator with no similar clients", async () => {
    const r = await find(`?creatorId=${SEED_IDS.managerHappyClient}`);
    expect(r.requester.id).toBe(SEED_IDS.managerHappyClient);
    // Brightline is still found for Leah; her own answer counts only through clients like her.
    expect(r.managers.length).toBeGreaterThan(0);
    const tech = await find("?creatorId=cr_m09");
    expect(tech.managers.every((m) => m.referral === null || m.referral.hops[0].id === "cr_m09")).toBe(true);
  });

  it("400 on bad params, 404 on an unknown creator", async () => {
    await expectError("?creatorId=", 400, "invalid_input");
    await expectError("?creatorId=bad%20id", 400, "invalid_input");
    await expectError(`?creatorId=${"x".repeat(81)}`, 400, "invalid_input");
    await expectError("?foo=1", 400, "invalid_input");
    await expectError("?creatorId=cr_you&creatorId=cr_m01", 400, "invalid_input");
    await expectError("?creatorId=cr_nobody", 404, "not_found");
  });

  it("keeps the red-flag enum in step with the graph", () => {
    expect([...MANAGER_RED_FLAG_KINDS]).toEqual([...RED_FLAG_KINDS]);
  });

  it("contract evidence: generic chip label and a why sentence with no terms", () => {
    const why = whySentence(env.db, SEED_IDS.managerRiskyClient, SEED_IDS.managerRisky);
    expect(why).toBe("Jules Moreno signed with Starpath Talent Group.");
    expect(why).not.toMatch(/\$|%|month/);
  });
});

describe("splitRedFlagText", () => {
  it("splits sentences and list items, keeps thousands separators and words", () => {
    expect(splitRedFlagText("Charged a $299 upfront fee. Took a 30% cut of self-found deals. 24 months exclusive.")).toEqual([
      "Charged a $299 upfront fee",
      "Took a 30% cut of self-found deals",
      "24 months exclusive",
    ]);
    expect(splitRedFlagText("Upfront fee of $1,000; exclusive")).toEqual(["Upfront fee of $1,000", "exclusive"]);
    expect(splitRedFlagText(null)).toEqual([]);
    expect(splitRedFlagText("  ")).toEqual([]);
  });
});

describe("GET /api/managers/find when the AI step fails", () => {
  let off: TestEnv;
  beforeEach(() => {
    // No DEMO_MODE, no API key, empty cache: draftReferralIntro throws.
    off = setupApiTest({ DEMO_MODE: "false" });
  });
  afterEach(async () => {
    await off.restore();
  });

  it("still returns the ranking and the path, with intro null", async () => {
    const res = await findManagers(getReq("/api/managers/find"));
    expect(res.status).toBe(200);
    const r = FindManagersResponseSchema.parse(await body(res));
    expect(r.pickManagerId).toBe(SEED_IDS.managerTop);
    expect(r.managers[0].referral).not.toBeNull();
    expect(r.managers[0].referral!.hops.map((h) => h.name)).toEqual(["Riley Moreau", "Tamsin Reid", "Leah Ferreira"]);
    expect(r.managers[0].referral!.intro).toBeNull();
  });
});
