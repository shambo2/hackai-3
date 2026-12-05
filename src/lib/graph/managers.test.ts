import { describe, expect, it } from "vitest";
import {
  answerRedFlags,
  bestReferralPath,
  classifyRedFlag,
  COMMISSION_HIGH_PCT,
  COMMISSION_LOW_PCT,
  CONFIDENCE_K,
  formatFollowers,
  MANAGER_SCORE_WEIGHTS,
  NEUTRAL_COMPONENT,
  parseCommissionMidpoint,
  parseContractMonths,
  rankManagers,
  RED_FLAG_PENALTIES,
  similarCreators,
  type CreatorProfileInput,
  type ManagerClientAnswerInput,
  type ManagershipInput,
} from "./managers";
import type { TieInput } from "./types";

describe("constants", () => {
  it("weights sum to 1 and defaults are the documented ones", () => {
    const w = MANAGER_SCORE_WEIGHTS;
    expect(w.commission + w.again + w.deals).toBeCloseTo(1, 12);
    expect([COMMISSION_LOW_PCT, COMMISSION_HIGH_PCT, NEUTRAL_COMPONENT, CONFIDENCE_K]).toEqual([10, 30, 0.5, 1]);
    expect(RED_FLAG_PENALTIES.upfront_fee).toBe(0.3);
  });
});

describe("parsers", () => {
  it("parseCommissionMidpoint", () => {
    expect(parseCommissionMidpoint("15-20%")).toBe(17.5); // (15+20)/2
    expect(parseCommissionMidpoint("15–20%")).toBe(17.5); // en dash
    expect(parseCommissionMidpoint("15% - 20%")).toBe(17.5);
    expect(parseCommissionMidpoint("15 to 20 percent")).toBe(17.5);
    expect(parseCommissionMidpoint("20%")).toBe(20);
    expect(parseCommissionMidpoint("12.5")).toBe(12.5);
    expect(parseCommissionMidpoint("20% plus 5% on renewals")).toBe(20); // no range → first number
    expect(parseCommissionMidpoint("ask them")).toBeNull();
    expect(parseCommissionMidpoint("150%")).toBeNull();
    expect(parseCommissionMidpoint("")).toBeNull();
    expect(parseCommissionMidpoint(null)).toBeNull();
    expect(parseCommissionMidpoint(undefined)).toBeNull();
  });

  it("parseContractMonths", () => {
    expect(parseContractMonths("18 months")).toBe(18);
    expect(parseContractMonths("2 years exclusive")).toBe(24);
    expect(parseContractMonths("1 yr")).toBe(12);
    expect(parseContractMonths("6 mo")).toBe(6);
    expect(parseContractMonths("open-ended")).toBeNull();
    expect(parseContractMonths(null)).toBeNull();
  });

  it("classifyRedFlag", () => {
    expect(classifyRedFlag("Upfront fee of $500")).toBe("upfront_fee");
    expect(classifyRedFlag("upfront_fee")).toBe("upfront_fee");
    expect(classifyRedFlag("asked me to pay to join")).toBe("upfront_fee");
    expect(classifyRedFlag("takes a cut of self-found deals")).toBe("cut_of_own_deals");
    expect(classifyRedFlag("cut_of_own_deals")).toBe("cut_of_own_deals");
    expect(classifyRedFlag("3 year exclusive")).toBe("long_exclusive");
    expect(classifyRedFlag("slow to reply")).toBe("other");
    expect(classifyRedFlag("none")).toBeNull();
    expect(classifyRedFlag("  ")).toBeNull();
  });

  it("answerRedFlags splits strings and derives long_exclusive from contract terms", () => {
    const base = { id: "a", creatorId: "c", managerId: "m" };
    const f1 = answerRedFlags({ ...base, redFlags: "upfront fee; slow to reply,\nnone" });
    expect([...f1.keys()]).toEqual(["upfront_fee", "other"]);
    // 24 months > 12 and says exclusive → long_exclusive
    expect([...answerRedFlags({ ...base, contractLength: "24 months exclusive" }).keys()]).toEqual(["long_exclusive"]);
    // exclusivity in exitTerms counts too
    expect([...answerRedFlags({ ...base, contractLength: "2 years", exitTerms: "exclusive" }).keys()]).toEqual([
      "long_exclusive",
    ]);
    // exactly 12 months is not "longer than 12"
    expect(answerRedFlags({ ...base, contractLength: "12 months exclusive" }).size).toBe(0);
    // long but not exclusive
    expect(answerRedFlags({ ...base, contractLength: "36 months" }).size).toBe(0);
    expect(answerRedFlags({ ...base, redFlags: ["", "n/a"] }).size).toBe(0);
  });

  it("formatFollowers", () => {
    expect(formatFollowers(950)).toBe("950");
    expect(formatFollowers(30_000)).toBe("30K");
    expect(formatFollowers(12_500)).toBe("12.5K");
    expect(formatFollowers(1_200_000)).toBe("1.2M");
  });
});

