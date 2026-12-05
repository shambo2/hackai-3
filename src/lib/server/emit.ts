// Typed event emit: validates the payload against EVENT_PAYLOAD_SCHEMAS (which also
// strips unknown keys, so nothing like a token can ride along), writes the row, publishes.
import { eventPayload, type BoardEvent, type EventPayloads, type EventType } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { emitEvent } from "@/lib/events/bus";

export function emit<K extends EventType>(db: Db, checkId: string, type: K, payload: EventPayloads[K], ts?: string): BoardEvent {
  const ev = emitEvent(db, { checkId, type, payload: eventPayload(type, payload), ts });
  return ev as unknown as BoardEvent;
}
