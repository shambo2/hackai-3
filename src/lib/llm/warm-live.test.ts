/**
 * QA (Block 1 re-gate): the warmed cache must actually be hit by the live demo flow.
 *
 * Warm side: buildRehearsedInputs() (in-memory seeded DB, check at DEMO_NOW).
 * Live side: a file DB seeded exactly like `npm run seed`, check created at a later
 * wall-clock time (demo day), Judge B's route walked pending -> forwarded -> answered,
 * her answer stored with answerIdForInsider + the rehearsed one-tap taps.
 * The canonical cache keys of parseTarget / matchEvidence / synthesizeBrief / checkOffer /
 * draftIntro must match (synthesizeBrief + checkOffer for every /a answer variant), and in
 * DEMO_MODE the live call must be served from the warmed entry (provider "cache"), including
 * the real POST /api/checks path (createCheck) at the 0:30 beat.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { insertAnswer, renameCreator, updateRouteStatus } from "@/lib/db/queries";
import { createCheckWithRoutes } from "@/lib/server/checks";
import { createCheck } from "@/lib/server/create-check";
import { buildMatchCandidates } from "@/lib/server/match-candidates";
import {
  answerIdForInsider,
  buildBrandRef,
  buildCheckOfferInput,
  buildDraftIntroInput,
  buildSynthesisInput,
} from "@/lib/server/synthesis-input";
import { judgeAliases } from "./aliases";
import { cacheKey, SqliteLlmCache } from "./cache";
import { LLM_CALL_SPECS, checkOffer, designQuestions, draftIntro, synthesizeBrief } from "./calls";
import { configureLlm, prepareInput, resetLlmRuntime, type CallSpec } from "./engine";
import { DEMO_ENTITIES, DEMO_IDS, DEMO_OFFER_TEXT } from "./demo-ids";
import { demoDraftManagerIntro } from "./demo-managers";
import type { ReferralIntroInput } from "./schemas";
import { dataBlocksOf, mockTransport, setupRuntime, TEST_CONFIG } from "./test-helpers";
import {
  ANSWER_VARIANTS,
  REHEARSED_ANSWER_VARIANTS,
  REHEARSED_BRAND,
  buildRehearsedInputs,
  warmDemoCache,
  type AnswerVariant,
} from "./warm";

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
function liveFlow(now: Date, names: { a?: string; b?: string } = {}, variant: AnswerVariant = "full") {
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
    ...REHEARSED_ANSWER_VARIANTS[variant],
    id: answerIdForInsider(db, SEED_IDS.judgeB),
    routeId: route!.id,
    createdAt: new Date(now.getTime() + 90_000).toISOString(),
  });
  return {
    answerId: answer.id,
    brand: buildBrandRef(db, SEED_IDS.lumen)!,
    candidates: buildMatchCandidates(db, routes.map((r) => r.insider_id)),
    synthesis: buildSynthesisInput(db, check.id)!,
    offer: buildCheckOfferInput(db, check.id)!,
    intro: buildDraftIntroInput(db, route!.id)!,
  };
}

/** The engine's cache key for `raw`, with judge names aliased exactly as runStructured does. */
function keyOf(name: keyof typeof LLM_CALL_SPECS, raw: unknown, names: { a?: string; b?: string } = {}): string {
  const spec = LLM_CALL_SPECS[name] as unknown as CallSpec<unknown, unknown>;
  const model = spec.tier === "fast" ? TEST_CONFIG.modelFast : TEST_CONFIG.model;
  const { input } = prepareInput(spec, spec.inputSchema.parse(raw), judgeAliases(names));
  return cacheKey(spec.name, model, spec.prompt.version, input);
}

const DEMO_DAY_LATER = new Date(Date.parse(DEMO_NOW) + 22 * 3_600_000); // Sunday morning

/** StartForm's prefilled goal, read from source (a client component; not imported here). */
function startFormDefaultGoal(): string {
  const src = fs.readFileSync(path.resolve(__dirname, "../../components/home/StartForm.tsx"), "utf8");
  const m = src.match(/export const DEFAULT_GOAL\s*=\s*"([^"]*)"/);
  expect(m, "StartForm.tsx must export DEFAULT_GOAL as a string literal").not.toBeNull();
  return m![1];
}