describe("similarCreators", () => {
  /*
   * Requester R: Fitness, 40K. Band 0.5x..2x → 20K..80K inclusive.
   *   C 50K → ratio 1.25, |ln| = 0.223   (kept)
   *   H 30K → ratio 0.75, |ln| = 0.288   (kept)
   *   A 20K → ratio 0.5,  |ln| = 0.693   (kept, lower edge)
   *   B 80K → ratio 2.0,  |ln| = 0.693   (kept, upper edge; ties A → A before B by id)
   *   D 81K → ratio 2.025               (out)
   *   E Cooking                         (out: niche)
   *   F niche null, G followers null    (out: missing data)
   * Expected order: C, H, A, B.
   */
  const R: CreatorProfileInput = { id: "R", niche: "Fitness", followerCount: 40_000 };
  const creators: CreatorProfileInput[] = [
    R,
    { id: "B", niche: "Fitness", followerCount: 80_000 },
    { id: "A", niche: " fitness ", followerCount: 20_000 },
    { id: "D", niche: "Fitness", followerCount: 81_000 },
    { id: "C", niche: "FITNESS", followerCount: 50_000 },
    { id: "E", niche: "Cooking", followerCount: 40_000 },
    { id: "F", niche: null, followerCount: 40_000 },
    { id: "G", niche: "Fitness", followerCount: null },
    { id: "H", niche: "Fitness", followerCount: 30_000 },
  ];

  it("keeps same niche within the size band, closest size first, ties by id", () => {
    const out = similarCreators(R, creators);
    expect(out.map((c) => c.id)).toEqual(["C", "H", "A", "B"]);
    expect(out[0]).toEqual({ id: "C", niche: "FITNESS", followerCount: 50_000, ratio: 1.25 });
  });

  it("respects a custom band", () => {
    // 0.75..1.25 → C (1.25) and H (0.75) only
    expect(similarCreators(R, creators, { minRatio: 0.75, maxRatio: 1.25 }).map((c) => c.id)).toEqual(["C", "H"]);
  });

  it("returns [] when the requester has no niche or follower count, or nobody matches", () => {
    expect(similarCreators({ id: "R", niche: null, followerCount: 40_000 }, creators)).toEqual([]);
    expect(similarCreators({ id: "R", niche: "Fitness", followerCount: 0 }, creators)).toEqual([]);
    expect(similarCreators({ id: "R", niche: "Gaming", followerCount: 40_000 }, creators)).toEqual([]);
  });
});

