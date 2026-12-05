/**
 * QA integration test (Block 1): seeded DB -> loaders -> insiderScores / findPaths /
 * rankRoutes -> DEMO_MODE synthesizeBrief -> groundBrief against listCitableIdsForCheck.
 *
 * Runs fully offline: DEMO_MODE on, no API key, global fetch stubbed to fail and counted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/connection";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import {
  getCreator,
  insertAnswer,
  insertCheck,
  insertRoute,
  listAnswersForBrands,
  listBrands,
  listCitableIdsForCheck,
  listEvidenceForBrands,
  type NewAnswer,
} from "@/lib/db/queries";
import { loadAllEvidenceInputs, loadBrandInputs, loadTargetBrandIds, loadTieInputs } from "@/lib/db/graph-input";
import { expandBrandIds, findPaths, groundBrief, insiderScores, rankRoutes } from "@/lib/graph";
import { configureLlm, resetLlmRuntime, MemoryLlmCache, synthesizeBrief, DEMO_IDS } from "@/lib/llm";
import type { AnswerForLlm, EvidenceForLlm } from "@/lib/llm";
import { TEST_CONFIG } from "@/lib/llm/test-helpers";

let db: Db;
let cleanup: () => void;
let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  fetchSpy = vi.fn(() => Promise.reject(new Error("network must not be used in DEMO_MODE")));
  vi.stubGlobal("fetch", fetchSpy);
  // DEMO_MODE, no key, no injected transports: if the engine ever left the demo path it
  // would build a real OpenRouter transport (and fail on the missing key / stubbed fetch).
  configureLlm({
    cache: new MemoryLlmCache(),
    config: { ...TEST_CONFIG, demoMode: true, apiKey: undefined },
    transports: undefined,
    logger: () => {},
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetLlmRuntime();
  cleanup();
});

function rankForLumen() {
  const now = new Date(DEMO_NOW);
  const targets = expandBrandIds(SEED_IDS.lumen, loadBrandInputs(db));
  const scores = insiderScores(loadAllEvidenceInputs(db), targets, now);
  const paths = findPaths(loadTieInputs(db), SEED_IDS.requester);
  return { targets, scores, paths, ranked: rankRoutes(scores, paths) };
}

function answersForLlm(): AnswerForLlm[] {
  return listAnswersForBrands(db, loadTargetBrandIds(db, SEED_IDS.lumen)).map((a) => ({
    id: a.id,
    insiderName: getCreator(db, a.insider_id)?.name ?? null,
    rateRange: a.rate_range,
    daysToPay: a.days_to_pay,
    contact: a.contact,
    again: a.again,
    redFlags: a.red_flags,
    note: a.note,
  }));
}

function evidenceForLlm(): EvidenceForLlm[] {
  const brandName = new Map(listBrands(db).map((b) => [b.id, b.name]));
  return listEvidenceForBrands(db, loadTargetBrandIds(db, SEED_IDS.lumen)).map((e) => ({
    id: e.id,
    type: e.type,
    detail: e.detail,
    creatorName: getCreator(db, e.creator_id)?.name ?? null,
    brandName: brandName.get(e.brand_id) ?? null,
    amountUsd: e.amount_usd,
    daysToPay: e.days_to_pay,
    date: e.last_at.slice(0, 10),
  }));
}

function newLumenCheck(): string {
  return insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal" }).id;
}

/** Simulates Judge B answering the live check through the top-ranked route. */
function judgeBAnswers(answer: Omit<NewAnswer, "routeId">): { liveId: string; checkId: string } {
  const { ranked } = rankForLumen();
  const top = ranked.selected[0];
  expect(top.insiderId).toBe(SEED_IDS.judgeB);
  const checkId = newLumenCheck();
  const route = insertRoute(db, { checkId, insiderId: top.insiderId, path: top.path.nodes, score: top.score, status: "forwarded" });
  return { liveId: insertAnswer(db, { routeId: route.id, ...answer }).id, checkId };
}

