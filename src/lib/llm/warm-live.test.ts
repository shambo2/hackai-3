/**
 * QA (Block 1 re-gate): the warmed cache must actually be hit by the live demo flow.
 *
 * Warm side: buildRehearsedInputs() (in-memory seeded DB, check at DEMO_NOW).
 * Live side: a file DB seeded exactly like `npm run seed`, check created at a later
 * wall-clock time (demo day), Judge B's route walked pending -> forwarded -> answered,
 * her answer stored with answerIdForInsider + the rehearsed one-tap taps.
 * The canonical cache keys of synthesizeBrief / checkOffer / draftIntro must match, and
 * in DEMO_MODE the live call must be served from the warmed entry (provider "cache").
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { insertAnswer, renameCreator, updateRouteStatus } from "@/lib/db/queries";
import { createCheckWithRoutes } from "@/lib/server/checks";
import {
  answerIdForInsider,
  buildCheckOfferInput,
  buildDraftIntroInput,
  buildSynthesisInput,
} from "@/lib/server/synthesis-input";
import { cacheKey } from "./cache";
import { LLM_CALL_SPECS, checkOffer, draftIntro, synthesizeBrief } from "./calls";
import { DEMO_ENTITIES, DEMO_IDS, DEMO_OFFER_TEXT } from "./demo-ids";
import { resetLlmRuntime } from "./engine";
import { mockTransport, setupRuntime, TEST_CONFIG } from "./test-helpers";
import { REHEARSED_JUDGE_B_ANSWER, buildRehearsedInputs } from "./warm";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});

afterEach(() => {
  resetLlmRuntime();
  cleanup();
});

/** The live demo as the API routes will run it. */
function liveFlow(now: Date, names: { a?: string; b?: string } = {}) {
  if (names.a) renameCreator(db, SEED_IDS.judgeA, names.a);
  if (names.b) renameCreator(db, SEED_IDS.judgeB, names.b);
  const { check, routes } = createCheckWithRoutes(db, {
    requesterId: SEED_IDS.requester,
    brandId: SEED_IDS.lumen,
    goal: DEMO_ENTITIES.goal,
    offerText: DEMO_OFFER_TEXT,
    now,
  });
  const route = routes.find((r) => r.insider_id === SEED_IDS.judgeB);
  expect(route).toBeDefined();
  expect(updateRouteStatus(db, route!.id, "forwarded", ["pending"])).toBe(true);
  expect(updateRouteStatus(db, route!.id, "answered", ["forwarded"])).toBe(true);
  const answer = insertAnswer(db, {
    ...REHEARSED_JUDGE_B_ANSWER,
    id: answerIdForInsider(db, SEED_IDS.judgeB),
    routeId: route!.id,
    createdAt: new Date(now.getTime() + 90_000).toISOString(),
  });
  return {
    answerId: answer.id,
    synthesis: buildSynthesisInput(db, check.id)!,
    offer: buildCheckOfferInput(db, check.id)!,
    intro: buildDraftIntroInput(db, route!.id)!,
  };
}

function keyOf(name: keyof typeof LLM_CALL_SPECS, raw: unknown): string {
  const spec = LLM_CALL_SPECS[name];
  const model = spec.tier === "fast" ? TEST_CONFIG.modelFast : TEST_CONFIG.model;
  return cacheKey(spec.name, model, spec.prompt.version, (spec.inputSchema as { parse(x: unknown): unknown }).parse(raw));
}

const DEMO_DAY_LATER = new Date(Date.parse(DEMO_NOW) + 22 * 3_600_000); // Sunday morning

describe("warmed cache keys == live demo keys", () => {
  it("default judge names, check created ~a day after DEMO_NOW", () => {
    const warm = buildRehearsedInputs();
    const live = liveFlow(DEMO_DAY_LATER);
    expect(live.answerId).toBe(DEMO_IDS.answers.judgeB);
    expect(keyOf("synthesizeBrief", live.synthesis)).toBe(keyOf("synthesizeBrief", warm.synthesis));
    expect(keyOf("checkOffer", live.offer)).toBe(keyOf("checkOffer", warm.offer));
    expect(keyOf("draftIntro", live.intro)).toBe(keyOf("draftIntro", warm.intro));
  });

  it("renamed judges: matches when warm got the same --judge-a/--judge-b names", () => {
    const names = { a: "Priya Natarajan", b: "Marcus Lee" };
    const warm = buildRehearsedInputs({ judgeAName: names.a, judgeBName: names.b });
    const live = liveFlow(DEMO_DAY_LATER, names);
    expect(keyOf("synthesizeBrief", live.synthesis)).toBe(keyOf("synthesizeBrief", warm.synthesis));
    expect(keyOf("checkOffer", live.offer)).toBe(keyOf("checkOffer", warm.offer));
    expect(keyOf("draftIntro", live.intro)).toBe(keyOf("draftIntro", warm.intro));
  });

  it("DEMO_MODE serves the warmed synthesizeBrief entry for the live input (no fixture, no network)", async () => {
    const transport = mockTransport([new Error("network must not be used")]);
    const { cache, logs } = setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } }) as unknown as {
      cache: { set(k: string, v: unknown, m: { call: string; model: string }): Promise<void> | void };
      logs: Array<{ call: string; provider: string; cacheHit: boolean }>;
    };
    const warm = buildRehearsedInputs();
    const marker = { items: [{ kind: "opener", text: "WARMED REAL MODEL OUTPUT", citations: [DEMO_IDS.answers.judgeB] }] };
    await cache.set(keyOf("synthesizeBrief", warm.synthesis), marker, { call: "synthesizeBrief", model: TEST_CONFIG.model });

    const live = liveFlow(DEMO_DAY_LATER);
    const items = await synthesizeBrief(live.synthesis.answers, live.synthesis.evidence, live.synthesis.context);
    expect(items.map((i) => i.text)).toEqual(["WARMED REAL MODEL OUTPUT"]);
    expect(logs.at(-1)).toMatchObject({ call: "synthesizeBrief", provider: "cache", cacheHit: true });

    // Sanity: the other two calls, not warmed here, fall back to fixtures without network.
    await checkOffer(live.offer.offerText, live.offer.answers, live.offer.publicFacts);
    await draftIntro(live.intro.requester, live.intro.mutual, live.intro.insider, live.intro.goal);
    expect(transport.requests).toHaveLength(0);
  });
});