/*
 * rankManagers fixture. Similar creators c1..c5 (x9 is NOT similar).
 *
 * M1 clients c1, c2 (+ x9, ignored):
 *   a1 c1: "15-20%" → 17.5, again yes, deals true
 *   a2 c2: "20%"    → 20,   again yes, deals false, followersAtSigning 55K
 *   avgMid = 18.75 → commission = (30 − 18.75)/20 = 0.5625
 *   again = 2/2 = 1, deals = 1/2 = 0.5
 *   base = 0.3·0.5625 + 0.45·1 + 0.25·0.5 = 0.16875 + 0.45 + 0.125 = 0.74375
 *   penalty 0, confidence = 2/3 → score = 0.74375 · 2/3 = 0.4958333…
 *   readiness: c1 from managership 30K, c2 from answer 55K → "30K-55K"
 *
 * M2 (one client) c3:
 *   a3 "12%" → commission (30 − 12)/20 = 0.9, again yes, deals true
 *   base = 0.27 + 0.45 + 0.25 = 0.97, confidence 1/2 → score 0.485
 *   readiness: c3 current 45K → "45K"
 *
 * M3 (all unhappy) c4, c5:
 *   a4 c4: "25-35%" → 30, again no, deals false, flags upfront fee + cut of self-found deals
 *   a5 c5: no commission, again unsure, deals unknown, "24 months exclusive" → long_exclusive
 *   commission = (30 − 30)/20 = 0, again = 0/2 = 0, deals = 0/1 = 0 → base 0
 *   penalty = 0.3·½ + 0.2·½ + 0.2·½ = 0.35 → score = max(0, −0.35)·2/3 = 0
 *
 * Order: M1 (0.4958) > M2 (0.485) > M3 (0).
 */
const similar: CreatorProfileInput[] = [
  { id: "c1", niche: "Fitness", followerCount: 35_000 },
  { id: "c2", niche: "Fitness", followerCount: 60_000 },
  { id: "c3", niche: "Fitness", followerCount: 45_000 },
  { id: "c4", niche: "Fitness", followerCount: 50_000 },
  { id: "c5", niche: "Fitness", followerCount: 40_000 },
];
const managerships: ManagershipInput[] = [
  { creatorId: "c1", managerId: "M1", followersAtSigning: 30_000 },
  { creatorId: "c2", managerId: "M1" },
  { creatorId: "x9", managerId: "M1", followersAtSigning: 1_000 },
  { creatorId: "c3", managerId: "M2" },
  { creatorId: "c4", managerId: "M3" },
  { creatorId: "c5", managerId: "M3" },
];
const answers: ManagerClientAnswerInput[] = [
  { id: "a5", creatorId: "c5", managerId: "M3", again: "unsure", contractLength: "24 months exclusive" },
  { id: "a1", creatorId: "c1", managerId: "M1", commissionRange: "15-20%", again: "yes", dealsCameIn: true },
  {
    id: "a2",
    creatorId: "c2",
    managerId: "M1",
    commissionRange: "20%",
    again: "yes",
    dealsCameIn: false,
    followersAtSigning: 55_000,
  },
  { id: "a3", creatorId: "c3", managerId: "M2", commissionRange: "12%", again: "yes", dealsCameIn: true },
  {
    id: "a4",
    creatorId: "c4",
    managerId: "M3",
    commissionRange: "25-35%",
    again: "no",
    dealsCameIn: false,
    redFlags: ["Upfront fee", "cut of self-found deals"],
  },
  { id: "ax", creatorId: "x9", managerId: "M1", commissionRange: "50%", again: "no" }, // not similar → ignored
];

