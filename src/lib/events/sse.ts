// Server-Sent Events for one check (F6). Contract (src/lib/api/contracts.ts):
// - each message: `id: <event.id>` + `data: <JSON BoardEvent>`, no `event:` field;
// - heartbeat comment `: ping` every heartbeatMs;
// - catch-up: rows with id > after (Last-Event-ID or ?after), then live events for this check only;
// - the subscription and heartbeat are cleaned up on abort/cancel.
// Headers are set for proxies/tunnels: no caching, no transform (so no compression layer
// buffers the stream), no proxy buffering.
import type { Db } from "../db/connection";
import { readEventsSince, subscribe } from "./bus";
import type { WitnessEvent } from "./types";

export const SSE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-store, no-transform",
  "X-Accel-Buffering": "no",
};

/** Parse a Last-Event-ID / ?after cursor. Null when absent or not a non-negative integer. */
export function parseCursor(v: string | null | undefined): number | null {
  if (v == null || v.trim() === "") return null;
  return /^\d{1,15}$/.test(v.trim()) ? Number(v.trim()) : null;
}

export function formatSseEvent(e: WitnessEvent): string {
  return `id: ${e.id}\ndata: ${JSON.stringify(e)}\n\n`;
}

// ---------------------------------------------------------------- connection cap

interface SseCounts {
  total: number;
  perCheck: Map<string, number>;
}
const g = globalThis as unknown as { __appSse?: SseCounts };
const counts = (): SseCounts => (g.__appSse ??= { total: 0, perCheck: new Map() });

export interface SseLimits {
  total: number;
  perCheck: number;
}

/**
 * Reserve one SSE connection slot. Returns an idempotent release function, or null when the
 * process already has `limits.total` open streams or this check has `limits.perCheck`.
 */
export function acquireSseSlot(checkId: string, limits: SseLimits): (() => void) | null {
  const c = counts();
  const mine = c.perCheck.get(checkId) ?? 0;
  if (c.total >= limits.total || mine >= limits.perCheck) return null;
  c.total += 1;
  c.perCheck.set(checkId, mine + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    c.total = Math.max(0, c.total - 1);
    const n = (c.perCheck.get(checkId) ?? 1) - 1;
    if (n <= 0) c.perCheck.delete(checkId);
    else c.perCheck.set(checkId, n);
  };
}

export function openSseCount(checkId?: string): number {
  const c = counts();
  return checkId ? (c.perCheck.get(checkId) ?? 0) : c.total;
}

export interface SseOptions {
  checkId: string;
  after: number;
  heartbeatMs: number;
  signal?: AbortSignal;
  /**
   * The object that owns `signal`, held strongly until the stream closes. A fetch `Request`
   * links its `signal` to the caller's through a WeakRef: once the Request is garbage
   * collected, aborting the caller's controller no longer reaches `req.signal`, so the
   * stream would never close (flaky CI hang in demo-run.test.ts, Block 3). Pass the Request.
   */
  signalOwner?: object;
  /** Called once when the stream closes (releases the connection slot). */
  onClose?: () => void;
}

/** A ReadableStream that replays then streams one check's events. */
export function checkEventStream(db: Db, opts: SseOptions): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let cleanup = () => {};
  // Strong reference to the signal's owner (see SseOptions.signalOwner); dropped on close.
  let owner: object | null = opts.signalOwner ?? null;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastSent = opts.after;
      let replaying = true;
      const buffered: WitnessEvent[] = [];

      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          cleanup();
        }
      };
      const send = (e: WitnessEvent) => {
        if (e.checkId !== opts.checkId || e.id <= lastSent) return;
        lastSent = e.id;
        write(formatSseEvent(e));
      };

      // Subscribe before reading the table so nothing emitted in between is lost.
      const unsubscribe = subscribe(opts.checkId, (e) => (replaying ? buffered.push(e) : send(e)));
      const heartbeat = opts.heartbeatMs > 0 ? setInterval(() => write(": ping\n\n"), opts.heartbeatMs) : null;

      cleanup = () => {
        if (closed) return;
        closed = true;
        if (owner) owner = null;
        unsubscribe();
        opts.onClose?.();
        if (heartbeat) clearInterval(heartbeat);
        opts.signal?.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // already closed or errored
        }
      };
      if (opts.signal?.aborted) {
        cleanup();
        return;
      }
      opts.signal?.addEventListener("abort", cleanup);

      // Reconnect hint + an initial comment so proxies flush headers immediately.
      write(`retry: 3000\n: connected ${" ".repeat(2048)}\n\n`);
      try {
        for (const e of readEventsSince(db, opts.checkId, opts.after)) send(e);
      } catch {
        cleanup();
        return;
      }
      replaying = false;
      for (const e of buffered.splice(0)) send(e);
    },
    cancel() {
      cleanup();
    },
  });
}

/** Tests only: forget all connection counts. */
export function resetSseCountsForTests(): void {
  g.__appSse = undefined;
}
