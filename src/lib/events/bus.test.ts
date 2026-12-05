import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/connection";
import { insertCheck } from "../db/queries";
import { resetAndSeed } from "../db/seed";
import { openTempDb } from "../db/test-utils";
import { appendEvent, buildReplaySchedule, emitEvent, getBus, readEventsForReplay, readEventsSince, subscribe } from "./bus";
import { EVENT_TYPES, isEventType, type WitnessEvent } from "./types";

let db: Db;
let cleanup: () => void;
let checkId: string;
let otherCheckId: string;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  checkId = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel deal" }).id;
  otherCheckId = insertCheck(db, { requesterId: "cr_you", brandId: "br_kettle", goal: "x" }).id;
});
afterEach(() => cleanup());

describe("event types", () => {
  it("lists the 10 shared types", () => {
    expect(EVENT_TYPES).toHaveLength(14);
    expect(isEventType("route.stalled")).toBe(true);
    expect(isEventType("route.exploded")).toBe(false);
  });
});

describe("event bus", () => {
  it("appends with increasing ids and replays in order, per check", () => {
    const a = appendEvent(db, { checkId, type: "check.created", payload: { n: 1 }, ts: "2026-12-05T17:00:00.000Z" });
    appendEvent(db, { checkId: otherCheckId, type: "check.created", payload: {}, ts: "2026-12-05T17:00:00.500Z" });
    const b = appendEvent(db, { checkId, type: "insider.found", payload: { n: 2 }, ts: "2026-12-05T17:00:01.000Z" });
    const c = appendEvent(db, { checkId, type: "route.ranked", payload: { n: 3 }, ts: "2026-12-05T17:00:03.000Z" });
    expect(a.id).toBeLessThan(b.id);
    expect(b.id).toBeLessThan(c.id);

    const all = readEventsForReplay(db, checkId);
    expect(all.map((e) => e.type)).toEqual(["check.created", "insider.found", "route.ranked"]);
    expect(all.map((e) => e.payload)).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);

    // Last-Event-ID catch-up returns only newer events of this check.
    expect(readEventsSince(db, checkId, a.id).map((e) => e.id)).toEqual([b.id, c.id]);
    expect(readEventsSince(db, checkId, c.id)).toEqual([]);
  });

  it("emitEvent persists before publishing and only reaches that check's subscribers", () => {
    const seen: WitnessEvent[] = [];
    const seenOther: WitnessEvent[] = [];
    let rowsAtPublish = -1;
    const off = subscribe(checkId, (e) => {
      rowsAtPublish = readEventsSince(db, checkId, 0).length;
      seen.push(e);
    });
    const offOther = subscribe(otherCheckId, (e) => seenOther.push(e));
    const before = getBus().listenerCount(`check:${checkId}`);

    const ev = emitEvent(db, { checkId, type: "route.forwarded", payload: { routeId: "rt_x" } });
    expect(seen).toEqual([ev]);
    expect(rowsAtPublish).toBe(1);
    expect(seenOther).toEqual([]);

    off();
    offOther();
    expect(getBus().listenerCount(`check:${checkId}`)).toBe(before - 1);
    emitEvent(db, { checkId, type: "route.answered", payload: {} });
    expect(seen).toHaveLength(1);
  });

  it("reset clears events and restarts ids", () => {
    appendEvent(db, { checkId, type: "check.created", payload: {} });
    resetAndSeed(db);
    const id = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "g" }).id;
    expect(appendEvent(db, { checkId: id, type: "check.created", payload: {} }).id).toBe(1);
  });

  it("replay schedule keeps relative timing with a speed factor", () => {
    appendEvent(db, { checkId, type: "check.created", payload: {}, ts: "2026-12-05T17:00:00.000Z" });
    appendEvent(db, { checkId, type: "insider.found", payload: {}, ts: "2026-12-05T17:00:02.000Z" });
    appendEvent(db, { checkId, type: "route.ranked", payload: {}, ts: "2026-12-05T17:00:05.000Z" });
    const events = readEventsForReplay(db, checkId);
    expect(buildReplaySchedule(events).map((s) => s.delayMs)).toEqual([0, 2000, 5000]);
    expect(buildReplaySchedule(events, 2).map((s) => s.delayMs)).toEqual([0, 1000, 2500]);
    expect(buildReplaySchedule([], 1)).toEqual([]);
    expect(() => buildReplaySchedule(events, 0)).toThrow();
  });
});
