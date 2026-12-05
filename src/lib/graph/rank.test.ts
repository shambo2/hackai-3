import { describe, expect, it } from "vitest";
import { findPaths } from "./paths";
import { DEFAULT_ROUTE_LIMIT, rankRoutes } from "./rank";
import type { InsiderScore } from "./score";
import type { TieInput } from "./types";

/*
 * Requester R.
 *   R-M1 0.8, M1-I1 0.9  → I1 path 0.72 (no bonus: 0.8, 0.9 out of band)
 *   R-M1 0.8, M1-I2 0.5  → I2 path 0.40
 *   R-M2 0.6, M2-I3 0.5  → I3 path 0.30, both in band → effective 0.33
 *   R-I4 0.25 (direct)   → I4 path 0.25
 *   I5 has no ties       → unreachable
 */
const ties: TieInput[] = [
  { id: "r-m1", aId: "R", bId: "M1", type: "met", weight: 0.8, detail: "" },
  { id: "m1-i1", aId: "M1", bId: "I1", type: "email", weight: 0.9, detail: "" },
  { id: "m1-i2", aId: "M1", bId: "I2", type: "community", weight: 0.5, detail: "" },
  { id: "r-m2", aId: "R", bId: "M2", type: "contact", weight: 0.6, detail: "" },
  { id: "m2-i3", aId: "M2", bId: "I3", type: "shared_buyers", weight: 0.5, detail: "" },
  { id: "r-i4", aId: "R", bId: "I4", type: "met", weight: 0.25, detail: "" },
];
const paths = findPaths(ties, "R");
const s = (creatorId: string, score: number): InsiderScore => ({ creatorId, score, breakdown: [] });

describe("rankRoutes", () => {
  it("scores insider × effective path strength and enforces distinct first hops", () => {
    // I1 1.0×0.72 = 0.72 (M1) | I2 1.5×0.40 = 0.60 (M1) | I3 1.0×0.33 = 0.33 (M2) | I4 1.0×0.25 = 0.25 (I4)
    const r = rankRoutes([s("I1", 1), s("I2", 1.5), s("I3", 1), s("I4", 1), s("I5", 2)], paths);
    expect(DEFAULT_ROUTE_LIMIT).toBe(3);
    expect(r.selected.map((x) => x.insiderId)).toEqual(["I1", "I3", "I4"]);
    expect(r.selected.map((x) => x.firstHop)).toEqual(["M1", "M2", "I4"]);
    expect(r.queue.map((x) => x.insiderId)).toEqual(["I2"]); // skipped: shares M1 with I1
    expect(r.unreachable).toEqual(["I5"]);
    expect(r.selected[0].score).toBeCloseTo(0.72, 12);
    expect(r.queue[0].score).toBeCloseTo(0.6, 12);
    expect(r.queue[0].rank).toBe(2);
    expect(r.selected[1].pathStrength).toBeCloseTo(0.33, 12);
    expect(r.selected[1].score).toBeCloseTo(0.33, 12);
  });

  it("represents a direct insider with mutualId null", () => {
    const r = rankRoutes([s("I4", 1)], paths);
    expect(r.selected[0].mutualId).toBeNull();
    expect(r.selected[0].path.direct).toBe(true);
    expect(rankRoutes([s("I1", 1)], paths).selected[0].mutualId).toBe("M1");
  });

  it("handles fewer than 3 insiders", () => {
    const r = rankRoutes([s("I3", 1)], paths);
    expect(r.selected.map((x) => x.insiderId)).toEqual(["I3"]);
    expect(r.queue).toEqual([]);
  });

  it("all candidates share a first hop → one selected, rest queued in rank order", () => {
    // I2 1.5×0.4 = 0.6 > I1 0.5×0.72 = 0.36
    const r = rankRoutes([s("I1", 0.5), s("I2", 1.5)], paths);
    expect(r.selected.map((x) => x.insiderId)).toEqual(["I2"]);
    expect(r.queue.map((x) => x.insiderId)).toEqual(["I1"]);
  });

  it("excludes the requester, zero scores; honours limit; ties broken by id", () => {
    const r = rankRoutes([s("R", 5), s("I1", 0), s("I3", 1), s("I4", 1.32)], paths, { limit: 1 });
    // I3 1.0×0.33 = 0.33, I4 1.32×0.25 = 0.33 → (near-)equal; I3 first either way (higher by float ulp, else id order)
    expect(r.unreachable).toEqual(["R"]);
    expect(r.selected.map((x) => x.insiderId)).toEqual(["I3"]);
    expect(r.queue.map((x) => x.insiderId)).toEqual(["I4"]);
    expect(rankRoutes([], paths)).toEqual({ selected: [], queue: [], unreachable: [] });
  });
});
