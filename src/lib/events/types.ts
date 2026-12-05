// Shared event-type constant (PRD F6/F10). Server and client import from here.
// Payload schemas per type: src/lib/api/contracts.ts (EVENT_PAYLOAD_SCHEMAS).
export const EVENT_TYPES = [
  "check.created",
  "check.status",
  "insider.found",
  "route.ranked",
  "route.forwarded",
  "route.answered",
  "route.stalled",
  "route.rerouted",
  "answer.added",
  "intro.drafted",
  "brief.item",
  "brief.ready",
  "offer.submitted",
  "offer.flag",
  "ai.step",
  "tie.added",
  "tie.removed",
  "person.renamed",
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

export function isEventType(x: string): x is EventType {
  return (EVENT_TYPES as readonly string[]).includes(x);
}

/** An event as stored and as published on the bus / SSE. */
export interface WitnessEvent<P = unknown> {
  /** Monotonic integer from the events table; the SSE `id:`. */
  id: number;
  checkId: string | null;
  ts: string;
  type: EventType;
  payload: P;
}
