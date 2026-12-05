import { describe, expect, it } from "vitest";
import {
  MAX_HOPS,
  MODERATE_BAND_MAX,
  MODERATE_BAND_MIN,
  MODERATE_TIE_BONUS,
  VERY_WEAK_TIE,
  buildAdjacency,
  findPath,
  findPaths,
  inModerateBand,
  pathBonus,
  shortestPaths,
} from "./paths";
import type { TieInput } from "./types";

let n = 0;
function tie(aId: string, bId: string, weight: number, p: Partial<TieInput> = {}): TieInput {
  n += 1;
  return { id: `t${String(n).padStart(3, "0")}`, aId, bId, weight, type: "met", detail: `${aId}-${bId}`, ...p };
}

/*
 * 6-node fixture (S = requester):
 *
 *   S --0.9-- A --0.8-- C --0.5-- D --0.9-- E
 *   |         |         |         |
 *   0.5       +---0.3---|---------+
 *   |                   |
 *   B -------0.9--------+
 *
 * Hand-computed best paths (≤3 hops):
 *   A: S-A                     = 0.9
 *   C: S-A-C   0.9×0.8         = 0.72   (vs S-B-C 0.45)
 *   B: S-A-C-B 0.9×0.8×0.9     = 0.648  (beats direct S-B 0.5)
 *   D: S-A-C-D 0.9×0.8×0.5     = 0.36   (vs S-A-D 0.27, S-B-C-D 0.225)
 *   E: S-A-D-E 0.9×0.3×0.9     = 0.243  (S-A-C-D-E = 0.324 is 4 hops → not allowed)
 */
const fixture: TieInput[] = [
  { id: "sa", aId: "S", bId: "A", type: "shared_buyers", weight: 0.9, detail: "3 shared buyers" },
  { id: "sb", aId: "S", bId: "B", type: "community", weight: 0.5, detail: "same Discord" },
  { id: "ac", aId: "A", bId: "C", type: "email", weight: 0.8, detail: "12 emails" },
  { id: "bc", aId: "C", bId: "B", type: "met", weight: 0.9, detail: "met at VidCon" },
  { id: "cd", aId: "C", bId: "D", type: "contact", weight: 0.5, detail: "in contacts" },
  { id: "ad", aId: "D", bId: "A", type: "community", weight: 0.3, detail: "same Slack" },
  { id: "de", aId: "D", bId: "E", type: "met", weight: 0.9, detail: "roommates" },
];

describe("findPaths — 6-node fixture", () => {
  const paths = findPaths(fixture, "S");

  it("finds the known shortest paths and strengths", () => {
    expect(paths.get("A")?.nodes).toEqual(["S", "A"]);
    expect(paths.get("A")?.strength).toBeCloseTo(0.9, 12);
    expect(paths.get("C")?.nodes).toEqual(["S", "A", "C"]);
    expect(paths.get("C")?.strength).toBeCloseTo(0.72, 12);
    expect(paths.get("B")?.nodes).toEqual(["S", "A", "C", "B"]);
    expect(paths.get("B")?.strength).toBeCloseTo(0.648, 12);
    expect(paths.get("D")?.nodes).toEqual(["S", "A", "C", "D"]);
    expect(paths.get("D")?.strength).toBeCloseTo(0.36, 12);
  });

  it("respects the 3-hop cap when the cheapest prefix is already 3 hops", () => {
    // Cheapest to D is 3 hops, so E must use the 2-hop D state: S-A-D-E = 0.243
    const e = paths.get("E");
    expect(e?.nodes).toEqual(["S", "A", "D", "E"]);
    expect(e?.hopCount).toBe(3);
    expect(e?.strength).toBeCloseTo(0.243, 12);
  });

  it("reports hops with tie ids, cost = −ln(strength), first hop and mutuals", () => {
    const d = paths.get("D")!;
    expect(d.hops.map((h) => h.tieId)).toEqual(["sa", "ac", "cd"]);
    expect(d.hops[0]).toMatchObject({ from: "S", to: "A", type: "shared_buyers", weight: 0.9 });
    expect(d.cost).toBeCloseTo(-Math.log(0.36), 12);
    expect(d.firstHop).toBe("A");
    expect(d.mutuals).toEqual(["A", "C"]);
    expect(d.direct).toBe(false);
    expect(d.bonusApplied).toBe(false);
    expect(d.effectiveStrength).toBe(d.strength);
    const a = paths.get("A")!;
    expect(a.direct).toBe(true);
    expect(a.mutuals).toEqual([]);
    expect(a.firstHop).toBe("A");
  });

  it("builds a 'why this path' string from tie details using the label fn", () => {
    const names: Record<string, string> = { S: "You", A: "Maya", C: "Theo" };
    const c = findPath(fixture, "S", "C", { label: (id) => names[id] ?? id })!;
    expect(c.whyItems).toEqual([
      "You → Maya: shared buyers (0.90) — 3 shared buyers",
      "Maya → Theo: email contacts (0.80) — 12 emails",
    ]);
    expect(c.why).toBe(c.whyItems.join("; "));
  });

  it("excludes the source itself", () => {
    expect(paths.has("S")).toBe(false);
    expect(findPath(fixture, "S", "S")).toBeNull();
  });

  it("shortestPaths is an alias", () => {
    expect(shortestPaths).toBe(findPaths);
  });
});

