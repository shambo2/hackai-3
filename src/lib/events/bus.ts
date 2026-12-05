import { EventEmitter } from "node:events";
import type { Db } from "../db/connection";
import type { EventRow } from "../db/types";
import { isEventType, type EventType, type WitnessEvent } from "./types";

// In-process event bus. Every emit is written to `events` FIRST, then published,
// so SSE clients can always catch up from the table (Last-Event-ID, replay).

const ALL_CHANNEL = "*";

// Survive Next dev HMR: one emitter per process.
const globalForBus = globalThis as unknown as { __witnessBus?: EventEmitter };

export function getBus(): EventEmitter {
  if (!globalForBus.__witnessBus) {
    const e = new EventEmitter();
    e.setMaxListeners(0); // one listener per open SSE connection
    globalForBus.__witnessBus = e;
  }
  return globalForBus.__witnessBus;
}

function channel(checkId: string | null): string {
  return checkId === null ? "check:none" : `check:${checkId}`;
}

export function rowToEvent(row: EventRow): WitnessEvent {
  if (!isEventType(row.type)) throw new Error(`Unknown event type in DB: ${row.type}`);
  return {
    id: row.id,
    checkId: row.check_id,
    ts: row.ts,
    type: row.type,
    payload: JSON.parse(row.payload_json) as unknown,
  };
}

export interface AppendEventInput<P> {
  checkId: string | null;
  type: EventType;
  payload: P;
  /** Defaults to now. */
  ts?: string;
}

/** Persists an event and returns it with its assigned id. Does not publish. */
export function appendEvent<P>(db: Db, e: AppendEventInput<P>): WitnessEvent<P> {
  const ts = e.ts ?? new Date().toISOString();
  const info = db
    .prepare("INSERT INTO events (check_id, ts, type, payload_json) VALUES (?, ?, ?, ?)")
    .run(e.checkId, ts, e.type, JSON.stringify(e.payload ?? {}));
  return { id: Number(info.lastInsertRowid), checkId: e.checkId, ts, type: e.type, payload: e.payload };
}

/** Write to the events table, then publish on the bus. */
export function emitEvent<P>(db: Db, e: AppendEventInput<P>): WitnessEvent<P> {
  const ev = appendEvent(db, e);
  const bus = getBus();
  bus.emit(channel(ev.checkId), ev);
  bus.emit(ALL_CHANNEL, ev);
  return ev;
}

/**
 * Subscribe to live events for one check (or all checks with checkId = "*").
 * Returns an unsubscribe function; call it when the SSE request aborts.
 */
export function subscribe(checkId: string, listener: (e: WitnessEvent) => void): () => void {
  const bus = getBus();
  const ch = checkId === ALL_CHANNEL ? ALL_CHANNEL : channel(checkId);
  bus.on(ch, listener);
  return () => {
    bus.off(ch, listener);
  };
}

/** Events for a check with id > afterId, oldest first (Last-Event-ID catch-up). */
export function readEventsSince(db: Db, checkId: string, afterId = 0): WitnessEvent[] {
  const rows = db
    .prepare("SELECT * FROM events WHERE check_id = ? AND id > ? ORDER BY id")
    .all(checkId, afterId) as EventRow[];
  return rows.map(rowToEvent);
}

/** Full stored run of a check, oldest first. */
export function readEventsForReplay(db: Db, checkId: string): WitnessEvent[] {
  return readEventsSince(db, checkId, 0);
}

export interface ReplayStep {
  event: WitnessEvent;
  /** Milliseconds after replay start at which to send this event. */
  delayMs: number;
}

/**
 * Turns a stored run into a schedule that keeps the original relative timing.
 * speed 2 = twice as fast. Pure; the caller does the actual waiting/sending.
 */
export function buildReplaySchedule(events: readonly WitnessEvent[], speed = 1): ReplayStep[] {
  if (!(speed > 0)) throw new Error("speed must be > 0");
  if (events.length === 0) return [];
  const t0 = Date.parse(events[0].ts);
  return events.map((event) => ({
    event,
    delayMs: Math.max(0, Math.round((Date.parse(event.ts) - t0) / speed)),
  }));
}
