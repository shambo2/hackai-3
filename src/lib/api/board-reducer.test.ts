import { describe, expect, it } from "vitest";
import { applyEvent, applyEvents, highlightFor } from "./board-reducer";
import type { BoardEvent, BoardSnapshot } from "./contracts";
import { DEMO_ANSWERS, DEMO_CHECK_ID, DEMO_EVENTS, DEMO_ROUTES } from "./demo-fixture";

const upTo = (type: BoardEvent["type"], nth = 1) => {
  let n = 0;
  const i = DEMO_EVENTS.findIndex((e) => e.type === type && ++n === nth);
  return applyEvents(null, DEMO_EVENTS.slice(0, i + 1))!;
};

describe("applyEvent: full demo sequence", () => {
  const final = applyEvents(null, DEMO_EVENTS)!;

  it("check.created builds an empty board", () => {
    const s = upTo("check.created");
    expect(s.check).toMatchObject({ id: DEMO_CHECK_ID, stage: "finding_insiders", status: "running" });
    expect(s.target.name).toBe("Lumen Skincare");
    expect(s.graph.nodes.length).toBe(11);
    expect(s.graph.highlight).toEqual({ nodeIds: [], linkIds: [] });
    expect(s).toMatchObject({ insiders: [], routes: [], answers: [], offerFlags: [], brief: { ready: false, items: [], droppedCount: 0 }, lastEventId: 1 });
  });

  it("insiders and routes light the map", () => {
    const s = upTo("route.ranked", 3);
    expect(s.insiders.map((i) => i.name)).toEqual(["Judge B", "Noor Haddad", "Tessa Okafor"]);
    expect(s.routes.map((r) => [r.id, r.status])).toEqual([
      ["rt_demo_judgeb", "pending"],
      ["rt_demo_noor", "pending"],
      ["rt_demo_tessa", "pending"],
    ]);
    expect(s.graph.highlight.linkIds).toEqual(["tie_001", "tie_009", "tie_002", "tie_020", "tie_003", "tie_021"]);
  });

  it("forward then answer", () => {
    const f = upTo("route.forwarded");
    expect(f.routes[0]).toMatchObject({ status: "forwarded", forwardedAt: "2026-12-06T15:01:45.000Z", deadlineAt: null });
    const a = upTo("route.answered", 1);
    expect(a.routes[0]).toMatchObject({ status: "answered", answeredAt: "2026-12-06T15:02:10.000Z" });
    expect(a.answers).toEqual([DEMO_ANSWERS.judgeB]);
  });

  it("stall then reroute", () => {
    const st = upTo("route.stalled");
    expect(st.routes[1]).toMatchObject({ status: "stalled", stallReason: "timeout", deadlineAt: null });
    expect(st.graph.highlight.linkIds).not.toContain("tie_020");
    const rr = upTo("route.rerouted");
    expect(rr.routes.map((r) => [r.id, r.status])).toEqual([
      ["rt_demo_judgeb", "answered"],
      ["rt_demo_noor", "rerouted"],
      ["rt_demo_tessa", "pending"],
      ["rt_demo_dev", "pending"],
    ]);
    expect(rr.routes[1].replacedByRouteId).toBe("rt_demo_dev");
    expect(rr.routes[3].replacesRouteId).toBe("rt_demo_noor");
    expect(rr.graph.highlight.linkIds).toEqual(["tie_001", "tie_009", "tie_003", "tie_021", "tie_005", "tie_022"]);
  });

  it("ends at the expected snapshot", () => {
    const expected: BoardSnapshot = {
      check: { ...upTo("check.created").check, status: "complete", stage: "done", offerText: final.check.offerText },
      target: upTo("check.created").target,
      graph: {
        ...upTo("check.created").graph,
        highlight: {
          nodeIds: ["cr_you", "cr_judge_a", "cr_judge_b", "cr_06", "cr_02", "cr_08", "cr_04"],
          linkIds: ["tie_001", "tie_009", "tie_003", "tie_021", "tie_005", "tie_022"],
        },
      },
      insiders: final.insiders,
      routes: [
        {
          ...DEMO_ROUTES.judgeB,
          status: "answered",
          forwardedAt: "2026-12-06T15:01:45.000Z",
          answeredAt: "2026-12-06T15:02:10.000Z",
          intro: final.routes[0].intro,
        },
        { ...DEMO_ROUTES.noor, status: "rerouted", stallReason: "timeout", deadlineAt: null, replacedByRouteId: "rt_demo_dev" },
        { ...DEMO_ROUTES.tessa, status: "answered", answeredAt: "2026-12-06T15:02:40.000Z" },
        DEMO_ROUTES.dev,
      ],
      answers: [DEMO_ANSWERS.judgeB, DEMO_ANSWERS.late],
      brief: {
        ready: true,
        items: final.brief.items,
        droppedCount: 1,
        dropped: [{ kind: "ask_for", text: "Lumen usually pays bonuses for reels over 50K views.", reason: "no_source" }],
      },
      offerFlags: final.offerFlags,
      aiSteps: final.aiSteps,
      lastEventId: DEMO_EVENTS.length,
    };
    expect(final).toEqual(expected);
    expect(final.brief.items.map((i) => i.id)).toEqual(["bi_demo_1", "bi_demo_2", "bi_demo_3"]);
    expect(final.routes[0].intro?.subject).toMatch(/Judge B/);
    expect(final.check.offerText).toMatch(/starter-kit fee/);
    expect(final.offerFlags.map((f) => f.status)).toEqual(["contradicted", "unverified", "unverified", "contradicted", "unverified", "unverified"]);
    // Same as the real checkOffer output: only the look-alike domain and the $149 fee are contradicted.
    expect(final.offerFlags.filter((f) => f.status === "contradicted").map((f) => f.id)).toEqual(["of_demo_domain", "of_demo_fee"]);
    // No opener line (synthesizeBrief@3), and every brief citation is a known seed/live id.
    expect(final.brief.items.some((i) => (i.kind as string) === "opener")).toBe(false);
    for (const c of final.brief.items.flatMap((i) => i.citations)) {
      expect(["ans_judgeB", "ans_seed_late", "ev_lumen_invoice_1"]).toContain(c.id);
    }
    expect(final.insiders.map((i) => i.id)).toEqual(["cr_judge_b", "cr_01", "cr_02", "cr_04"]);
    expect(final.aiSteps.map((s) => s.step)).toEqual([
      "parseTarget",
      "matchEvidence",
      "designQuestions",
      "synthesizeBrief",
      "grounding",
      "checkOffer",
    ]);
  });

  it("privacy: chips stay redacted until that insider's answer, then the re-sent insider.found reveals them", () => {
    const before = upTo("route.forwarded");
    for (const ins of before.insiders) {
      for (const c of ins.evidence) {
        expect(c.redacted).toBe(true);
        expect(c.amountUsd).toBeNull();
        expect(c.daysToPay).toBeNull();
        expect(c.detail).not.toMatch(/\$|net-|dana/i);
      }
    }
    const byId = new Map(final.insiders.map((i) => [i.id, i]));
    expect(byId.get("cr_judge_b")!.evidence[0]).toMatchObject({ redacted: false, amountUsd: 1800 });
    expect(byId.get("cr_02")!.evidence[0]).toMatchObject({ redacted: false, daysToPay: 97 });
    expect(byId.get("cr_01")!.evidence.every((c) => c.redacted)).toBe(true);
    expect(byId.get("cr_04")!.evidence.every((c) => c.redacted)).toBe(true);
  });

  it("ai.step upserts by id and an old brief.ready without `dropped` folds to []", () => {
    const step = DEMO_EVENTS.find((e) => e.type === "ai.step")!;
    const again = { ...step, id: 999, payload: { step: { ...(step.payload as { step: object }).step, summary: "changed" } } } as typeof step;
    const s = applyEvents(null, [...DEMO_EVENTS, again])!;
    expect(s.aiSteps.filter((x) => x.id === "ai_parse")).toHaveLength(1);
    expect(s.aiSteps.find((x) => x.id === "ai_parse")!.summary).toBe("changed");
    const legacy = DEMO_EVENTS.map((e) =>
      e.type === "brief.ready" ? ({ ...e, payload: { itemCount: 3, droppedCount: 1 } } as typeof e) : e,
    );
    expect(applyEvents(null, legacy)!.brief.dropped).toEqual([]);
  });

  it("highlightFor matches the reducer's highlight", () => {
    expect(highlightFor(final.routes)).toEqual(final.graph.highlight);
  });
});

