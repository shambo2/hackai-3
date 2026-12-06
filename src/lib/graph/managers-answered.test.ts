// Answered denominator (ui-reviewer, /managers Starpath card): a client who SKIPPED a question
// did not answer it, so the card says "0 of 2 got paid deals" (no + unsure, one skipped), not
// "0 of 3". total (= N) and the ranking score are unchanged. Expected values hand-computed below.
import { describe, expect, it } from "vitest";
import { rankManagers, type CreatorProfileInput, type ManagerClientAnswerInput } from "./managers";

const similar: CreatorProfileInput[] = [
  { id: "c1", niche: "beauty", followerCount: 10_000 },
  { id: "c2", niche: "beauty", followerCount: 10_000 },
  { id: "c3", niche: "beauty", followerCount: 10_000 },
];

describe("rankManagers answered denominator", () => {
  it("Starpath shape: deals no / unsure / skipped → 0 of 2 answered; total stays 3", () => {
    const answers: ManagerClientAnswerInput[] = [
      { id: "s1", creatorId: "c1", managerId: "S", again: "no", dealsCameIn: false },
      { id: "s2", creatorId: "c2", managerId: "S", again: "unsure", dealsCameIn: "unsure" },
      { id: "s3", creatorId: "c3", managerId: "S", again: "no", dealsCameIn: null }, // skipped deals
    ];
    const [m] = rankManagers(similar, [], answers);
    const d = m.allClients.deals;
    // shared denominator (unchanged): N = 3, positive = 0
    expect(d.total).toBe(3);
    expect(d.positive).toBe(0);
    // answered: s1 (no) + s2 (unsure) = 2; s3 skipped. 0 / 2 = 0.
    expect(d.answered).toBe(2);
    expect(d.answeredShare).toBe(0);
    expect(d.answeredAnswerIds).toEqual(["s1", "s2"]);
    expect(m.allClients.dealsAnswered).toBe(2);
    // again: all three set it (no, unsure, no) → answered 3, positive 0
    expect(m.allClients.againAnswered).toBe(3);
    expect(m.allClients.again.answeredShare).toBe(0);
  });

  it("unsure counts in the denominator but not as yes", () => {
    const answers: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", again: "yes", dealsCameIn: true },
      { id: "a2", creatorId: "c2", managerId: "M", again: "unsure", dealsCameIn: "unsure" },
    ];
    const [m] = rankManagers(similar, [], answers);
    // deals: answered 2 (true, unsure), positive 1 → 1/2 = 0.5
    expect(m.allClients.deals.answered).toBe(2);
    expect(m.allClients.deals.positive).toBe(1);
    expect(m.allClients.deals.answeredShare).toBe(0.5);
    // again: answered 2 (yes, unsure), positive 1 → 0.5
    expect(m.allClients.again.answered).toBe(2);
    expect(m.allClients.again.answeredShare).toBe(0.5);
  });

  it("skipped 'would sign again' is left out of againAnswered", () => {
    const answers: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", again: "yes", dealsCameIn: true },
      { id: "a2", creatorId: "c2", managerId: "M", again: null, dealsCameIn: true }, // skipped again
    ];
    const [m] = rankManagers(similar, [], answers);
    // again: total N = 2, answered 1 (a1), positive 1 → card "1 of 1"
    expect(m.allClients.again.total).toBe(2);
    expect(m.allClients.againAnswered).toBe(1);
    expect(m.allClients.again.answeredShare).toBe(1);
    expect(m.allClients.again.answeredAnswerIds).toEqual(["a1"]);
  });

  it("all skipped → answered 0 and answeredShare null (card shows 'No answer yet')", () => {
    const answers: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", commissionRange: "20%" },
      { id: "a2", creatorId: "c2", managerId: "M", commissionRange: "20%", dealsCameIn: null, again: null },
    ];
    const [m] = rankManagers(similar, [], answers);
    expect(m.allClients.dealsAnswered).toBe(0);
    expect(m.allClients.deals.answeredShare).toBeNull();
    expect(m.allClients.deals.answeredAnswerIds).toEqual([]);
    expect(m.allClients.againAnswered).toBe(0);
    expect(m.allClients.again.answeredShare).toBeNull();
    // shared denominator untouched: N = 2, positive 0
    expect(m.allClients.deals.total).toBe(2);
  });

  it("ranking is unchanged: 'unsure' deals is unset for the score, same as null", () => {
    // dealsValue (known denominator) reads true/false only, so "unsure" and null give the same score.
    const base: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", commissionRange: "20%", again: "yes", dealsCameIn: true },
    ];
    const withUnsure = rankManagers(similar, [], [...base, { id: "a2", creatorId: "c2", managerId: "M", commissionRange: "20%", again: "yes", dealsCameIn: "unsure" }]);
    const withNull = rankManagers(similar, [], [...base, { id: "a2", creatorId: "c2", managerId: "M", commissionRange: "20%", again: "yes", dealsCameIn: null }]);
    // Score by hand: commission avg 20 → (30-20)/20 = 0.5; again 2/2 = 1; deals known 1/1 = 1.
    // base = 0.3·0.5 + 0.45·1 + 0.25·1 = 0.85; n = 2, confidence 2/3; score = 0.85·2/3 ≈ 0.566667
    expect(withUnsure[0].score).toBeCloseTo(0.85 * (2 / 3), 10);
    expect(withNull[0].score).toBe(withUnsure[0].score);
    expect(withUnsure[0].deals.total).toBe(1);
    // ...but the shown answered count differs: unsure answered, null skipped.
    expect(withUnsure[0].allClients.dealsAnswered).toBe(2);
    expect(withNull[0].allClients.dealsAnswered).toBe(1);
  });
});
