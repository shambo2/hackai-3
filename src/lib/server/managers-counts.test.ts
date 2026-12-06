// ui-reviewer blocker (/managers loop 2): the pick card counted answers as clients ("4 of 4"
// next to "3 of 3" after Leah answered twice), and Starpath showed "0 of 2" while the brief said
// "None of the 3 clients". Now: one vote per client (latest answer), every stat over all clients
// of the manager (the set the brief counts), one denominator and one citation set per card.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ManagerPick } from "@/lib/api/contracts";
import { sharedStatSources } from "@/lib/client/managers";
import type { Db } from "@/lib/db/open";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { demoSynthesizeManagerBrief } from "@/lib/llm/demo-managers";
import { findManagers } from "./managers";
import { buildSynthesisInput } from "./synthesis-input";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const LEAH = SEED_IDS.managerHappyClient; // cr_m01

async function picks(): Promise<ManagerPick[]> {
  const r = await findManagers(db, SEED_IDS.requester);
  expect(r).not.toBeNull();
  return r!.managers;
}

const byId = (ms: ManagerPick[], id: string) => ms.find((m) => m.managerId === id)!;
const sorted = (ids: readonly string[]) => [...ids].sort();

/** Every stat on the card: same denominator (= clients counted), same citation set. */
function expectOneClientSet(m: ManagerPick) {
  expect(m.signAgain.total, m.name).toBe(m.answerCount);
  expect(m.dealsCameIn.total, m.name).toBe(m.answerCount);
  expect(sorted(m.dealsCameIn.answerIds), m.name).toEqual(sorted(m.signAgain.answerIds));
  expect(sorted(m.commissionAnswerIds), m.name).toEqual(sorted(m.signAgain.answerIds));
  expect(sharedStatSources(m), m.name).not.toBeNull();
}

/** A live answer from Leah about Brightline on a new check, one minute after `now`. */
function leahAnswersAgain(fields: { again?: "yes" | "no" | "unsure"; dealsCameIn?: string }) {
  const check = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerTop, goal: "deciding whether to sign" });
  const route = insertRoute(db, { checkId: check.id, insiderId: LEAH, path: [SEED_IDS.requester, SEED_IDS.managerMutual, LEAH], score: 0.56 });
  return insertAnswer(db, { routeId: route.id, commissionRange: "15-19%", ...fields, createdAt: new Date(Date.UTC(2030, 0, 1)).toISOString() });
}

describe("/managers counts clients, not answers", () => {
  it("seed: Brightline first, and every card's stats share one denominator and one citation set", async () => {
    const ms = await picks();
    expect(ms[0].managerId).toBe(SEED_IDS.managerTop);
    for (const m of ms) expectOneClientSet(m);

    // Brightline: Leah, Sam, Carmen answered (Nia never did). 3 × "15-19%" → mid 17 each.
    const top = byId(ms, SEED_IDS.managerTop);
    expect(top).toMatchObject({ commissionPct: 17, answerCount: 3 });
    expect(top.signAgain).toMatchObject({ yes: 3, total: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 3, total: 3 });

    // Harbor & Vine: Petra (unsure/unsure, 20-24%) and Aiden (yes/yes, 20-24%) → 1 of 2, 1 of 2, 22%.
    const harbor = byId(ms, SEED_IDS.managerMid);
    expect(harbor).toMatchObject({ commissionPct: 22, answerCount: 2 });
    expect(harbor.signAgain).toMatchObject({ yes: 1, total: 2 });
    expect(harbor.dealsCameIn).toMatchObject({ yes: 1, total: 2 });
  });

  it("Starpath counts all 3 clients, matching the brief's 3 (Omar, the food creator, included)", async () => {
    const star = byId(await picks(), SEED_IDS.managerRisky);
    // Jules (30% or more → 30), Omar (25-29% → 27), Brynn (30% or more → 30): mean 29.
    // again no/no/no → 0 of 3; deals no/no/unsure → 0 of 3.
    expect(star).toMatchObject({ commissionPct: 29, answerCount: 3 });
    expect(star.signAgain).toMatchObject({ yes: 0, total: 3 });
    expect(star.dealsCameIn).toMatchObject({ yes: 0, total: 3 });
    expect(sorted(star.signAgain.answerIds)).toEqual(["ans_mgr_star_1", "ans_mgr_star_2", "ans_mgr_star_3"]);
    // Red flags count clients: all 3 reported an upfront fee.
    expect(star.redFlags.find((f) => f.kind === "upfront_fee")?.count).toBe(3);

    const input = buildSynthesisInput(db, SEED_IDS.managerRiskyCheck);
    expect(input).not.toBeNull();
    const brief = demoSynthesizeManagerBrief(input!) as { items: { text: string }[] };
    const line = brief.items.map((i) => i.text).find((t) => /would sign again/.test(t));
    expect(line).toContain(`None of the ${star.signAgain.total} clients would sign again`);
  });

  it("after one live answer from Leah: still 3 clients, her latest answer replaces her old one", async () => {
    const live = leahAnswersAgain({ again: "yes", dealsCameIn: "yes" });
    const ms = await picks();
    expect(ms[0].managerId).toBe(SEED_IDS.managerTop); // Brightline still first
    for (const m of ms) expectOneClientSet(m);
    const top = ms[0];
    // Before the fix: "4 of 4" would sign again (4 answers from 3 people).
    expect(top.answerCount).toBe(3);
    expect(top.signAgain).toMatchObject({ yes: 3, total: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 3, total: 3 });
    expect(sorted(top.signAgain.answerIds)).toEqual(sorted([live.id, "ans_mgr_bright_2", "ans_mgr_bright_3"]));
    expect(top.happyClient).toMatchObject({ id: LEAH, answerIds: [live.id] });
  });

  it("a live answer that skips 'paid deals' keeps one denominator (the skipped field is not a yes)", async () => {
    const live = leahAnswersAgain({ again: "yes" });
    const top = byId(await picks(), SEED_IDS.managerTop);
    expectOneClientSet(top);
    // Before the fix: "4 of 4" next to "3 of 3". Now: 3 of 3 and 2 of 3, both citing the same 3 answers.
    expect(top.signAgain).toMatchObject({ yes: 3, total: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 2, total: 3 });
    expect(top.dealsCameIn.answerIds).toContain(live.id);
  });

  it("a live 'no' from Leah replaces her old 'yes'", async () => {
    leahAnswersAgain({ again: "no", dealsCameIn: "no" });
    const top = byId(await picks(), SEED_IDS.managerTop);
    expectOneClientSet(top);
    expect(top.signAgain).toMatchObject({ yes: 2, total: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 2, total: 3 });
  });
});