describe("applyEvent: robustness", () => {
  const final = applyEvents(null, DEMO_EVENTS)!;

  it("is pure (does not mutate its input)", () => {
    const before = upTo("route.ranked", 3);
    const frozen = JSON.stringify(before);
    applyEvent(before, DEMO_EVENTS[8]);
    expect(JSON.stringify(before)).toBe(frozen);
  });

  it("ignores already-applied ids (reconnect overlap) and returns the same reference", () => {
    expect(applyEvent(final, DEMO_EVENTS[5])).toBe(final);
    expect(applyEvents(final, DEMO_EVENTS)).toBe(final);
  });

  it("snapshot + remaining events == folding everything", () => {
    const mid = applyEvents(null, DEMO_EVENTS.slice(0, 10))!;
    expect(applyEvents(mid, DEMO_EVENTS)).toEqual(final);
  });

  it("ignores other checks and events before check.created", () => {
    expect(applyEvent(final, { ...DEMO_EVENTS[9], id: 999, checkId: "chk_other" })).toBe(final);
    expect(applyEvent(null, DEMO_EVENTS[3])).toBeNull();
  });

  it("an unsure answer stalls with the answer attached", () => {
    const s = upTo("route.ranked", 3);
    const unsure = { ...DEMO_ANSWERS.judgeB, id: "ans_x", again: "unsure" as const };
    const next = applyEvent(s, {
      id: 50,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:02:00.000Z",
      type: "route.stalled",
      payload: { routeId: "rt_demo_judgeb", reason: "unsure", answer: unsure },
    });
    expect(next.routes[0]).toMatchObject({ status: "stalled", stallReason: "unsure" });
    expect(next.answers).toEqual([unsure]);
  });

  it("a new offer clears the old flags", () => {
    const next = applyEvent(final, {
      id: 500,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:05:00.000Z",
      type: "offer.submitted",
      payload: { offerText: "Another offer" },
    });
    expect(next.offerFlags).toEqual([]);
    expect(next.check.offerText).toBe("Another offer");
  });
});

