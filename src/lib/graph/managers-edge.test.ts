// QA edge cases for the manager ranking (src/lib/graph/managers.ts): deterministic scoring
// must not read negated phrases as red flags, ranking must not depend on input order, and
// bestReferralPath stays within the 3-hop cap.
import { describe, expect, it } from "vitest";
import {
  answerRedFlags,
  bestReferralPath,
  classifyRedFlag,
  mentionsExclusive,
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

describe("red-flag classification: negation forms (hand-written)", () => {
  it("'not exclusive' is not a red flag", () => {
    // whole text is a negated phrase → nothing left → null
    expect(classifyRedFlag("not exclusive")).toBeNull();
    expect(classifyRedFlag("Contract is not exclusive")).toBe("other");
    expect(mentionsExclusive("Contract is not exclusive")).toBe(false);
  });

  it("'no exclusivity clause' is not a red flag", () => {
    expect(classifyRedFlag("no exclusivity clause")).toBeNull();
    expect(mentionsExclusive("No exclusivity clause, 30 days notice")).toBe(false);
  });

  it("'Non-Exclusive' (any case, hyphen or not) is not long_exclusive", () => {
    expect(classifyRedFlag("Non-Exclusive")).toBeNull();
    expect(classifyRedFlag("NONEXCLUSIVE")).toBeNull();
    expect(mentionsExclusive("Non-Exclusive")).toBe(false);
  });

  it("'exclusive for 18 months' is long_exclusive", () => {
    expect(classifyRedFlag("exclusive for 18 months")).toBe("long_exclusive");
    // 18 > LONG_EXCLUSIVE_MONTHS (12) → flag added from the terms
    const flags = answerRedFlags({ id: "a1", creatorId: "c1", managerId: "m1", contractLength: "18 months", exitTerms: "exclusive for 18 months" });
    expect(flags.get("long_exclusive")).toEqual(["18 months"]);
  });

  it("a negation elsewhere does not hide a real exclusive mention", () => {
    expect(classifyRedFlag("not cheap, 24 months exclusive")).toBe("long_exclusive");
    expect(mentionsExclusive("Non-exclusive at first, then exclusive for 2 years")).toBe(true);
  });

  it("'works with me exclusively for 2 years' is long_exclusive", () => {
    expect(classifyRedFlag("works with me exclusively for 2 years")).toBe("long_exclusive");
    // 2 years = 24 months > LONG_EXCLUSIVE_MONTHS (12) → flag added from the terms
    const flags = answerRedFlags({ id: "a1", creatorId: "c1", managerId: "m1", contractLength: "2 years", exitTerms: "works with me exclusively for 2 years" });
    expect(flags.get("long_exclusive")).toEqual(["2 years"]);
  });

  it("'2-year exclusivity' is long_exclusive", () => {
    expect(classifyRedFlag("2-year exclusivity")).toBe("long_exclusive");
    expect(classifyRedFlag("exclusivity for 18 months")).toBe("long_exclusive");
  });

  it("'no exclusivity' is no flag at all", () => {
    expect(classifyRedFlag("no exclusivity")).toBeNull();
    expect(classifyRedFlag("not exclusively")).toBeNull();
    // 18 months but negated → no long_exclusive from the terms
    const flags = answerRedFlags({ id: "a1", creatorId: "c1", managerId: "m1", contractLength: "18 months", exitTerms: "no exclusivity" });
    expect(flags.size).toBe(0);
  });

  it("'exclusive' must be a whole word", () => {
    // "exclusives" / "inclusive" are not the word → falls through to other
    expect(classifyRedFlag("brand exclusives only")).toBe("other");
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