describe("rankManagers", () => {
  const ranked = rankManagers(similar, managerships, answers);

  it("orders managers by score with hand-computed values", () => {
    expect(ranked.map((m) => [m.managerId, m.rank])).toEqual([
      ["M1", 1],
      ["M2", 2],
      ["M3", 3],
    ]);
    const [m1, m2, m3] = ranked;
    expect(m1.base).toBeCloseTo(0.74375, 12);
    expect(m1.confidence).toBeCloseTo(2 / 3, 12);
    expect(m1.score).toBeCloseTo(0.4958333333, 9);
    expect(m2.score).toBeCloseTo(0.485, 12);
    expect(m3.score).toBe(0);
  });

  it("returns the breakdown and the answer ids behind each number", () => {
    const m1 = ranked[0];
    expect(m1.clientIds).toEqual(["c1", "c2"]); // x9 is not similar
    expect(m1.answerIds).toEqual(["a1", "a2"]);
    expect(m1.commission).toEqual({ value: 0.5625, known: true, answerIds: ["a1", "a2"], avgMidpointPct: 18.75 });
    expect(m1.again).toMatchObject({ value: 1, positive: 2, total: 2, share: 1, positiveAnswerIds: ["a1", "a2"] });
    expect(m1.deals).toMatchObject({ value: 0.5, positive: 1, total: 2, answerIds: ["a1", "a2"], positiveAnswerIds: ["a1"] });
    expect(m1.redFlags).toEqual([]);
    expect(m1.penalty).toBe(0);
    expect(m1.happyClientIds).toEqual(["c1", "c2"]);
    expect(m1.happyAnswerIds).toEqual({ c1: ["a1"], c2: ["a2"] });
  });

  it("computes the readiness range with its sources", () => {
    expect(ranked[0].readiness).toEqual({
      minFollowers: 30_000,
      maxFollowers: 55_000,
      label: "30K-55K",
      sources: [
        { creatorId: "c1", followers: 30_000, source: "managership", answerIds: [] },
        { creatorId: "c2", followers: 55_000, source: "answer", answerIds: ["a2"] },
      ],
    });
    // one client, only a current count → single value label
    expect(ranked[1].readiness).toEqual({
      minFollowers: 45_000,
      maxFollowers: 45_000,
      label: "45K",
      sources: [{ creatorId: "c3", followers: 45_000, source: "current", answerIds: [] }],
    });
  });

  it("manager with one client is damped by confidence 1/(1+1)", () => {
    const m2 = ranked[1];
    expect(m2.clientIds).toEqual(["c3"]);
    expect(m2.base).toBeCloseTo(0.97, 12);
    expect(m2.confidence).toBe(0.5);
  });

  it("all clients unhappy: score 0, red flags with penalties and ids, no referral candidates", () => {
    const m3 = ranked[2];
    expect(m3.again).toMatchObject({ positive: 0, total: 2, share: 0, value: 0 });
    expect(m3.deals).toMatchObject({ positive: 0, total: 1, answerIds: ["a4"] }); // a5 unknown
    expect(m3.commission).toMatchObject({ value: 0, avgMidpointPct: 30, answerIds: ["a4"] });
    expect(m3.penalty).toBeCloseTo(0.35, 12);
    expect(m3.redFlags.map((f) => [f.kind, f.count, f.answerIds])).toEqual([
      ["upfront_fee", 1, ["a4"]], // 0.3 × ½ = 0.15
      ["long_exclusive", 1, ["a5"]], // 0.2 × ½ = 0.10 (ties cut_of_own_deals → kind order)
      ["cut_of_own_deals", 1, ["a4"]], // 0.2 × ½ = 0.10
    ]);
    expect(m3.redFlags[0].penalty).toBeCloseTo(0.15, 12);
    expect(m3.redFlags[0].texts).toEqual(["Upfront fee"]);
    expect(m3.happyClientIds).toEqual([]);
    expect(m3.happyAnswerIds).toEqual({});
  });

  it("missing commission uses the neutral value and is marked unknown", () => {
    // a "ask them" (unparseable), again yes, deals unknown:
    //   commission 0.5 (neutral), again 1, deals 0.5 (neutral)
    //   base = 0.15 + 0.45 + 0.125 = 0.725, confidence ½ → 0.3625
    const r = rankManagers(
      [{ id: "c1" }],
      [{ creatorId: "c1", managerId: "M" }],
      [{ id: "a", creatorId: "c1", managerId: "M", commissionRange: "ask them", again: "yes" }],
    );
    expect(r[0].commission).toEqual({ value: 0.5, known: false, answerIds: [], avgMidpointPct: null });
    expect(r[0].deals.known).toBe(false);
    expect(r[0].score).toBeCloseTo(0.3625, 12);
    expect(r[0].readiness).toBeNull(); // no follower data at all
  });

  it("breaks score ties by manager id", () => {
    // Identical answers → identical scores; MA before MB regardless of input order.
    const r = rankManagers(
      [{ id: "c1" }, { id: "c2" }],
      [
        { creatorId: "c2", managerId: "MB" },
        { creatorId: "c1", managerId: "MA" },
      ],
      [
        { id: "b", creatorId: "c2", managerId: "MB", commissionRange: "20%", again: "yes" },
        { id: "a", creatorId: "c1", managerId: "MA", commissionRange: "20%", again: "yes" },
      ],
    );
    expect(r.map((m) => m.managerId)).toEqual(["MA", "MB"]);
    expect(r[0].score).toBe(r[1].score);
  });

  it("manager with clients but no answers scores 0; answers alone also make a client", () => {
    const r = rankManagers(
      [{ id: "c1" }, { id: "c2" }],
      [{ creatorId: "c1", managerId: "Quiet" }],
      [{ id: "a", creatorId: "c2", managerId: "Talker", again: "no" }],
    );
    // Talker: again 0, commission neutral 0.5, deals neutral 0.5 → base 0.15 + 0 + 0.125 = 0.275, × ½ = 0.1375
    expect(r.map((m) => [m.managerId, m.score])).toEqual([
      ["Talker", expect.closeTo(0.1375, 12)],
      ["Quiet", 0],
    ]);
    expect(r[0].clientIds).toEqual(["c2"]);
    expect(r[1].confidence).toBe(0);
    expect(r[1].answerIds).toEqual([]);
  });

  it("returns [] when there are no similar creators", () => {
    expect(rankManagers([], managerships, answers)).toEqual([]);
  });

  it("accepts option overrides", () => {
    // Only again counts, K = 0 → M1 score = 1, M3 = 0 (penalty still applies)
    const r = rankManagers(similar, managerships, answers, {
      weights: { commission: 0, deals: 0, again: 1 },
      confidenceK: 0,
      redFlagPenalties: { upfront_fee: 0 },
    });
    expect(r.find((m) => m.managerId === "M1")?.score).toBe(1);
    expect(r.find((m) => m.managerId === "M3")?.penalty).toBeCloseTo(0.2, 12); // 0.1 + 0.1
  });
});