describe("warmed cache keys == live demo keys", () => {
  it("default judge names, check created ~a day after DEMO_NOW", () => {
    const warm = buildRehearsedInputs();
    const live = liveFlow(DEMO_DAY_LATER);
    expect(live.answerId).toBe(DEMO_IDS.answers.judgeB);
    expect(keyOf("synthesizeBrief", live.synthesis)).toBe(keyOf("synthesizeBrief", warm.synthesis));
    expect(keyOf("checkOffer", live.offer)).toBe(keyOf("checkOffer", warm.offer));
    expect(keyOf("draftIntro", live.intro)).toBe(keyOf("draftIntro", warm.intro));
  });

  it("parseTarget: the StartForm text + its prefilled goal is the first warmed input", () => {
    const warm = buildRehearsedInputs();
    const live = { target: "Lumen Skincare", goal: startFormDefaultGoal() };
    expect(keyOf("parseTarget", warm.parseTargets[0])).toBe(keyOf("parseTarget", live));
  });

  it("matchEvidence: brand ref + routed insiders' candidates match the server's (create-check.ts)", () => {
    const warm = buildRehearsedInputs();
    const live = liveFlow(DEMO_DAY_LATER);
    expect(live.candidates.length).toBeGreaterThan(0);
    expect(keyOf("matchEvidence", { brand: live.brand, candidates: live.candidates })).toBe(
      keyOf("matchEvidence", { brand: warm.brand, candidates: warm.candidates }),
    );
  });

  it.each(ANSWER_VARIANTS)("answer variant %s: synthesizeBrief + checkOffer keys match", (variant) => {
    const warm = buildRehearsedInputs({ answer: variant });
    const live = liveFlow(DEMO_DAY_LATER, {}, variant);
    expect(keyOf("synthesizeBrief", live.synthesis)).toBe(keyOf("synthesizeBrief", warm.synthesis));
    expect(keyOf("checkOffer", live.offer)).toBe(keyOf("checkOffer", warm.offer));
  });

  it("answer variants warm distinct synthesizeBrief keys", () => {
    const keys = ANSWER_VARIANTS.map((v) => keyOf("synthesizeBrief", buildRehearsedInputs({ answer: v }).synthesis));
    expect(new Set(keys).size).toBe(ANSWER_VARIANTS.length);
  });

  it.each(ANSWER_VARIANTS)("renamed judges (%s): live keys equal the default-name warm keys", (variant) => {
    const names = { a: "Priya Shah", b: "Marcus Lee" };
    const warm = buildRehearsedInputs({ answer: variant });
    const live = liveFlow(DEMO_DAY_LATER, names, variant);
    // The raw inputs really do carry the typed names...
    expect(live.intro.mutual.name).toBe(names.a);
    expect(live.synthesis.answers.some((a) => a.insiderName === names.b)).toBe(true);
    // ...but the hashed inputs do not.
    expect(keyOf("synthesizeBrief", live.synthesis, names)).toBe(keyOf("synthesizeBrief", warm.synthesis));
    expect(keyOf("checkOffer", live.offer, names)).toBe(keyOf("checkOffer", warm.offer));
    expect(keyOf("draftIntro", live.intro, names)).toBe(keyOf("draftIntro", warm.intro));
  });

  it("a warm run with --judge-a/--judge-b names still writes the name-free keys", () => {
    const names = { a: "Priya Shah", b: "Marcus Lee" };
    const named = buildRehearsedInputs({ judgeAName: names.a, judgeBName: names.b });
    const plain = buildRehearsedInputs();
    expect(keyOf("draftIntro", named.intro, names)).toBe(keyOf("draftIntro", plain.intro));
    expect(keyOf("synthesizeBrief", named.synthesis, names)).toBe(keyOf("synthesizeBrief", plain.synthesis));
  });

  it("warm with default names, judges join as Priya Shah / Marcus Lee: every step is a cache hit with real names", async () => {
    // Warm (DEMO_MODE off) into a SQLite cache on the app DB, judges still "Judge A"/"Judge B".
    const warmTransport = mockTransport([
      async (req) => ({
        // The manager route note names that route's people, so it is written from the request's data.
        content: JSON.stringify(req.schemaName === "draftManagerIntro" ? demoDraftManagerIntro(dataBlocksOf(req) as unknown as ReferralIntroInput) : scriptedOutput(req.schemaName)),
      }),
    ]);
    setupRuntime({ primary: warmTransport });
    const logs: Array<{ call: string; provider: string; cacheHit: boolean; outcome: string }> = [];
    configureLlm({ cache: new SqliteLlmCache(db), logger: (e) => logs.push(e) });
    const warmed = await warmDemoCache();
    expect(warmed.filter((r) => !r.ok)).toEqual([]);
    expect(warmTransport.requests.length).toBeGreaterThan(0);

    // Demo: DEMO_MODE on, no network; the judges join with their own names (POST /api/join renames).
    const liveTransport = mockTransport([new Error("network must not be used")]);
    configureLlm({
      config: { ...TEST_CONFIG, demoMode: true, apiKey: undefined },
      transports: { primary: liveTransport },
    });
    logs.length = 0;
    const names = { a: "Priya Shah", b: "Marcus Lee" };
    await createCheck(db, { brand: "Lumen Skincare", goal: startFormDefaultGoal() }, DEMO_DAY_LATER);
    await designQuestions(REHEARSED_BRAND, DEMO_ENTITIES.goal);
    const live = liveFlow(DEMO_DAY_LATER, names);
    const brief = await synthesizeBrief(live.synthesis.answers, live.synthesis.evidence, live.synthesis.context);
    const claims = await checkOffer(live.offer.offerText, live.offer.answers, live.offer.publicFacts);
    const intro = await draftIntro(live.intro.requester, live.intro.mutual, live.intro.insider, live.intro.goal);

    expect(liveTransport.requests).toHaveLength(0);
    const calls = ["parseTarget", "matchEvidence", "designQuestions", "synthesizeBrief", "checkOffer", "draftIntro"];
    for (const call of calls) {
      expect(logs.filter((l) => l.call === call), call).toEqual([
        expect.objectContaining({ provider: "cache", cacheHit: true, outcome: "ok" }),
      ]);
    }
    expect(intro.body.startsWith("Hi Priya,")).toBe(true);
    expect(intro.subject).toBe("Quick forward to Marcus Lee?");
    expect(intro.body).not.toMatch(/Judge/);
    // Full tokens restore to full names; the bare first word goes to the mutual (context.mutualName).
    expect(brief.find((i) => i.kind === "ask_for")?.text).toBe("Ask Priya Shah to confirm the rate Priya said.");
    expect(brief.find((i) => i.kind === "contact")?.citations).toEqual([DEMO_IDS.answers.judgeB]);
    expect(claims[0]?.reason).toBe("Marcus Lee did not confirm the rate.");
  });
});

