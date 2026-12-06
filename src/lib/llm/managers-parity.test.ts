// The manager brief (DEMO_MODE fixture) and the /managers card must state the same counts:
// one vote per client from that client's whole latest answer, a skipped field is not a yes,
// one denominator. Checked on the seed and after live answers (graph: latestAnswerPerClient).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ManagerPick } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { findManagers } from "@/lib/server/managers";
import { buildSynthesisInput } from "@/lib/server/synthesis-input";
import { demoSynthesizeManagerBrief, managerBriefCounts } from "./demo-managers";
import { BriefOutputSchema } from "./schemas";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const CHECK_OF: Record<string, string> = {
  [SEED_IDS.managerTop]: SEED_IDS.managerTopCheck,
  [SEED_IDS.managerRisky]: SEED_IDS.managerRiskyCheck,
  [SEED_IDS.managerMid]: SEED_IDS.managerMidCheck,
};

async function cards(): Promise<ManagerPick[]> {
  const r = await findManagers(db, SEED_IDS.requester);
  expect(r).not.toBeNull();
  return r!.managers;
}

/** The brief's counts for a manager, from the same input the brief route builds. */
function briefCounts(managerId: string) {
  const input = buildSynthesisInput(db, CHECK_OF[managerId]);
  expect(input).not.toBeNull();
  return { input: input!, counts: managerBriefCounts(input!.answers) };
}

async function expectParity() {
  const ms = await cards();
  expect(ms.length).toBe(3);
  for (const m of ms) {
    const { counts } = briefCounts(m.managerId);
    expect(counts.total, m.name).toBe(m.answerCount);
    expect(counts.total, m.name).toBe(m.signAgain.total);
    expect(counts.againYes, m.name).toBe(m.signAgain.yes);
    expect(counts.dealsYes, m.name).toBe(m.dealsCameIn.yes);
  }
  return ms;
}

/** A live answer from `insider` about `managerId` on a new check, after every seeded answer. */
function answerLive(managerId: string, insider: string, fields: Record<string, string>) {
  const check = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: managerId, goal: "deciding whether to sign" });
  const route = insertRoute(db, { checkId: check.id, insiderId: insider, path: [SEED_IDS.requester, SEED_IDS.managerMutual, insider], score: 0.5 });
  return insertAnswer(db, { routeId: route.id, ...fields, createdAt: new Date(Date.UTC(2030, 0, 1)).toISOString() });
}

describe("manager brief counts == /managers card counts", () => {
  it("seed: every manager", async () => {
    await expectParity();
    const brief = BriefOutputSchema.parse(demoSynthesizeManagerBrief(briefCounts(SEED_IDS.managerTop).input));
    expect(brief.items.map((i) => i.text)).toContain("All 3 clients would sign again and said paid deals came in. Talk to one of them before you sign.");
  });

  it("Leah answers again and skips 'paid deals': card 3 of 3 and 2 of 3, and the brief says the same", async () => {
    answerLive(SEED_IDS.managerTop, SEED_IDS.managerHappyClient, { commissionRange: "15-19%", again: "yes" });
    const ms = await expectParity();
    const top = ms.find((m) => m.managerId === SEED_IDS.managerTop)!;
    expect(top.dealsCameIn).toMatchObject({ yes: 2, total: 3 });
    const brief = BriefOutputSchema.parse(demoSynthesizeManagerBrief(briefCounts(SEED_IDS.managerTop).input));
    expect(brief.items.map((i) => i.text)).toContain("All 3 clients would sign again and two said paid deals came in. Talk to one of them before you sign.");
  });

  it("the Starpath client taps only a commission: his old 'no' and 'no deals' no longer count, on both", async () => {
    answerLive(SEED_IDS.managerRisky, SEED_IDS.managerRiskyClient, { commissionRange: "30% or more" });
    await expectParity();
    const { input, counts } = briefCounts(SEED_IDS.managerRisky);
    expect(counts).toMatchObject({ total: 3, againYes: 0, againNo: 2, dealsYes: 0, dealsNo: 1 });
    const brief = BriefOutputSchema.parse(demoSynthesizeManagerBrief(input));
    expect(brief.items[0]).toMatchObject({ kind: "red_flag", text: "None of the 3 clients would sign again, and one said no paid deals came in." });
  });

  it("no fixture line hard-codes Starpath's average cut", () => {
    const brief = BriefOutputSchema.parse(demoSynthesizeManagerBrief(briefCounts(SEED_IDS.managerRisky).input));
    for (const i of brief.items) expect(i.text).not.toMatch(/\baverage\b|\b30% (average|on average)/i);
  });
});
