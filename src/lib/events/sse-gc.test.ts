// Regression test for the SSE GC hang (Block 3, demo-run.test.ts): a fetch Request forwards
// the caller's abort to req.signal only while the Request itself is alive (undici links them
// through a WeakRef). checkEventStream must hold `signalOwner` (the Request) until close.
import v8 from "node:v8";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db/connection";
import { insertCheck } from "../db/queries";
import { resetAndSeed } from "../db/seed";
import { openTempDb } from "../db/test-utils";
import { acquireSseSlot, checkEventStream, openSseCount, resetSseCountsForTests } from "./sse";

function getGc(): (() => void) | null {
  const existing = (globalThis as { gc?: () => void }).gc;
  if (typeof existing === "function") return existing;
  try {
    v8.setFlagsFromString("--expose-gc");
    const fn = vm.runInNewContext("gc") as unknown;
    return typeof fn === "function" ? (fn as () => void) : null;
  } catch {
    return null;
  }
}
const gc = getGc();

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
async function collect(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    gc!();
    await tick();
  }
}

let db: Db;
let cleanup: () => void;
let checkId: string;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  checkId = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel deal" }).id;
  resetSseCountsForTests();
});
afterEach(() => {
  resetSseCountsForTests();
  cleanup();
});

interface Opened {
  controller: AbortController;
  stream: ReadableStream<Uint8Array>;
  closed: { value: boolean };
}

// Built in its own frame so no test-local binding keeps the Request alive. The caller keeps
// only the client-side controller and the stream (as the HTTP response would).
function openStream(withOwner: boolean): Opened {
  const controller = new AbortController();
  const req = new Request(`http://localhost/api/checks/${checkId}/stream`, { signal: controller.signal });
  const release = acquireSseSlot(checkId, { total: 10, perCheck: 10 });
  if (!release) throw new Error("slot not acquired");
  const closed = { value: false };
  const stream = checkEventStream(db, {
    checkId,
    after: 0,
    heartbeatMs: 0,
    signal: req.signal,
    ...(withOwner ? { signalOwner: req } : {}),
    onClose: () => {
      closed.value = true;
      release();
    },
  });
  return { controller, stream, closed };
}

describe.skipIf(!gc)("SSE stream survives Request GC (signalOwner)", () => {
  if (!gc) console.warn("sse-gc.test.ts: gc() unavailable (v8.setFlagsFromString + vm failed); skipping");

  it("closes and releases the slot on client abort after the Request was collected", async () => {
    const o = openStream(true);
    expect(openSseCount(checkId)).toBe(1);
    await collect();
    o.controller.abort();
    await tick();
    expect(o.closed.value).toBe(true);
    expect(openSseCount(checkId)).toBe(0);
    expect(o.stream).toBeDefined();
  });

  // Informational control: without signalOwner the Request is collectable, the abort no longer
  // reaches req.signal, and the stream leaks. GC timing is not guaranteed, so this only logs.
  it("control (informational): without signalOwner the abort is lost after GC", async () => {
    const o = openStream(false);
    await collect();
    o.controller.abort();
    await tick();
    console.info(
      `sse-gc control: without signalOwner closed=${o.closed.value} open=${openSseCount(checkId)} ` +
        `(expected closed=false, open=1 when GC collected the Request)`,
    );
    // Close it so nothing leaks into later tests.
    await o.stream.cancel();
    expect(openSseCount(checkId)).toBe(0);
  });
});
