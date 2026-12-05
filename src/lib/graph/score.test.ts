import { describe, expect, it } from "vitest";
import {
  HALF_LIFE_DAYS,
  MS_PER_DAY,
  TYPE_WEIGHTS,
  ageInDays,
  decayFactor,
  expandBrandIds,
  findInsiders,
  insiderScore,
  insiderScores,
  scoreEvidence,
} from "./score";
import type { EvidenceInput, EvidenceType } from "./types";

const NOW = new Date("2026-12-05T12:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * MS_PER_DAY).toISOString();

let n = 0;
function ev(p: Partial<EvidenceInput> & { creatorId: string; type: EvidenceType }): EvidenceInput {
  n += 1;
  return { id: `e${n}`, brandId: "b1", lastAt: daysAgo(0), weight: 1, ...p };
}

describe("decayFactor / ageInDays", () => {
  it("decays to 1, 0.5, 0.25 at 0, 180, 360 days", () => {
    // 0.5^(0/180)=1, 0.5^(180/180)=0.5, 0.5^(360/180)=0.25
    expect(decayFactor(0)).toBe(1);
    expect(decayFactor(180)).toBeCloseTo(0.5, 12);
    expect(decayFactor(360)).toBeCloseTo(0.25, 12);
    expect(HALF_LIFE_DAYS).toBe(180);
  });

  it("measures age from lastAt; future → 0, invalid → Infinity (decay 0)", () => {
    expect(ageInDays(daysAgo(180), NOW)).toBeCloseTo(180, 9);
    expect(ageInDays(daysAgo(-5), NOW)).toBe(0);
    expect(ageInDays("not-a-date", NOW)).toBe(Number.POSITIVE_INFINITY);
    expect(decayFactor(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("scoreEvidence / insiderScore", () => {
  it("evidence exactly 180 days old counts half", () => {
    // invoice typeWeight 1.0 × weight 0.8 × 0.5 = 0.4
    const c = scoreEvidence(ev({ creatorId: "c1", type: "invoice", weight: 0.8, lastAt: daysAgo(180) }), NOW);
    expect(c.decay).toBeCloseTo(0.5, 12);
    expect(c.contribution).toBeCloseTo(0.4, 12);
  });

  it("empty evidence scores 0", () => {
    expect(insiderScore([], NOW)).toEqual({ score: 0, breakdown: [] });
  });

  it("type ordering invoice > email > post > answer at equal weight and age", () => {
    expect(TYPE_WEIGHTS.invoice).toBeGreaterThan(TYPE_WEIGHTS.email);
    expect(TYPE_WEIGHTS.email).toBeGreaterThan(TYPE_WEIGHTS.post);
    expect(TYPE_WEIGHTS.post).toBeGreaterThan(TYPE_WEIGHTS.answer);
    const types: EvidenceType[] = ["answer", "post", "email", "invoice"];
    const s = types.map((type) => insiderScore([ev({ creatorId: "c", type })], NOW).score);
    // 0.4 < 0.5 < 0.7 < 1.0
    expect(s).toEqual([0.4, 0.5, 0.7, 1.0]);
  });

  it("sums contributions and returns a sorted breakdown", () => {
    // invoice 1.0×0.5×1 = 0.5; email 0.7×1×0.25 (360 d) = 0.175; total 0.675
    const items = [
      ev({ id: "x-email", creatorId: "c", type: "email", weight: 1, lastAt: daysAgo(360) }),
      ev({ id: "x-inv", creatorId: "c", type: "invoice", weight: 0.5 }),
    ];
    const r = insiderScore(items, NOW);
    expect(r.score).toBeCloseTo(0.675, 12);
    expect(r.breakdown.map((b) => b.evidenceId)).toEqual(["x-inv", "x-email"]);
  });

  it("honours custom type weights and half-life; clamps negative weight to 0", () => {
    // post with custom weight 2 × 1 × 0.5^(90/90)=0.5 → 1.0
    const r = insiderScore([ev({ creatorId: "c", type: "post", lastAt: daysAgo(90) })], NOW, {
      typeWeights: { post: 2 },
      halfLifeDays: 90,
    });
    expect(r.score).toBeCloseTo(1, 12);
    expect(insiderScore([ev({ creatorId: "c", type: "invoice", weight: -3 })], NOW).score).toBe(0);
  });
});

describe("insiderScores / findInsiders", () => {
  const evidence: EvidenceInput[] = [
    { id: "a1", creatorId: "alice", brandId: "brand", type: "invoice", lastAt: daysAgo(0), weight: 0.9 }, // 0.9
    { id: "a2", creatorId: "alice", brandId: "other", type: "invoice", lastAt: daysAgo(0), weight: 1 }, // ignored
    { id: "b1", creatorId: "bob", brandId: "agency", type: "email", lastAt: daysAgo(180), weight: 1 }, // 0.7×0.5 = 0.35
    { id: "c1", creatorId: "carl", brandId: "brand", type: "post", lastAt: daysAgo(0), weight: 0.7 }, // 0.35
    { id: "d1", creatorId: "dina", brandId: "brand", type: "post", lastAt: daysAgo(0), weight: 0 }, // 0 → excluded
  ];

  it("filters by brand ids (brand + agency), sorts by score desc then id", () => {
    const r = insiderScores(evidence, ["brand", "agency"], NOW);
    // alice 0.9; bob 0.35 and carl 0.35 tie → id order bob, carl; dina excluded (score 0)
    expect(r.map((x) => x.creatorId)).toEqual(["alice", "bob", "carl"]);
    expect(r[0].score).toBeCloseTo(0.9, 12);
    expect(r[0].breakdown.map((b) => b.evidenceId)).toEqual(["a1"]);
    expect(r[1].score).toBeCloseTo(0.35, 12);
  });

  it("findInsiders is the brandIds-first alias", () => {
    expect(findInsiders(["brand", "agency"], evidence, NOW)).toEqual(insiderScores(evidence, ["brand", "agency"], NOW));
  });

  it("no matching evidence → empty list", () => {
    expect(insiderScores(evidence, ["nobody"], NOW)).toEqual([]);
  });
});

describe("expandBrandIds", () => {
  const brands = [
    { id: "brand", kind: "brand" as const, parentBrandId: null },
    { id: "ag1", kind: "agency" as const, parentBrandId: "brand" },
    { id: "ag2", kind: "agency" as const, parentBrandId: "brand" },
    { id: "else", kind: "brand" as const },
  ];
  it("brand → brand + its agencies", () => {
    expect(expandBrandIds("brand", brands)).toEqual(["ag1", "ag2", "brand"]);
  });
  it("agency → agency + parent + sibling agencies", () => {
    expect(expandBrandIds("ag1", brands)).toEqual(["ag1", "ag2", "brand"]);
  });
  it("unknown brand → itself", () => {
    expect(expandBrandIds("zzz", brands)).toEqual(["zzz"]);
  });
});
