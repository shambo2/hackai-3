import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { EVENT_TYPES, type BoardEvent } from "@/lib/api/contracts";
import { DEMO_CHECK_ID, DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { boardReducer, describeEvent, initialBoardState, type BoardState } from "./board-state";

function fold(events: readonly BoardEvent[], state: BoardState = initialBoardState): BoardState {
  return events.reduce((s, event) => boardReducer(s, { type: "event", event }), state);
}

const first = DEMO_EVENTS[0];
const snapAfterCreated = applyEvents(null, [first])!;

describe("boardReducer", () => {
  it("the fixture covers every event type except the reserved answer.added and the optional tie.added (F14)", () => {
    const seen = new Set(DEMO_EVENTS.map((e) => e.type));
    expect(EVENT_TYPES.filter((t) => !seen.has(t))).toEqual(["answer.added", "tie.added", "tie.removed", "person.renamed"]);
  });

  it("folding every demo event gives the same board as the contract reducer", () => {
    const s = fold(DEMO_EVENTS);
    expect(s.snapshot).toEqual(applyEvents(null, DEMO_EVENTS));
    expect(s.applied).toBe(DEMO_EVENTS.length);
  });

  it("a newer polled snapshot marks its new answers fresh; an older one changes nothing", () => {
    const early = applyEvents(null, DEMO_EVENTS.slice(0, 9))!;
    const late = applyEvents(null, DEMO_EVENTS)!;
    const s1 = boardReducer({ ...initialBoardState, snapshot: early }, { type: "snapshot", snapshot: late });
    expect(s1.snapshot).toBe(late);
    expect(s1.fresh).toEqual(late.answers.filter((a) => !early.answers.some((b) => b.id === a.id)).map((a) => a.id));
    expect(s1.fresh.length).toBeGreaterThan(0);
    expect(boardReducer(s1, { type: "snapshot", snapshot: early })).toBe(s1);
  });

  it("is idempotent: replaying every event twice changes nothing", () => {
    const once = fold(DEMO_EVENTS);
    const twice = fold(DEMO_EVENTS, once);
    expect(twice).toBe(once);
  });

  it("ignores events for another check and events before a board exists", () => {
    const other = { ...DEMO_EVENTS[1], checkId: "chk_other" } as BoardEvent;
    const s = boardReducer({ ...initialBoardState, snapshot: snapAfterCreated }, { type: "event", event: other });
    expect(s.snapshot).toBe(snapAfterCreated);
    expect(boardReducer(initialBoardState, { type: "event", event: DEMO_EVENTS[1] })).toBe(initialBoardState);
  });

  it("applies each event type", () => {
    const by = (t: BoardEvent["type"]) => DEMO_EVENTS.findIndex((e) => e.type === t);
    const at = (t: BoardEvent["type"]) => fold(DEMO_EVENTS.slice(0, by(t) + 1)).snapshot!;

    expect(at("check.created").check.id).toBe(DEMO_CHECK_ID);
    expect(at("insider.found").insiders).toHaveLength(1);
    expect(at("route.ranked").routes).toHaveLength(1);
    expect(at("check.status").check.stage).toBe("waiting_for_answers");
    expect(at("route.forwarded").routes.find((r) => r.id === "rt_demo_judgeb")?.status).toBe("forwarded");
    expect(at("route.answered").answers.map((a) => a.id)).toEqual(["ans_judgeB"]);
    expect(at("route.stalled").routes.find((r) => r.id === "rt_demo_noor")?.status).toBe("stalled");
    const rerouted = at("route.rerouted");
    expect(rerouted.routes.find((r) => r.id === "rt_demo_noor")?.status).toBe("rerouted");
    expect(rerouted.routes.find((r) => r.id === "rt_demo_dev")?.replacesRouteId).toBe("rt_demo_noor");
    expect(at("brief.item").brief.items).toHaveLength(1);
    expect(at("intro.drafted").routes.find((r) => r.id === "rt_demo_judgeb")?.intro).not.toBeNull();
    expect(at("brief.ready").brief.ready).toBe(true);
    expect(at("offer.submitted").check.offerText).toMatch(/starter-kit fee/);
    expect(at("offer.flag").offerFlags).toHaveLength(1);

    const added: BoardEvent = {
      id: 999,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:05:00.000Z",
      type: "answer.added",
      payload: { answer: { ...DEMO_EVENTS.flatMap((e) => (e.type === "route.answered" ? [e.payload.answer] : []))[0], id: "ans_extra", routeId: null } },
    };
    const withExtra = fold([added], fold(DEMO_EVENTS));
    expect(withExtra.snapshot!.answers.map((a) => a.id)).toContain("ans_extra");
    expect(withExtra.fresh).toContain("ans_extra");
  });

  it("marks answers that arrive over the stream as fresh, not the ones in the first snapshot", () => {
    const mid = applyEvents(null, DEMO_EVENTS.slice(0, DEMO_EVENTS.findIndex((e) => e.type === "route.answered") + 1))!; // includes the Judge B answer
    let s = boardReducer(initialBoardState, { type: "snapshot", snapshot: mid });
    s = fold(DEMO_EVENTS, s);
    expect(s.fresh).toEqual(["ans_seed_late"]);
  });

  it("a refetched snapshot never moves the board backwards", () => {
    const full = fold(DEMO_EVENTS);
    const s = boardReducer(full, { type: "snapshot", snapshot: snapAfterCreated });
    expect(s.snapshot).toBe(full.snapshot);
  });

  it("announces arrivals in plain words and raises a notice on reroute", () => {
    const s = fold(DEMO_EVENTS);
    expect(s.notice?.text).toBe("Noor Haddad's path stalled. Trying Dev Arora via Owen Takahashi.");
    const answered = fold(DEMO_EVENTS.slice(0, DEMO_EVENTS.findIndex((e) => e.type === "route.answered") + 1));
    expect(answered.announcement).toBe("Judge B answered: $1,500-$2,000, 46-75 days (net-60).");
    const forwarded = DEMO_EVENTS.find((e) => e.type === "route.forwarded")!;
    expect(describeEvent(forwarded, applyEvents(null, DEMO_EVENTS)!)).toBe("Judge A forwarded your ask to Judge B.");
  });

  it("says a live tie out loud and keeps it for the news column (F14)", () => {
    const full = fold(DEMO_EVENTS);
    const last = full.snapshot!.lastEventId;
    const tie: BoardEvent = {
      id: last + 1,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:04:00.000Z",
      type: "tie.added",
      payload: {
        link: { id: "tie_sb_cr_18_cr_you", source: "cr_18", target: "cr_you", kind: "tie", tieType: "shared_buyers", weight: 0.72 },
        change: "added",
        sharedCount: 15,
        label: "You and Ravi Menon share 15 buyers",
      },
    };
    const s = boardReducer(full, { type: "event", event: tie });
    expect(s.announcement).toBe("New connection: you and Ravi Menon share 15 buyers.");
    expect(s.ties).toEqual({ tie_sb_cr_18_cr_you: { at: tie.ts, text: "New connection: you and Ravi Menon share 15 buyers." } });
    expect(boardReducer(s, { type: "event", event: tie })).toBe(s); // duplicate id: ignored
    const updated: BoardEvent = { ...tie, id: last + 2, ts: "2026-12-06T15:05:00.000Z", payload: { ...tie.payload, change: "updated", sharedCount: 18, label: "You and Ravi Menon share 18 buyers" } };
    const s2 = boardReducer(s, { type: "event", event: updated });
    expect(s2.announcement).toBe("Connection updated: you and Ravi Menon share 18 buyers.");
    expect(Object.keys(s2.ties)).toEqual(["tie_sb_cr_18_cr_you"]);
    expect(s2.ties.tie_sb_cr_18_cr_you.at).toBe(updated.ts);
  });

  it("drops the news line when the tie is removed (F14)", () => {
    const full = fold(DEMO_EVENTS);
    const last = full.snapshot!.lastEventId;
    const tie: BoardEvent = {
      id: last + 1,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:04:00.000Z",
      type: "tie.added",
      payload: {
        link: { id: "tie_sb_cr_18_cr_you", source: "cr_18", target: "cr_you", kind: "tie", tieType: "shared_buyers", weight: 0.72 },
        change: "added",
        sharedCount: 15,
        label: "You and Ravi Menon share 15 buyers",
      },
    };
    const s = boardReducer(full, { type: "event", event: tie });
    const removed: BoardEvent = {
      id: last + 2,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:06:00.000Z",
      type: "tie.removed",
      payload: { linkId: "tie_sb_cr_18_cr_you" },
    };
    const s2 = boardReducer(s, { type: "event", event: removed });
    expect(s2.ties).toEqual({});
    expect(s2.snapshot!.graph.links.some((l) => l.id === "tie_sb_cr_18_cr_you")).toBe(false);
    // The live region no longer names the removed creator, and the removal itself says nothing.
    expect(s2.announcement).toBeNull();
    expect(s2.announcement ?? "").not.toMatch(/share \d+ buyers|connection removed/i);
    expect(boardReducer(s2, { type: "event", event: removed })).toBe(s2); // duplicate id: ignored
  });

  it("leaves a newer, unrelated announcement alone when a tie is removed (F14)", () => {
    const full = fold(DEMO_EVENTS);
    const last = full.snapshot!.lastEventId;
    const tie: BoardEvent = {
      id: last + 1,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:04:00.000Z",
      type: "tie.added",
      payload: {
        link: { id: "tie_sb_cr_18_cr_you", source: "cr_18", target: "cr_you", kind: "tie", tieType: "shared_buyers", weight: 0.72 },
        change: "added",
        sharedCount: 15,
        label: "You and Ravi Menon share 15 buyers",
      },
    };
    const s = boardReducer(full, { type: "event", event: tie });
    const status: BoardEvent = {
      id: last + 2,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:05:00.000Z",
      type: "check.status",
      payload: { status: "running", stage: "writing_brief" },
    };
    const s2 = boardReducer(s, { type: "event", event: status });
    expect(s2.announcement).toBe("Writing your brief.");
    const removed: BoardEvent = {
      id: last + 3,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:06:00.000Z",
      type: "tie.removed",
      payload: { linkId: "tie_sb_cr_18_cr_you" },
    };
    const s3 = boardReducer(s2, { type: "event", event: removed });
    expect(s3.ties).toEqual({});
    expect(s3.announcement).toBe("Writing your brief.");
  });

  it("tracks connection state and fatal errors", () => {
    let s = boardReducer(initialBoardState, { type: "conn", conn: "live" });
    expect(s.conn).toBe("live");
    expect(boardReducer(s, { type: "conn", conn: "live" })).toBe(s);
    s = boardReducer(s, { type: "error", error: { code: "not_found", message: "x", fatal: true } });
    expect(s.conn).toBe("offline");
  });
});
