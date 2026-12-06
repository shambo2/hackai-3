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

/**
 * Every stat on the card counts the same clients (total = answerCount). Since 8ff8c5f each stat
 * cites only the clients who answered that question (answered = answerIds.length), a subset of
 * the commission set; a client who skipped the question is left out.
 */
function expectOneClientSet(m: ManagerPick) {
  expect(m.signAgain.total, m.name).toBe(m.answerCount);
  expect(m.dealsCameIn.total, m.name).toBe(m.answerCount);
  for (const s of [m.signAgain, m.dealsCameIn]) {
    expect(s.answered, m.name).toBe(s.answerIds.length);
    expect(s.answered, m.name).toBeLessThanOrEqual(s.total);
    for (const id of s.answerIds) expect(m.commissionAnswerIds, m.name).toContain(id);
  }
  // One shared source row only when nobody skipped a question.
  if (m.signAgain.answered === m.answerCount && m.dealsCameIn.answered === m.answerCount) expect(sharedStatSources(m), m.name).not.toBeNull();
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
    // "unsure" is an answer (Brynn), so all 3 answered "paid deals": 0 of 3.
    expect(star.dealsCameIn).toMatchObject({ yes: 0, total: 3, answered: 3 });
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
    // Before the fix: "4 of 4" next to "3 of 3". Since 8ff8c5f, Leah skipped "paid deals", so it
    // counts the 2 clients who answered it: 2 of 2, citing those 2 (her latest answer left out).
    expect(top.signAgain).toMatchObject({ yes: 3, total: 3, answered: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 2, total: 3, answered: 2 });
    expect(top.dealsCameIn.answerIds).not.toContain(live.id);
    expect(sorted(top.dealsCameIn.answerIds)).toEqual(["ans_mgr_bright_2", "ans_mgr_bright_3"]);
    expect(sharedStatSources(top)).toBeNull();
  });

  it("a live 'no' from Leah replaces her old 'yes'", async () => {
    leahAnswersAgain({ again: "no", dealsCameIn: "no" });
    const top = byId(await picks(), SEED_IDS.managerTop);
    expectOneClientSet(top);
    expect(top.signAgain).toMatchObject({ yes: 2, total: 3 });
    expect(top.dealsCameIn).toMatchObject({ yes: 2, total: 3 });
  });

  it("Starpath after the demo answer from Jules that skips 'paid deals': answered 2, yes 0", async () => {
    const jules = SEED_IDS.managerRiskyClient; // cr_m05
    const check = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerRisky, goal: "they sent me a DM" });
    const route = insertRoute(db, { checkId: check.id, insiderId: jules, path: [SEED_IDS.requester, SEED_IDS.managerMutual, jules], score: 0.5 });
    const live = insertAnswer(db, { routeId: route.id, commissionRange: "30% or more", again: "no", createdAt: new Date(Date.UTC(2030, 0, 1)).toISOString() });
    const star = byId(await picks(), SEED_IDS.managerRisky);
    expectOneClientSet(star);
    expect(star.dealsCameIn).toMatchObject({ yes: 0, total: 3, answered: 2 });
    expect(star.dealsCameIn.answerIds).not.toContain(live.id);
    expect(star.signAgain).toMatchObject({ yes: 0, total: 3, answered: 3 });
    expect(star.signAgain.answerIds).toContain(live.id);
  });
});
