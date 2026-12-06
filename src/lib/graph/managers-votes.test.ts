// One vote per client (ui-reviewer, /managers loop 2): a client who answered twice counts once
// (their latest answer), and the shown stats use every client of the manager with one shared
// denominator and one citation set. Expected values are hand-computed in the comments.
import { describe, expect, it } from "vitest";
import { latestAnswerPerClient, rankManagers, type ManagerClientAnswerInput } from "./managers";

describe("latestAnswerPerClient", () => {
  it("keeps each client's latest answer by answeredAt, sorted by id", () => {
    const answers: ManagerClientAnswerInput[] = [
      { id: "a9", creatorId: "c1", managerId: "M", answeredAt: "2026-12-01T00:00:00.000Z" }, // old
      { id: "a1", creatorId: "c1", managerId: "M", answeredAt: "2026-12-05T12:00:00.000Z" }, // latest for c1 (smaller id, newer)
      { id: "a5", creatorId: "c2", managerId: "M", answeredAt: "2026-11-01T00:00:00.000Z" },
    ];
    expect(latestAnswerPerClient(answers).map((a) => a.id)).toEqual(["a1", "a5"]);
    // input order does not matter
    expect(latestAnswerPerClient([...answers].reverse()).map((a) => a.id)).toEqual(["a1", "a5"]);
  });

  it("equal times fall back to the larger id; a missing or bad time is oldest; epoch ms works", () => {
    const same = "2026-12-05T00:00:00.000Z";
    expect(
      latestAnswerPerClient([
        { id: "b", creatorId: "c", managerId: "M", answeredAt: same },
        { id: "a", creatorId: "c", managerId: "M", answeredAt: same },
      ]).map((a) => a.id),
    ).toEqual(["b"]);
    expect(
      latestAnswerPerClient([
        { id: "z", creatorId: "c", managerId: "M" }, // no time → oldest despite the larger id
        { id: "y", creatorId: "c", managerId: "M", answeredAt: "not a date" }, // unparseable → oldest too
        { id: "x", creatorId: "c", managerId: "M", answeredAt: 1 },
      ]).map((a) => a.id),
    ).toEqual(["x"]);
    // no times at all → larger id wins (z over y)
    expect(
      latestAnswerPerClient([
        { id: "y", creatorId: "c", managerId: "M" },
        { id: "z", creatorId: "c", managerId: "M" },
      ]).map((a) => a.id),
    ).toEqual(["z"]);
  });

  it("the same client answering about two managers keeps one answer per manager", () => {
    const out = latestAnswerPerClient([
      { id: "m1", creatorId: "c", managerId: "M1", answeredAt: 1 },
      { id: "m2", creatorId: "c", managerId: "M2", answeredAt: 2 },
    ]);
    expect(out.map((a) => a.id)).toEqual(["m1", "m2"]);
  });

  it("returns [] for no answers", () => {
    expect(latestAnswerPerClient([])).toEqual([]);
  });
});