describe("applyEvent: person.renamed", () => {
  const final = applyEvents(null, DEMO_EVENTS)!;
  const rename = (s: BoardSnapshot, creatorId: string, name: string, id: number): BoardSnapshot =>
    applyEvent(s, { id, checkId: DEMO_CHECK_ID, ts: "2026-12-06T15:06:00.000Z", type: "person.renamed", payload: { creatorId, name } });

  it("swaps a judge's name on routes, hops, map nodes, insiders and answers", () => {
    const next = rename(rename(final, "cr_judge_a", "Sam", 900), "cr_judge_b", "Priya", 901);
    const r = next.routes.find((x) => x.id === "rt_demo_judgeb")!;
    expect(r).toMatchObject({ mutualName: "Sam", insiderName: "Priya" });
    expect(r.hops.map((h) => h.name)).toEqual(["Riley Moreau", "Sam", "Priya"]);
    expect(next.graph.nodes.find((n) => n.id === "cr_judge_a")?.name).toBe("Sam");
    expect(next.graph.nodes.find((n) => n.id === "cr_judge_b")?.name).toBe("Priya");
    expect(next.insiders.find((i) => i.id === "cr_judge_b")?.name).toBe("Priya");
    const a = next.answers.find((x) => x.id === "ans_judgeB")!;
    expect(a).toMatchObject({ insiderName: "Priya", viaName: "Sam" });
    // Nobody else changes; the intro text the LLM wrote stays as written.
    expect(next.answers.find((x) => x.id !== "ans_judgeB")).toEqual(final.answers.find((x) => x.id !== "ans_judgeB"));
    expect(next.routes.filter((x) => x.id !== "rt_demo_judgeb")).toEqual(final.routes.filter((x) => x.id !== "rt_demo_judgeb"));
    expect(r.intro).toEqual(final.routes.find((x) => x.id === "rt_demo_judgeb")!.intro);
    expect(next.lastEventId).toBe(901);
  });

  it("renames the server-built matched-record lines in the AI strip", () => {
    const step = { id: "ai_match", step: "matchEvidence" as const, source: "demo" as const, summary: "Matched 2 records", at: "2026-12-06T15:00:50.000Z",
      details: [{ text: "Judge B's invoice, 40 days ago", reason: "Names the brand." }, { text: "Noor Haddad's post, 140 days ago", reason: "Names the brand." }] };
    const next = rename({ ...final, aiSteps: [step] }, "cr_judge_b", "Priya", 900);
    expect(next.aiSteps[0].details.map((d) => d.text)).toEqual(["Priya's invoice, 40 days ago", "Noor Haddad's post, 140 days ago"]);
  });

  it("is pure, and a replayed rename is ignored by id", () => {
    const frozen = JSON.stringify(final);
    const next = rename(final, "cr_judge_a", "Sam", 900);
    expect(JSON.stringify(final)).toBe(frozen);
    expect(rename(next, "cr_judge_a", "Other", 900)).toBe(next);
  });
});
