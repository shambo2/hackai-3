import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import type { BoardEvent } from "@/lib/api/contracts";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { boardReducer, initialBoardState, type BoardState } from "./board-state";
import { newsEntries } from "./news";

const idx = (t: BoardEvent["type"], from = 0) => DEMO_EVENTS.findIndex((e, i) => i >= from && e.type === t);
const STALL = idx("route.stalled");
const REROUTE = idx("route.rerouted");
const LATE = idx("route.answered", REROUTE);

/** Snapshot up to (not including) `upto`, then the rest live. */
function live(upto: number, through: number): BoardState {
  let s = boardReducer(initialBoardState, { type: "snapshot", snapshot: applyEvents(null, DEMO_EVENTS.slice(0, upto))! });
  for (const event of DEMO_EVENTS.slice(upto, through)) s = boardReducer(s, { type: "event", event });
  return s;
}

describe("newsEntries", () => {
  it("lists answers and the stall newest first", () => {
    const s = live(STALL, LATE + 1);
    const news = newsEntries(s.snapshot!, s.stalls);
    expect(news.map((n) => n.key)).toEqual(["ans_seed_late", "stall:rt_demo_noor", "ans_judgeB"]);
    const stall = news[1];
    expect(stall.kind === "stall" && stall.next?.insiderName).toBeTruthy();
  });

  it("is empty before any news", () => {
    const s = live(1, 9);
    expect(newsEntries(s.snapshot!, s.stalls)).toEqual([]);
  });
});
