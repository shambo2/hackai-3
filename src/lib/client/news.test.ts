import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import type { BoardEvent } from "@/lib/api/contracts";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { boardReducer, initialBoardState, type BoardState } from "./board-state";
import { boardNewsEntries, newsEntries } from "./news";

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

  it("puts a live tie in the news column by time, newest first (F14)", () => {
    const s = live(STALL, LATE + 1);
    const base = newsEntries(s.snapshot!, s.stalls);
    const newest = new Date(base[0].at + 60_000).toISOString();
    const oldest = new Date(base[base.length - 1].at - 60_000).toISOString();
    const news = boardNewsEntries(s.snapshot!, s.stalls, {
      tie_new: { at: newest, text: "New connection: you and Ravi Menon share 15 buyers." },
      tie_old: { at: oldest, text: "New connection: you and Maya Lin share 14 buyers." },
    });
    expect(news.map((n) => n.key)).toEqual(["tie:tie_new", ...base.map((n) => n.key), "tie:tie_old"]);
    expect(boardNewsEntries(s.snapshot!, s.stalls, {})).toEqual(base);
  });
});
