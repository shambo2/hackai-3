/**
 * F7 — Reroute state machine (pure).
 *
 *   pending   --forward-->             forwarded
 *   pending   --answer(yes|no)-->      answered   (direct insider: no mutual to forward)
 *   forwarded --answer(yes|no)-->      answered
 *   pending   --answer(unsure)-->      stalled    (reason 'unsure')
 *   forwarded --answer(unsure)-->      stalled    (reason 'unsure')
 *   pending   --timeout [now ≥ deadline]--> stalled (reason 'timeout')
 *   forwarded --timeout [now ≥ deadline]--> stalled (reason 'timeout')
 *   stalled   --reroute-->             rerouted   (terminal)
 *
 * `answered` and `rerouted` are terminal. Anything else throws
 * IllegalTransitionError. The caller (backend) persists the result, emits the
 * event, and starts `nextRoute(...)` when a route stalls.
 */
import type { AnswerAgain, RouteStatus } from "./types";

/** Demo deadline per route (Build Plan: 45 s). */
export const DEFAULT_ROUTE_TIMEOUT_MS = 45_000;

export type StallReason = "timeout" | "unsure";

export interface RouteState {
  id: string;
  status: RouteStatus;
  /** ISO timestamp; null = no deadline. */
  deadlineAt: string | null;
  stalledReason?: StallReason | null;
  /** ISO timestamp of the last transition. */
  updatedAt?: string;
}

export type RouteEvent =
  | { type: "forward" }
  | { type: "answer"; again: AnswerAgain }
  | { type: "timeout" }
  | { type: "reroute" };

export class IllegalTransitionError extends Error {
  readonly from: RouteStatus;
  readonly event: RouteEvent["type"];
  constructor(from: RouteStatus, event: RouteEvent["type"], detail?: string) {
    super(`Illegal route transition: ${from} --${event}-->${detail ? ` (${detail})` : ""}`);
    this.name = "IllegalTransitionError";
    this.from = from;
    this.event = event;
  }
}

/** ISO deadline = start + timeoutMs. */
export function deadlineFor(start: Date, timeoutMs: number = DEFAULT_ROUTE_TIMEOUT_MS): string {
  return new Date(start.getTime() + timeoutMs).toISOString();
}

/** Milliseconds left before the deadline (negative once past; +Infinity if none or unparsable). */
export function msUntilDeadline(route: Pick<RouteState, "deadlineAt">, now: Date): number {
  if (!route.deadlineAt) return Number.POSITIVE_INFINITY;
  const t = Date.parse(route.deadlineAt);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t - now.getTime();
}

/** True when now ≥ deadline. */
export function isPastDeadline(route: Pick<RouteState, "deadlineAt">, now: Date): boolean {
  return msUntilDeadline(route, now) <= 0;
}

/** Statuses that still wait on a human (and can time out). */
export function isOpen(status: RouteStatus): boolean {
  return status === "pending" || status === "forwarded";
}

/** Apply one event. Returns a new object; never mutates `route`. Throws IllegalTransitionError. */
export function transition<T extends RouteState>(route: T, event: RouteEvent, now: Date): T {
  const at = now.toISOString();
  const s = route.status;
  switch (event.type) {
    case "forward":
      if (s === "pending") return { ...route, status: "forwarded", updatedAt: at };
      break;
    case "answer":
      if (isOpen(s)) {
        return event.again === "unsure"
          ? { ...route, status: "stalled", stalledReason: "unsure", updatedAt: at }
          : { ...route, status: "answered", updatedAt: at };
      }
      break;
    case "timeout":
      if (isOpen(s)) {
        if (!isPastDeadline(route, now)) throw new IllegalTransitionError(s, event.type, "deadline not reached");
        return { ...route, status: "stalled", stalledReason: "timeout", updatedAt: at };
      }
      break;
    case "reroute":
      if (s === "stalled") return { ...route, status: "rerouted", updatedAt: at };
      break;
  }
  throw new IllegalTransitionError(s, event.type);
}

/**
 * Timer helper: if the route is open and past its deadline, return it stalled
 * (reason 'timeout'); otherwise return it unchanged (same reference).
 */
export function checkDeadline<T extends RouteState>(route: T, now: Date): T {
  return isOpen(route.status) && isPastDeadline(route, now) ? transition(route, { type: "timeout" }, now) : route;
}

export interface NextRouteResult<C> {
  route: C | null;
  /** True when no untried candidate is left. */
  exhausted: boolean;
  /** True when every untried candidate shares a first hop with an active route, so that rule was relaxed. */
  relaxed: boolean;
}

/**
 * Pick the next-ranked candidate to start after a stall.
 * - skips candidates whose insider is in `usedInsiderIds` (already tried / active);
 * - prefers one whose firstHop is not in `activeFirstHops`;
 * - if none, relaxes and returns the best untried one (relaxed = true);
 * - if nothing is left, returns { route: null, exhausted: true }.
 * `candidates` must already be in rank order (e.g. RankResult.queue).
 */
export function nextRoute<C extends { insiderId: string; firstHop: string }>(
  candidates: readonly C[],
  usedInsiderIds: Iterable<string>,
  activeFirstHops: Iterable<string> = [],
): NextRouteResult<C> {
  const used = new Set(usedInsiderIds);
  const active = new Set(activeFirstHops);
  const untried = candidates.filter((c) => !used.has(c.insiderId));
  if (untried.length === 0) return { route: null, exhausted: true, relaxed: false };
  const fresh = untried.find((c) => !active.has(c.firstHop));
  if (fresh) return { route: fresh, exhausted: false, relaxed: false };
  return { route: untried[0], exhausted: false, relaxed: true };
}
