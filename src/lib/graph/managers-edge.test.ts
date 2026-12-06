// QA edge cases for the manager ranking (src/lib/graph/managers.ts): deterministic scoring
// must not read negated phrases as red flags, ranking must not depend on input order, and
// bestReferralPath stays within the 3-hop cap.
import { describe, expect, it } from "vitest";
import {
  answerRedFlags,
  bestReferralPath,
  classifyRedFlag,
  parseCommissionMidpoint,
  rankManagers,
  similarCreators,
  type ManagerClientAnswerInput,
} from "./managers";
import type { TieInput } from "./types";

describe("red-flag classification: negations", () => {
  it("'non-exclusive' is not a long exclusive contract", () => {
    expect(classifyRedFlag("Non-exclusive")).not.toBe("long_exclusive");
    expect(classifyRedFlag("non exclusive")).not.toBe("long_exclusive");
  });

  it("an 18-month non-exclusive contract adds no long_exclusive flag", () => {
    const flags = answerRedFlags({ id: "a1", creatorId: "c1", managerId: "m1", contractLength: "18 months", exitTerms: "Non-exclusive, 30 days notice" });
    expect(flags.has("long_exclusive")).toBe(false);
  });

  it("an 18-month exclusive contract does add long_exclusive", () => {
    const flags = answerRedFlags({ id: "a1", creatorId: "c1", managerId: "m1", contractLength: "18 months exclusive" });
    expect(flags.has("long_exclusive")).toBe(true);
  });
});

describe("commission parsing of the /a options", () => {
  it("every one-tap option parses to a midpoint", () => {
    for (const o of ["Under 15%", "15-20%", "20-25%", "25-30%", "30%+"]) expect(parseCommissionMidpoint(o)).not.toBeNull();
    expect(parseCommissionMidpoint("15-20%")).toBe(17.5);
    expect(parseCommissionMidpoint("30%+")).toBe(30);
  });
});

describe("determinism", () => {
  const similar = [
    { id: "c1", niche: "beauty", followerCount: 10_000 },
    { id: "c2", niche: "beauty", followerCount: 12_000 },
    { id: "c3", niche: "beauty", followerCount: 9_000 },
  ];
  const ships = [
    { creatorId: "c1", managerId: "mA", followersAtSigning: 8_000 },
    { creatorId: "c2", managerId: "mA", followersAtSigning: 11_000 },
    { creatorId: "c3", managerId: "mB", followersAtSigning: 5_000 },
  ];
  const answers: ManagerClientAnswerInput[] = [
    { id: "x2", creatorId: "c2", managerId: "mA", commissionRange: "15-20%", again: "yes", dealsCameIn: true },
    { id: "x1", creatorId: "c1", managerId: "mA", commissionRange: "20-25%", again: "no", dealsCameIn: false, redFlags: "Upfront fee" },
    { id: "x3", creatorId: "c3", managerId: "mB", commissionRange: "15-20%", again: "yes", dealsCameIn: true },
  ];

  it("rankManagers gives the same result for any input order", () => {
    const a = rankManagers(similar, ships, answers);
    const b = rankManagers([...similar].reverse(), [...ships].reverse(), [...answers].reverse());
    expect(b).toEqual(a);
  });

  it("similarCreators gives the same order for any input order", () => {
    const req = { id: "me", niche: " Beauty ", followerCount: 10_000 };
    expect(similarCreators(req, [...similar].reverse())).toEqual(similarCreators(req, similar));
  });

  it("bestReferralPath ignores a happy client 4 hops away", () => {
    const t = (aId: string, bId: string): TieInput => ({ id: `${aId}-${bId}`, aId, bId, type: "met", weight: 0.9, detail: "" });
    const ties = [t("me", "p1"), t("p1", "p2"), t("p2", "p3"), t("p3", "c9")];
    const mgr = (id: string) => ({ managerId: "mA", happyClientIds: [id], happyAnswerIds: { [id]: ["x9"] } });
    // 3 hops away is reachable (sanity: the ties are well-formed) ...
    expect(bestReferralPath(ties, "me", mgr("p3"))?.path.hopCount).toBe(3);
    // ... 4 hops is not.
    expect(bestReferralPath(ties, "me", mgr("c9"))).toBeNull();
  });
});