describe("rankManagers: one vote per client", () => {
  // c1 answered twice: a1 (old, "no", no deals) then a3 (new, "yes", deals). c2 answered once.
  const twice: ManagerClientAnswerInput[] = [
    { id: "a1", creatorId: "c1", managerId: "M", again: "no", dealsCameIn: false, answeredAt: "2026-11-01T00:00:00.000Z" },
    { id: "a2", creatorId: "c2", managerId: "M", again: "yes", dealsCameIn: true, answeredAt: "2026-11-02T00:00:00.000Z" },
    { id: "a3", creatorId: "c1", managerId: "M", again: "yes", dealsCameIn: true, answeredAt: "2026-12-05T00:00:00.000Z" },
  ];

  it("2 answers from 1 client count once and the latest one wins", () => {
    const [m] = rankManagers([{ id: "c1" }, { id: "c2" }], [], twice);
    // Latest answers: a2 (c2 yes) and a3 (c1 yes). n = 2 clients, not 3 answers.
    //   commission unknown → 0.5; again 2/2 = 1; deals 2/2 = 1
    //   base = 0.3·0.5 + 0.45·1 + 0.25·1 = 0.85; confidence 2/3 → score 0.5666…
    // (Counting all 3 answers would give again 2/3 and confidence 3/4.)
    expect(m.answerIds).toEqual(["a2", "a3"]);
    expect(m.again).toMatchObject({ positive: 2, total: 2, share: 1, answerIds: ["a2", "a3"] });
    expect(m.base).toBeCloseTo(0.85, 12);
    expect(m.confidence).toBeCloseTo(2 / 3, 12);
    expect(m.score).toBeCloseTo(0.85 * (2 / 3), 12);
    expect(m.happyAnswerIds).toEqual({ c1: ["a3"], c2: ["a2"] });
    expect(m.allClients).toMatchObject({ clientIds: ["c1", "c2"], answerIds: ["a2", "a3"] });
    expect(m.allClients.again).toMatchObject({ positive: 2, total: 2 });
    expect(m.allClients.deals).toMatchObject({ positive: 2, total: 2 });
  });

  it("a newer 'no' replaces an older 'yes'", () => {
    const flip: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", again: "yes", answeredAt: 1 },
      { id: "a2", creatorId: "c1", managerId: "M", again: "no", answeredAt: 2 },
    ];
    const [m] = rankManagers([{ id: "c1" }], [], flip);
    expect(m.again).toMatchObject({ positive: 0, total: 1, answerIds: ["a2"] });
    expect(m.happyClientIds).toEqual([]); // c1's latest answer is not a yes
    expect(m.allClients.again).toMatchObject({ positive: 0, total: 1 });
  });

  it("red flags count clients, not answers", () => {
    const flags: ManagerClientAnswerInput[] = [
      { id: "a1", creatorId: "c1", managerId: "M", redFlags: "upfront fee", answeredAt: 1 },
      { id: "a2", creatorId: "c1", managerId: "M", redFlags: "upfront fee", answeredAt: 2 },
      { id: "a3", creatorId: "c2", managerId: "M", answeredAt: 1 },
    ];
    const [m] = rankManagers([{ id: "c1" }, { id: "c2" }], [], flags);
    // 1 of 2 clients → share ½, penalty 0.3 × ½ = 0.15
    expect(m.redFlags).toHaveLength(1);
    expect(m.redFlags[0]).toMatchObject({ kind: "upfront_fee", count: 1, answerIds: ["a2"] });
    expect(m.redFlags[0].penalty).toBeCloseTo(0.15, 12);
    expect(m.allClients.redFlags[0]).toMatchObject({ kind: "upfront_fee", count: 1, answerIds: ["a2"] });
  });
});

describe("rankManagers: shown stats use every client, one denominator", () => {
  // Similar: c1 only. Manager M has c1 (similar) and x (not similar, e.g. another niche).
  //   a1 c1: 15-20%, yes, deals true
  //   a2 x : 25%,    no,  deals skipped
  const answers: ManagerClientAnswerInput[] = [
    { id: "a1", creatorId: "c1", managerId: "M", commissionRange: "15-20%", again: "yes", dealsCameIn: true, answeredAt: 1 },
    { id: "a2", creatorId: "x", managerId: "M", commissionRange: "25%", again: "no", answeredAt: 2 },
    // Only non-similar clients → manager N is not ranked at all.
    { id: "a3", creatorId: "x", managerId: "N", commissionRange: "10%", again: "yes", answeredAt: 3 },
  ];
  const ranked = rankManagers([{ id: "c1" }], [], answers);

  it("ranks on similar clients only", () => {
    expect(ranked.map((m) => m.managerId)).toEqual(["M"]);
    const m = ranked[0];
    // a1 only: commission mid 17.5 → (30 − 17.5)/20 = 0.625; again 1; deals 1
    //   base = 0.3·0.625 + 0.45 + 0.25 = 0.8875; confidence ½ → 0.44375
    expect(m.clientIds).toEqual(["c1"]);
    expect(m.base).toBeCloseTo(0.8875, 12);
    expect(m.score).toBeCloseTo(0.44375, 12);
  });

  it("displays all clients with the same denominator and one citation set", () => {
    const s = ranked[0].allClients;
    expect(s.clientIds).toEqual(["c1", "x"]);
    expect(s.answerIds).toEqual(["a1", "a2"]);
    // again: c1 yes, x no → 1 of 2
    expect(s.again).toMatchObject({ positive: 1, total: 2, share: 0.5, answerIds: ["a1", "a2"] });
    // deals: c1 true, x skipped (counts as not yes) → 1 of 2, same denominator as again
    expect(s.deals).toMatchObject({ positive: 1, total: 2, share: 0.5, answerIds: ["a1", "a2"] });
    // commission: (17.5 + 25) / 2 = 21.25 from both answers
    expect(s.commission).toMatchObject({ avgMidpointPct: 21.25, answerIds: ["a1", "a2"] });
    expect(s.again.total).toBe(s.clientIds.length);
    expect(s.deals.total).toBe(s.clientIds.length);
  });

  it("a manager with no answers shows zero clients", () => {
    const [m] = rankManagers([{ id: "c1" }], [{ creatorId: "c1", managerId: "Quiet" }], []);
    expect(m.allClients).toMatchObject({ clientIds: [], answerIds: [], redFlags: [] });
    expect(m.allClients.again).toMatchObject({ positive: 0, total: 0, share: null, known: false });
    expect(m.allClients.commission.avgMidpointPct).toBeNull();
  });
});
