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

export interface SseOptions {
  checkId: string;
  after: number;
  heartbeatMs: number;
  signal?: AbortSignal;
}

/** A ReadableStream that replays then streams one check's events. */
export function checkEventStream(db: Db, opts: SseOptions): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let cleanup = () => {};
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
        unsubscribe();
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