describe("bestReferralPath", () => {
  const t = (id: string, aId: string, bId: string, weight: number): TieInput => ({
    id,
    aId,
    bId,
    type: "met",
    weight,
    detail: "",
  });
  const m1 = rankManagers(similar, managerships, answers)[0]; // happy: c1 (a1), c2 (a2)

  it("picks the happy client with the strongest path", () => {
    // R–X 0.9, X–c1 0.5 → 0.45 (0.9 out of band, no bonus); R–c2 0.4 direct → 0.4. c1 wins.
    const ties = [t("rx", "R", "X", 0.9), t("xc1", "X", "c1", 0.5), t("rc2", "R", "c2", 0.4)];
    const p = bestReferralPath(ties, "R", m1);
    expect(p?.clientId).toBe("c1");
    expect(p?.managerId).toBe("M1");
    expect(p?.path.nodes).toEqual(["R", "X", "c1"]);
    expect(p?.path.strength).toBeCloseTo(0.45, 12);
    expect(p?.answerIds).toEqual(["a1"]);
  });

  it("equal strength: fewer hops, then client id", () => {
    // c1 via X: 1.0 × 0.5 = 0.5 (2 hops); c2 direct 0.5 (1 hop) → c2
    const hops = [t("rx", "R", "X", 1), t("xc1", "X", "c1", 0.5), t("rc2", "R", "c2", 0.5)];
    expect(bestReferralPath(hops, "R", m1)?.clientId).toBe("c2");
    // both direct 0.5 → c1 by id
    const ids = [t("rc2", "R", "c2", 0.5), t("rc1", "R", "c1", 0.5)];
    expect(bestReferralPath(ids, "R", m1)?.clientId).toBe("c1");
  });

  it("returns null when no happy client is reachable within 3 hops", () => {
    // c1 at 4 hops, c2 disconnected
    const ties = [t("1", "R", "P", 0.9), t("2", "P", "Q", 0.9), t("3", "Q", "S", 0.9), t("4", "S", "c1", 0.9)];
    expect(bestReferralPath(ties, "R", m1)).toBeNull();
  });

  it("returns null when the manager has no happy clients, and skips the requester", () => {
    const m3 = rankManagers(similar, managerships, answers)[2];
    expect(bestReferralPath([t("r4", "R", "c4", 0.9)], "R", m3)).toBeNull();
    // requester is c1 itself: only c2 is a candidate
    expect(bestReferralPath([t("12", "c1", "c2", 0.6)], "c1", m1)?.clientId).toBe("c2");
  });
});