describe("seeded DB -> graph -> DEMO_MODE brief -> grounding", () => {
  it("ranks Judge B first via Judge A from the real loaders", () => {
    const { targets, ranked } = rankForLumen();
    expect(targets).toEqual([SEED_IDS.lumen, SEED_IDS.glow].sort());
    expect(ranked.selected.map((r) => r.insiderId)).toEqual([SEED_IDS.judgeB, SEED_IDS.insiderOnTime, SEED_IDS.insiderLate]);
    expect(ranked.selected[0].mutualId).toBe(SEED_IDS.judgeA);
    expect(ranked.selected[0].path.hopCount).toBeLessThanOrEqual(3);
    expect(new Set(ranked.selected.map((r) => r.firstHop)).size).toBe(ranked.selected.length);
  });

  it("before Judge B answers: only lines citing the not-yet-existing ans_judgeB are dropped", async () => {
    const items = await synthesizeBrief(answersForLlm(), evidenceForLlm(), {
      brand: "Lumen Skincare",
      goal: "paid reel deal",
      mutualName: "Judge A",
    });
    expect(items.length).toBeGreaterThan(0);
    for (const it of items) expect(it.citations.length).toBeGreaterThan(0);

    const citable = listCitableIdsForCheck(db, newLumenCheck());
    expect(citable.has(DEMO_IDS.answers.judgeB)).toBe(false);
    const { kept, dropped } = groundBrief(items, citable);

    // Every dropped line was dropped only because of ans_judgeB.
    for (const d of dropped) {
      expect(d.reason).toBe("unknown_citation");
      expect(d.unknownIds).toEqual([DEMO_IDS.answers.judgeB]);
    }
    // Every line that does not cite ans_judgeB survives, unchanged and in order.
    const notJudgeB = items.filter((i) => !i.citations.includes(DEMO_IDS.answers.judgeB));
    expect(kept).toEqual(notJudgeB);
    expect(kept.length).toBeGreaterThanOrEqual(1);
    // The contradiction evidence (agency paid 97 days late) is still in the brief.
    expect(kept.some((i) => i.citations.includes(DEMO_IDS.answers.seedLate))).toBe(true);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("after Judge B answers (scripted 'ask for Dana'): every line is kept and cites the live answer id", async () => {
    const { liveId, checkId } = judgeBAnswers({
      rateRange: "$1,500-$2,000",
      daysToPay: 60,
      contact: "Dana, brand partnerships",
      again: "yes",
      redFlags: "None",
      note: "Paid $1,800, net-60, ask for Dana not the agency",
    });
    expect(liveId).not.toBe(DEMO_IDS.answers.judgeB);

    const items = await synthesizeBrief(answersForLlm(), evidenceForLlm(), { brand: "Lumen Skincare", mutualName: "Judge A" });
    const { kept, dropped } = groundBrief(items, listCitableIdsForCheck(db, checkId));
    expect(dropped).toEqual([]);
    expect(kept).toHaveLength(items.length);
    expect(kept.some((i) => i.citations.includes(liveId))).toBe(true);
    expect(kept.flatMap((i) => i.citations)).not.toContain(DEMO_IDS.answers.judgeB);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("after Judge B answers with a different contact option: her live answer is still cited (brief not gutted)", async () => {
    // A live judge may tap any of the one-tap contact options from designQuestions.json.
    const { liveId, checkId } = judgeBAnswers({
      rateRange: "$1,500-$2,000",
      daysToPay: 60,
      contact: "Glow Agency",
      again: "yes",
      redFlags: "None",
      note: null,
    });
    const items = await synthesizeBrief(answersForLlm(), evidenceForLlm(), { brand: "Lumen Skincare", mutualName: "Judge A" });
    const { kept, dropped } = groundBrief(items, listCitableIdsForCheck(db, checkId));
    expect(dropped.map((d) => d.unknownIds)).toEqual([]);
    expect(kept.some((i) => i.citations.includes(liveId))).toBe(true);
  });
});