describe("findPaths — edge cases", () => {
  it("prefers 2 strong edges over 1 weak edge", () => {
    // direct 0.3 vs 0.9×0.9 = 0.81
    const p = findPath([tie("S", "X", 0.3), tie("S", "Y", 0.9), tie("Y", "X", 0.9)], "S", "X")!;
    expect(p.nodes).toEqual(["S", "Y", "X"]);
    expect(p.strength).toBeCloseTo(0.81, 12);
  });

  it("a target only reachable in 4 hops is unreachable", () => {
    const chain = [tie("S", "n1", 0.9), tie("n1", "n2", 0.9), tie("n2", "n3", 0.9), tie("n3", "n4", 0.9)];
    const paths = findPaths(chain, "S");
    expect(paths.get("n3")?.hopCount).toBe(3);
    expect(paths.has("n4")).toBe(false);
    expect(findPath(chain, "S", "n4")).toBeNull();
    expect(MAX_HOPS).toBe(3);
  });

  it("maxHops option can only lower the cap", () => {
    const chain = [tie("S", "n1", 0.9), tie("n1", "n2", 0.9)];
    expect(findPaths(chain, "S", { maxHops: 1 }).has("n2")).toBe(false);
    expect(findPaths(chain, "S", { maxHops: 9 }).get("n2")?.hopCount).toBe(2);
  });

  it("disconnected target returns null; unknown source returns empty", () => {
    const ties = [tie("S", "A", 0.9), tie("X", "Y", 0.9)];
    expect(findPath(ties, "S", "Y")).toBeNull();
    expect(findPaths(ties, "nobody").size).toBe(0);
  });

  it("cycles do not loop and paths stay simple", () => {
    // all-1.0 triangle + tail: every path has cost 0; must terminate
    const ties = [tie("S", "A", 1), tie("A", "B", 1), tie("B", "S", 1), tie("B", "C", 1)];
    const paths = findPaths(ties, "S");
    expect(paths.get("A")?.nodes).toEqual(["S", "A"]);
    expect(paths.get("B")?.nodes).toEqual(["S", "B"]); // fewer hops wins at equal cost
    expect(paths.get("C")?.nodes).toEqual(["S", "B", "C"]);
    expect(paths.get("C")?.strength).toBe(1);
    expect(paths.get("C")?.cost).toBe(0);
    for (const p of paths.values()) expect(new Set(p.nodes).size).toBe(p.nodes.length);
  });

  it("ignores w <= 0, NaN and self-loops; clamps w > 1", () => {
    const ties = [tie("S", "A", 0), tie("S", "B", -1), tie("S", "C", Number.NaN), tie("S", "S", 1), tie("S", "D", 1.5)];
    const paths = findPaths(ties, "S");
    expect([...paths.keys()]).toEqual(["D"]);
    expect(paths.get("D")?.strength).toBe(1);
    expect(buildAdjacency(ties).get("S")?.length).toBe(1);
  });

  it("equal-cost ties resolve deterministically regardless of input order", () => {
    // S-A-T = 0.5×0.8 = 0.4 and S-B-T = 0.8×0.5 = 0.4 → lexicographically smaller S,A,T
    const ties = [
      { id: "x1", aId: "S", bId: "A", type: "met" as const, weight: 0.5, detail: "" },
      { id: "x2", aId: "A", bId: "T", type: "met" as const, weight: 0.8, detail: "" },
      { id: "x3", aId: "S", bId: "B", type: "met" as const, weight: 0.8, detail: "" },
      { id: "x4", aId: "B", bId: "T", type: "met" as const, weight: 0.5, detail: "" },
    ];
    expect(findPath(ties, "S", "T")?.nodes).toEqual(["S", "A", "T"]);
    expect(findPath([...ties].reverse(), "S", "T")?.nodes).toEqual(["S", "A", "T"]);
  });

  it("parallel ties between the same pair: strongest wins, then smaller tie id", () => {
    const ties = [
      { id: "p2", aId: "S", bId: "A", type: "met" as const, weight: 0.6, detail: "" },
      { id: "p1", aId: "A", bId: "S", type: "email" as const, weight: 0.6, detail: "" },
      { id: "p0", aId: "S", bId: "A", type: "contact" as const, weight: 0.4, detail: "" },
    ];
    expect(findPath(ties, "S", "A")?.hops[0].tieId).toBe("p1");
  });
});

