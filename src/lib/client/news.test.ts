import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import type { BoardEvent } from "@/lib/api/contracts";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { boardReducer, initialBoardState, type BoardState } from "./board-state";
import { STALL_HOLD_MS, holdReroutes, newsEntries } from "./news";

const idx = (t: BoardEvent["type"], from = 0) => DEMO_EVENTS.findIndex((e, i) => i >= from && e.type === t);
const STALL = idx("route.stalled");
const REROUTE = idx("route.rerouted");
const LATE = idx("route.answered", REROUTE);

/** Snapshot up to (not including) `upto`, then the rest live, each received at `at`. */
function live(upto: number, through: number, at: number): BoardState {
  let s = boardReducer(initialBoardState, { type: "snapshot", snapshot: applyEvents(null, DEMO_EVENTS.slice(0, upto))! });
  for (const event of DEMO_EVENTS.slice(upto, through)) s = boardReducer(s, { type: "event", event, receivedAt: at });
  return s;
}

describe("holdReroutes", () => {
  it("shows a live reroute as Stalled for the hold, with the new path hidden, then draws it", () => {
    const s = live(STALL, REROUTE + 1, 1000);
    const during = holdReroutes(s.snapshot!, s.stalls, 1000 + STALL_HOLD_MS - 1);
    const noor = during.snapshot.routes.find((r) => r.id === "rt_demo_noor")!;
    expect(noor.status).toBe("stalled");
    expect(during.snapshot.routes.some((r) => r.id === "rt_demo_dev")).toBe(false);
    expect(during.snapshot.graph.highlight.nodeIds).not.toContain("cr_04");
    expect(during.snapshot.insiders.some((i) => i.id === "cr_04")).toBe(false);
    expect(during.holdUntil).toBe(1000 + STALL_HOLD_MS);

    const after = holdReroutes(s.snapshot!, s.stalls, 1000 + STALL_HOLD_MS);
    expect(after.snapshot).toBe(s.snapshot);
    expect(after.holdUntil).toBeNull();
  });

  it("never holds a reroute that was already in the first snapshot", () => {
    const s = boardReducer(initialBoardState, { type: "snapshot", snapshot: applyEvents(null, DEMO_EVENTS)! });
    expect(holdReroutes(s.snapshot!, s.stalls, 0).holdUntil).toBeNull();
  });
});

describe("newsEntries", () => {
  it("lists answers and the stall newest first", () => {
    const s = live(STALL, LATE + 1, 1000);
    const news = newsEntries(s.snapshot!, s.stalls);
    expect(news.map((n) => n.key)).toEqual(["ans_seed_late", "stall:rt_demo_noor", "ans_judgeB"]);
    const stall = news[1];
    expect(stall.kind === "stall" && stall.next?.insiderName).toBeTruthy();
  });

  it("is empty before any news", () => {
    const s = live(1, 9, 0);
    expect(newsEntries(s.snapshot!, s.stalls)).toEqual([]);
  });
});
