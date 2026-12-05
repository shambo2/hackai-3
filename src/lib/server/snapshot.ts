// GET /api/checks/[id]: fold the check's stored events with the same reducer the board
// uses (src/lib/api/board-reducer.ts), so a snapshot and live events can never disagree.
import { applyEvents } from "@/lib/api/board-reducer";
import type { BoardEvent, BoardSnapshot } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { readEventsForReplay, readEventsSince } from "@/lib/events/bus";

export function storedEvents(db: Db, checkId: string, afterId = 0): BoardEvent[] {
  return (afterId > 0 ? readEventsSince(db, checkId, afterId) : readEventsForReplay(db, checkId)) as unknown as BoardEvent[];
}

/** Null when the check has no events (unknown id, or the seeded background check). */
export function buildSnapshot(db: Db, checkId: string): BoardSnapshot | null {
  return applyEvents(null, storedEvents(db, checkId));
}

export function hasEvent(db: Db, checkId: string, type: BoardEvent["type"]): boolean {
  return Boolean(db.prepare("SELECT 1 FROM events WHERE check_id = ? AND type = ? LIMIT 1").get(checkId, type));
}