describe("moderately-weak-tie bonus", () => {
  it("exports named constants", () => {
    expect(MODERATE_TIE_BONUS).toBe(1.1);
    expect(MODERATE_BAND_MIN).toBe(0.3);
    expect(MODERATE_BAND_MAX).toBe(0.7);
    expect(VERY_WEAK_TIE).toBe(0.2);
  });

  it("applies only to 2-hop paths with both edges in [0.3, 0.7]", () => {
    expect(inModerateBand(0.3)).toBe(true);
    expect(inModerateBand(0.7)).toBe(true);
    expect(inModerateBand(0.29)).toBe(false);
    expect(inModerateBand(0.71)).toBe(false);
    expect(pathBonus([0.3, 0.7])).toBe(1.1);
    expect(pathBonus([0.29, 0.5])).toBe(1);
    expect(pathBonus([0.5, 0.71])).toBe(1);
    expect(pathBonus([0.5])).toBe(1);
    expect(pathBonus([0.5, 0.5, 0.5])).toBe(1);
  });

  it("in band: 2-hop 0.38×0.38 = 0.1444 ×1.1 = 0.15884 beats direct 0.15", () => {
    const p = findPath([tie("S", "T", 0.15), tie("S", "M", 0.38), tie("M", "T", 0.38)], "S", "T")!;
    expect(p.nodes).toEqual(["S", "M", "T"]);
    expect(p.bonusApplied).toBe(true);
    expect(p.strength).toBeCloseTo(0.1444, 12);
    expect(p.effectiveStrength).toBeCloseTo(0.15884, 12);
    expect(p.why).toContain("two moderate ties");
  });

  it("out of band: 2-hop 0.8×0.18 = 0.144 (no bonus) loses to direct 0.15", () => {
    const p = findPath([tie("S", "T", 0.15), tie("S", "M", 0.8), tie("M", "T", 0.18)], "S", "T")!;
    expect(p.nodes).toEqual(["S", "T"]);
    expect(p.bonusApplied).toBe(false);
    expect(p.effectiveStrength).toBeCloseTo(0.15, 12);
  });

  it("considers an in-band 2-hop path even when it is not the raw-best 2-hop path", () => {
    // raw-best 2-hop: S-P-T 0.9×0.18 = 0.162 (no bonus)
    // in-band:        S-M-T 0.4×0.4 = 0.16 ×1.1 = 0.176 → wins
    const p = findPath([tie("S", "P", 0.9), tie("P", "T", 0.18), tie("S", "M", 0.4), tie("M", "T", 0.4)], "S", "T")!;
    expect(p.nodes).toEqual(["S", "M", "T"]);
    expect(p.effectiveStrength).toBeCloseTo(0.176, 12);
  });
});
