import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import type { BoardSnapshot } from "@/lib/api/contracts";
import { DEMO_CHECK_ID, DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { BoardStream, RESNAPSHOT_AFTER, backoffDelay, type StreamSource } from "./sse";

class FakeSource implements StreamSource {
  onopen: StreamSource["onopen"] = null;
  onmessage: StreamSource["onmessage"] = null;
  onerror: StreamSource["onerror"] = null;
  closed = false;
  constructor(readonly url: string) {}
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.({});
  }
  send(i: number) {
    this.onmessage?.({ data: JSON.stringify(DEMO_EVENTS[i]) });
  }
  fail() {
    this.onerror?.({});
  }
}

function harness(snapshots: (() => Promise<BoardSnapshot>)[]) {
  const sources: FakeSource[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  let fetches = 0;
  const stream = new BoardStream(DEMO_CHECK_ID, {
    fetchSnapshot: () => {
      const f = snapshots[Math.min(fetches, snapshots.length - 1)];
      fetches += 1;
      return f();
    },
    openSource: (url) => {
      const s = new FakeSource(url);
      sources.push(s);
      return s;
    },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: () => {},
    describeError: (e) => ({ code: (e as { code?: string }).code ?? "internal", message: "plain" }),
  });
  const runTimer = () => timers.shift()!.fn();
  return { stream, sources, timers, runTimer, fetches: () => fetches };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const snapAt = (n: number) => applyEvents(null, DEMO_EVENTS.slice(0, n))!;

describe("BoardStream", () => {
  it("loads the snapshot, then streams from its lastEventId", async () => {
    const h = harness([async () => snapAt(5)]);
    h.stream.start();
    await flush();
    expect(h.stream.getState().snapshot?.lastEventId).toBe(5);
    expect(h.sources[0].url).toBe(`/api/checks/${DEMO_CHECK_ID}/stream?after=5`);
    h.sources[0].open();
    expect(h.stream.getState().conn).toBe("live");
    h.sources[0].send(5);
    expect(h.stream.getState().snapshot?.lastEventId).toBe(6);
  });

  it("ignores duplicate and malformed messages", async () => {
    const h = harness([async () => snapAt(5)]);
    h.stream.start();
    await flush();
    h.sources[0].open();
    const before = h.stream.getState();
    h.sources[0].send(2); // already in the snapshot
    h.sources[0].onmessage?.({ data: "not json" });
    h.sources[0].onmessage?.({ data: JSON.stringify({ id: 99, type: "nope" }) });
    expect(h.stream.getState()).toBe(before);
  });

  it("reconnects with backoff from the newest applied id after an error", async () => {
    const h = harness([async () => snapAt(5)]);
    h.stream.start();
    await flush();
    h.sources[0].open();
    h.sources[0].send(5);
    h.sources[0].send(6);
    h.sources[0].fail();
    expect(h.sources[0].closed).toBe(true);
    expect(h.stream.getState().conn).toBe("reconnecting");
    expect(h.timers[0].ms).toBe(backoffDelay(0));
    h.runTimer();
    expect(h.sources[1].url).toBe(`/api/checks/${DEMO_CHECK_ID}/stream?after=7`);
    h.sources[1].fail();
    expect(h.timers[0].ms).toBe(backoffDelay(1));
    h.runTimer();
    h.sources[2].open();
    expect(h.stream.getState().conn).toBe("live");
    // A successful open resets the backoff.
    h.sources[2].fail();
    expect(h.timers[0].ms).toBe(backoffDelay(0));
  });

  it("overlapping replay after a reconnect is harmless", async () => {
    const h = harness([async () => snapAt(5)]);
    h.stream.start();
    await flush();
    h.sources[0].open();
    for (let i = 5; i < 10; i++) h.sources[0].send(i);
    h.sources[0].fail();
    h.runTimer();
    for (let i = 3; i < DEMO_EVENTS.length; i++) h.sources[1].send(i);
    expect(h.stream.getState().snapshot).toEqual(applyEvents(null, DEMO_EVENTS));
  });

  it(`re-reads the snapshot after ${RESNAPSHOT_AFTER} failed attempts and stops on not_found`, async () => {
    const notFound = Object.assign(new Error("gone"), { code: "not_found" });
    const h = harness([async () => snapAt(5), async () => Promise.reject(notFound)]);
    h.stream.start();
    await flush();
    for (let i = 0; i < RESNAPSHOT_AFTER - 1; i++) {
      h.sources[i].fail();
      h.runTimer();
    }
    h.sources[RESNAPSHOT_AFTER - 1].fail();
    h.runTimer();
    await flush();
    expect(h.fetches()).toBe(2);
    expect(h.stream.getState().error).toMatchObject({ code: "not_found", fatal: true });
    expect(h.stream.getState().conn).toBe("offline");
    expect(h.timers).toHaveLength(0);
  });

  it("retries a failed first load and shows a non-fatal error meanwhile", async () => {
    const down = Object.assign(new Error("down"), { code: "network" });
    const h = harness([async () => Promise.reject(down), async () => snapAt(3)]);
    h.stream.start();
    await flush();
    expect(h.stream.getState().error).toMatchObject({ fatal: false });
    expect(h.stream.getState().conn).toBe("reconnecting");
    h.runTimer();
    await flush();
    expect(h.stream.getState().error).toBeNull();
    expect(h.stream.getState().snapshot?.lastEventId).toBe(3);
  });

  it("stop() closes the stream and ignores late callbacks", async () => {
    const h = harness([async () => snapAt(5)]);
    h.stream.start();
    await flush();
    const src = h.sources[0];
    h.stream.stop();
    expect(src.closed).toBe(true);
    expect(src.onmessage).toBeNull();
  });
});