/** Model replies for the warm run, written with the tokens as the real model does. */
function scriptedOutput(call: string): unknown {
  switch (call) {
    case "parseTarget":
      return { brand: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare", goal: DEMO_ENTITIES.goal };
    case "designQuestions":
      return LLM_CALL_SPECS.designQuestions.demo({ brand: REHEARSED_BRAND, goal: DEMO_ENTITIES.goal });
    case "matchEvidence":
      return { matches: [] };
    case "synthesizeBrief":
      return {
        items: [
          { kind: "ask_for", text: "Ask Judge A to confirm the rate Judge said.", citations: [DEMO_IDS.answers.judgeB] },
          { kind: "contact", text: "Judge B says pitch Dana in partnerships.", citations: [DEMO_IDS.answers.judgeB] },
        ],
      };
    case "checkOffer":
      return { claims: [{ claim: "Pays $2,500 for one reel", status: "unverified", citations: [], reason: "Judge B did not confirm the rate." }] };
    case "draftIntro":
      return {
        subject: "Quick forward to Judge B?",
        body: "Hi Judge, could you forward this to Judge B? I'm Riley, asking about a paid reel with Lumen Skincare. Thanks either way. Riley",
      };
    // Managers feature (warmed alongside the brand calls; never a brand key).
    case "synthesizeManagerBrief":
      return { items: [{ kind: "red_flag", text: "None of the 3 clients would sign again.", citations: ["ans_mgr_star_1"] }] };
    case "checkManagerOffer":
      // checkManagerOffer@5: a claim is the offer's own words.
      return { claims: [{ claim: "A one-time $299 onboarding fee", status: "unverified", citations: [], reason: "Paying first is a scam pattern." }] };
    case "draftReferralIntro":
      return {
        subject: "Intro to Leah?",
        body: "Hi Tamsin, could you pass this to Leah? Leah works with Brightline Creator Management, and I'd love an intro. Riley",
      };
    default:
      throw new Error(`unexpected call ${call}`);
  }
}

describe("warmed cache keys == live demo keys (names, DEMO_MODE serving)", () => {
  it("a name containing $ or ( still masks to the default key and restores literally", async () => {
    const names = { a: "Jo $& (Lee)", b: "Sam $1 Ray" };
    const warm = buildRehearsedInputs();
    const live = liveFlow(DEMO_DAY_LATER, names);
    expect(keyOf("draftIntro", live.intro, names)).toBe(keyOf("draftIntro", warm.intro));

    const transport = mockTransport([new Error("network must not be used")]);
    const { cache } = setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } });
    configureLlm({ nameAliases: () => judgeAliases(names) });
    await cache.set(keyOf("draftIntro", warm.intro), scriptedOutput("draftIntro"));
    const intro = await draftIntro(live.intro.requester, live.intro.mutual, live.intro.insider, live.intro.goal);
    expect(intro.subject).toBe("Quick forward to Sam $1 Ray?");
    expect(intro.body.startsWith("Hi Jo, could you forward this to Sam $1 Ray?")).toBe(true);
    expect(transport.requests).toHaveLength(0);
  });

  it("DEMO_MODE serves the warmed synthesizeBrief entry for the live input (no fixture, no network)", async () => {
    const transport = mockTransport([new Error("network must not be used")]);
    const { cache, logs } = setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } }) as unknown as {
      cache: { set(k: string, v: unknown, m: { call: string; model: string }): Promise<void> | void };
      logs: Array<{ call: string; provider: string; cacheHit: boolean }>;
    };
    const warm = buildRehearsedInputs();
    const marker = { items: [{ kind: "contact", text: "WARMED REAL MODEL OUTPUT", citations: [DEMO_IDS.answers.judgeB] }] };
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

  it("POST /api/checks path (createCheck) in DEMO_MODE serves parseTarget + matchEvidence from the warmed cache", async () => {
    const transport = mockTransport([new Error("network must not be used")]);
    const { cache, logs } = setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } }) as unknown as {
      cache: { set(k: string, v: unknown, m: { call: string; model: string }): Promise<void> | void };
      logs: Array<{ call: string; provider: string; cacheHit: boolean; outcome: string }>;
    };
    const warm = buildRehearsedInputs();
    await cache.set(
      keyOf("parseTarget", warm.parseTargets[0]),
      { brand: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare", goal: warm.goal },
      { call: "parseTarget", model: TEST_CONFIG.modelFast },
    );
    await cache.set(
      keyOf("matchEvidence", { brand: warm.brand, candidates: warm.candidates }),
      {
        matches: warm.candidates.map((c) => ({ candidateId: c.id, matches: false, relation: "none", reason: "WARMED" })),
      },
      { call: "matchEvidence", model: TEST_CONFIG.model },
    );
    configureLlm({ logger: (e) => logs.push(e) });

    await createCheck(db, { brand: "Lumen Skincare", goal: startFormDefaultGoal() }, DEMO_DAY_LATER);
    const ok = logs.filter((l) => l.outcome === "ok");
    expect(ok.find((l) => l.call === "parseTarget")).toMatchObject({ provider: "cache", cacheHit: true });
    expect(ok.find((l) => l.call === "matchEvidence")).toMatchObject({ provider: "cache", cacheHit: true });
    expect(transport.requests).toHaveLength(0);
  });
});
