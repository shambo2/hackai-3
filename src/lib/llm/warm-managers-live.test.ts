/**
 * The warmed live Starpath inputs equal what the server builds after the Starpath client
 * really answers through submitAnswer (the /a route), so the warmed manager brief and offer
 * check are cache hits on the rehearsed manager check. No network.
 */
import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db/open";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { createCheckWithRoutes } from "@/lib/server/checks";
import { defaultManagerQuestions } from "@/lib/server/phone";
import { submitAnswer } from "@/lib/server/route-flow";
import { buildCheckOfferInput, buildSynthesisInput } from "@/lib/server/synthesis-input";
import { DEMO_MANAGER_ENTITIES, DEMO_MANAGER_IDS, DEMO_MANAGER_OFFER_TEXT } from "./demo-ids";
import { buildStarpathLiveInputs, rehearsedStarpathTaps, type ManagerTap } from "./warm";

function serverInputs(tap: ManagerTap) {
  const db = openDb(":memory:");
  try {
    resetAndSeed(db);
    const { check, routes } = createCheckWithRoutes(db, {
      requesterId: SEED_IDS.requester,
      brandId: SEED_IDS.managerRisky,
      goal: DEMO_MANAGER_ENTITIES.goal,
      now: new Date(DEMO_NOW),
    });
    const route = routes.find((r) => r.insider_id === SEED_IDS.managerRiskyClient);
    if (!route) throw new Error("no Starpath client route");
    const { answerId } = submitAnswer(
      db,
      route,
      { commissionRange: tap.commissionRange, ...(tap.contractLength ? { contractLength: tap.contractLength } : {}), ...(tap.exitTerms ? { exitTerms: tap.exitTerms } : {}) },
      { live: true },
    );
    return {
      answerId,
      brief: buildSynthesisInput(db, check.id),
      offer: buildCheckOfferInput(db, check.id, { offerText: DEMO_MANAGER_OFFER_TEXT }),
    };
  } finally {
    db.close();
  }
}

describe("warm: live Starpath path", () => {
  it("taps come from the live /a options: every commission option, plus the e2e terms", () => {
    const qs = defaultManagerQuestions(DEMO_MANAGER_ENTITIES.risky.name);
    const commission = qs.find((q) => q.field === "commission_range")?.options ?? [];
    const taps = rehearsedStarpathTaps();
    expect(taps.map((t) => t.tap.commissionRange).slice(0, commission.length)).toEqual(commission);
    expect(taps).toHaveLength(commission.length + 1);
    const last = taps[taps.length - 1].tap;
    expect(last.commissionRange).toBe(commission[commission.length - 1]);
    expect(last.exitTerms).toMatch(/pay/i);
  });

  it.each(rehearsedStarpathTaps().map((t) => [t.name, t.tap] as const))("tap %s: warm inputs equal the server's after submitAnswer", (_name, tap) => {
    const server = serverInputs(tap);
    expect(server.answerId).toBe(DEMO_MANAGER_IDS.answers.starpathLive);
    const warm = buildStarpathLiveInputs(tap);
    expect(warm.brief).toEqual(server.brief);
    expect(warm.offer).toEqual(server.offer);
    expect(warm.brief.context.liveAnswerIds).toEqual([DEMO_MANAGER_IDS.answers.starpathLive]);
  });
});
