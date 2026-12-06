// Route lifecycle (F5, F7): forward, answer, stall + reroute, and the scripted late answer.
// Every transition goes through the graph state machine (transition / nextRoute), is
// persisted with a compare-and-set update, then emitted. State lives in the DB, so the
// scheduler can pick up after a restart.
import {
  MANAGER_COMMISSION_OPTIONS,
  MANAGER_CONTRACT_LENGTH_OPTIONS,
  MANAGER_EXIT_TERMS_OPTIONS,
  MANAGER_ONLY_ANSWER_KEYS,
  type AnswerAgain, type AnswerRequest, type RouteStatus, type StallReason } from "@/lib/api/contracts";
import { IllegalTransitionError, isOpen, nextRoute, transition, type RouteState } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import {
  getAnswer,
  getAnswerForRoute,
  getBrand,
  getCheck,
  getRoute,
  insertAnswer,
  insertRoute,
  listRoutesForCheck,
  markNoRerouteCandidate,
  updateRouteStatus,
} from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { AnswerRow, RouteRow } from "@/lib/db/types";
import { DEMO_IDS } from "@/lib/llm/demo-ids";
import { isJudgePath, isManagerCheck, mutualIdOf, parsePath, rankForTarget } from "./checks";
import { emit } from "./emit";
import { addMs, demoMs } from "./env";
import { ApiFailure, conflict, notFound } from "./errors";
import { answerIdForInsider } from "./synthesis-input";
import { answerView, insiderContext, insiderView, routeView } from "./views";

/** Free-text answer fields only a brand /a page asks for; a manager answer that sends one is a 400. */
export const BRAND_ONLY_FREE_TEXT_KEYS = ["redFlags", "contact"] as const satisfies readonly (keyof AnswerRequest)[];

function stateOf(route: RouteRow, deadlineAt: string | null = route.deadline_at): RouteState {
  return { id: route.id, status: route.status, deadlineAt };
}

function closedMessage(status: RouteStatus): string {
  return status === "answered" ? "This route already has an answer." : "This route is closed; it no longer needs an answer.";
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && code.startsWith("SQLITE_CONSTRAINT") && /UNIQUE|PRIMARYKEY/.test(code);
}

// ---------------------------------------------------------------- forward (F5 mutual)

/** Idempotent: an already-forwarded (or answered) route returns its status. 409 when closed. */
export function forwardRoute(db: Db, route: RouteRow, now: Date = new Date()): RouteStatus {
  if (route.status === "forwarded" || route.status === "answered") return route.status;
  if (route.status !== "pending") throw conflict("This ask is closed; it no longer needs a forward.");
  const next = transition(stateOf(route), { type: "forward" }, now);
  const judgeMs = demoMs("judgeRouteTimeout");
  const deadlineAt = isJudgePath(db, parsePath(route)) && judgeMs > 0 ? addMs(now.toISOString(), judgeMs) : route.deadline_at;
  if (!updateRouteStatus(db, route.id, next.status, ["pending"], deadlineAt)) {
    const fresh = getRoute(db, route.id);
    if (fresh && (fresh.status === "forwarded" || fresh.status === "answered")) return fresh.status;
    throw conflict("This ask is closed; it no longer needs a forward.");
  }
  emit(db, route.check_id, "route.forwarded", { routeId: route.id, deadlineAt }, now.toISOString());
  return next.status;
}

// ---------------------------------------------------------------- reroute (F7)

/**
 * Start the next-ranked route after `stalled` (status stalled in the DB). Recomputes the
 * ranking from DB state at the check's created_at, so it is restart-safe. Returns the new
 * route id, or null when no candidate is left (the route then stays stalled).
 */
export function rerouteAfterStall(db: Db, stalledId: string, now: Date = new Date()): string | null {
  const stalled = getRoute(db, stalledId);
  const check = stalled && getCheck(db, stalled.check_id);
  if (!stalled || !check || stalled.status !== "stalled") return null;
  if (isManagerCheck(db, check.id)) return null; // manager checks never reroute

  const created = new Date(check.created_at);
  const ranking = rankForTarget(db, check.requester_id, check.brand_id, created);
  const candidates = [...ranking.selected, ...ranking.queue].sort((a, b) => a.rank - b.rank);
  const routes = listRoutesForCheck(db, check.id);
  const used = routes.map((r) => r.insider_id);
  const activeFirstHops = routes
    .filter((r) => r.id !== stalled.id && (isOpen(r.status) || r.status === "answered"))
    .map((r) => parsePath(r)[1])
    .filter((x): x is string => Boolean(x));
  const pick = nextRoute(candidates, used, activeFirstHops);
  if (!pick.route) {
    // Mark once; listStalledRoutesAwaitingReroute skips it from now on (no re-rank per tick).
    markNoRerouteCandidate(db, stalled.id, now.toISOString());
    return null;
  }
  const candidate = pick.route;

  transition(stateOf(stalled), { type: "reroute" }, now); // stalled -> rerouted, throws otherwise
  const created2 = db.transaction(() => {
    if (!updateRouteStatus(db, stalled.id, "rerouted", ["stalled"])) return null;
    return insertRoute(db, { checkId: check.id, insiderId: candidate.insiderId, path: candidate.path.nodes, score: candidate.score, deadlineAt: null });
  })();
  if (!created2) return null;

  const rank = listRoutesForCheck(db, check.id).length;
  const ins = insiderView(db, candidate.insiderId, insiderContext(db, check.brand_id, created));
  const ts = now.toISOString();
  if (ins) emit(db, check.id, "insider.found", { insider: ins }, ts);
  emit(db, check.id, "route.rerouted", { routeId: stalled.id, newRoute: routeView(db, created2, rank, { replacesRouteId: stalled.id }) }, ts);
  return created2.id;
}

/**
 * Stall an open route on its timer (or now, with `force`, from /admin) and start the next one.
 * Throws ApiFailure conflict if the route is not open (or, without force, not yet due).
 */
export function stallRoute(
  db: Db,
  routeId: string,
  now: Date = new Date(),
  opts: { force?: boolean } = {},
): { routeId: string; nextRouteId: string | null; rerouteAt: string | null } {
  const route = getRoute(db, routeId);
  if (!route) throw notFound("Route");
  if (!isOpen(route.status)) throw conflict(closedMessage(route.status));
  let next: RouteState;
  try {
    next = transition(stateOf(route, opts.force ? now.toISOString() : route.deadline_at), { type: "timeout" }, now);
  } catch (err) {
    if (err instanceof IllegalTransitionError) throw conflict("This route is not due to stall yet.");
    throw err;
  }
  if (!updateRouteStatus(db, route.id, next.status, ["pending", "forwarded"])) throw conflict("This route changed; try again.");
  emit(db, route.check_id, "route.stalled", { routeId: route.id, reason: "timeout" as StallReason, answer: null }, now.toISOString());
  return { routeId: route.id, ...rerouteAfterGap(db, route.id, now) };
}

// ---------------------------------------------------------------- reroute gap (DEMO_REROUTE_GAP_MS)

const g = globalThis as unknown as { __appRerouteTimers?: Set<ReturnType<typeof setTimeout>> };
const rerouteTimers = () => (g.__appRerouteTimers ??= new Set());

/** Cancel pending gap timers (reset, tests). The scheduler sweep still finishes them from DB state. */
export function stopPendingReroutes(): void {
  for (const t of rerouteTimers()) clearTimeout(t);
  rerouteTimers().clear();
}

/**
 * After route.stalled: reroute now (gap 0) or after DEMO_REROUTE_GAP_MS so the board can show
 * "Stalled" first. The timer is the fast path; `schedulerTick` also reroutes every stalled
 * route whose route.stalled event is at least the gap old, so a restart in the gap is safe.
 * rerouteAfterStall is compare-and-set, so the two never double-reroute.
 */
export function rerouteAfterGap(db: Db, stalledId: string, now: Date): { nextRouteId: string | null; rerouteAt: string | null } {
  const stalled = getRoute(db, stalledId);
  if (stalled && isManagerCheck(db, stalled.check_id)) return { nextRouteId: null, rerouteAt: null }; // no reroute for managers
  const gap = demoMs("rerouteGap");
  if (gap <= 0) return { nextRouteId: rerouteAfterStall(db, stalledId, now), rerouteAt: null };
  const t = setTimeout(() => {
    rerouteTimers().delete(t);
    if (!db.open) return;
    try {
      // Never earlier than stall + gap, so route.rerouted always sorts after route.stalled.
      rerouteAfterStall(db, stalledId, new Date(Math.max(Date.now(), now.getTime() + gap)));
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      console.error(`[reroute] ${stalledId}: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
    }
  }, gap);
  (t as { unref?: () => void }).unref?.();
  rerouteTimers().add(t);
  return { nextRouteId: null, rerouteAt: addMs(now.toISOString(), gap) };
}

// ---------------------------------------------------------------- privacy reveal (Block 3)

/**
 * Re-send this insider's card with full evidence detail (amounts, days to pay) now that their
 * own answer is in. Until then every insider.found carries redacted chips (views.evidenceChip).
 * Scores use the check's created_at so they match the first card exactly.
 */
function revealInsider(db: Db, route: RouteRow, ts: string): void {
  const check = getCheck(db, route.check_id);
  if (!check) return;
  const ins = insiderView(db, route.insider_id, insiderContext(db, check.brand_id, new Date(check.created_at)), { reveal: true });
  if (ins) emit(db, route.check_id, "insider.found", { insider: ins }, ts);
}

// ---------------------------------------------------------------- answer (F5 insider)

/**
 * The state machine only tells "unsure" (stall, F7) from everything else (answered). Since
 * Block 3 `again` is optional; an answer without it counts as answered. The stored answer
 * keeps null: this value only drives the transition, it is never persisted or shown.
 */
function againForTransition(again: AnswerAgain | null | undefined): AnswerAgain {
  return again ?? "yes";
}

export interface SubmitAnswerOptions {
  /** Shown as `live` on the board (typed by a person in this check). */
  live: boolean;
  /** Fixed id (admin trigger); default answerIdForInsider. */
  id?: string;
  now?: Date;
}

/** Store the tapped labels verbatim, transition, emit. 409 on a second answer or a closed route. */
export function submitAnswer(db: Db, route: RouteRow, body: AnswerRequest, opts: SubmitAnswerOptions): { answerId: string; status: RouteStatus } {
  const now = opts.now ?? new Date();
  // The one required tap depends on the check's kind (REQUIRED_ANSWER_FIELDS_BY_KIND).
  const check = getCheck(db, route.check_id);
  const isManager = check ? getBrand(db, check.brand_id)?.kind === "manager" : false;
  if (isManager && !body.commissionRange) throw new ApiFailure("invalid_input", "Pick a commission", "commissionRange");
  // Only the /a options are stored, so every cut parses (parseCommissionMidpoint) and ranks.
  if (isManager && !(MANAGER_COMMISSION_OPTIONS as readonly string[]).includes(body.commissionRange!)) {
    throw new ApiFailure("invalid_input", "Pick one of the commission options", "commissionRange");
  }
  // Free text here would show verbatim in excerpts (incl. /api/managers/find): only the /a options.
  if (isManager && body.contractLength !== undefined && !(MANAGER_CONTRACT_LENGTH_OPTIONS as readonly string[]).includes(body.contractLength)) {
    throw new ApiFailure("invalid_input", "Pick one of the contract length options", "contractLength");
  }
  if (isManager && body.exitTerms !== undefined && !(MANAGER_EXIT_TERMS_OPTIONS as readonly string[]).includes(body.exitTerms)) {
    throw new ApiFailure("invalid_input", "Pick one of the options for leaving", "exitTerms");
  }
  // The manager /a page never asks for red flags or a contact (defaultManagerQuestions), and free
  // text there would show in citation excerpts (incl. /api/managers/find). Mirror of the brand rule.
  if (isManager) {
    const extra = BRAND_ONLY_FREE_TEXT_KEYS.find((k) => body[k] !== undefined);
    if (extra) throw new ApiFailure("invalid_input", "This question is not asked for a manager", extra);
  }
  if (!isManager && !body.rateRange) throw new ApiFailure("invalid_input", "Pick a rate", "rateRange");
  // A brand /a page never asks manager questions (BrandQuestionFieldSchema), so nothing legit sends them.
  if (!isManager) {
    const extra = MANAGER_ONLY_ANSWER_KEYS.find((k) => body[k] !== undefined);
    if (extra) throw new ApiFailure("invalid_input", "This question is not asked for a brand", extra);
  }
  if (!isOpen(route.status) || getAnswerForRoute(db, route.id)) throw conflict(closedMessage(route.status === "pending" ? "answered" : route.status));
  const next = transition(stateOf(route), { type: "answer", again: againForTransition(body.again) }, now);
  const id = opts.id ?? answerIdForInsider(db, route.insider_id);

  let row: AnswerRow;
  try {
    row = db.transaction(() => {
      const a = insertAnswer(db, {
        id,
        routeId: route.id,
        rateRange: body.rateRange ?? null,
        daysToPayLabel: body.daysToPay ?? null,
        contact: body.contact ?? null,
        again: body.again ?? null,
        redFlags: body.redFlags ?? null,
        note: body.note?.trim() ? body.note.trim() : null,
        createdAt: now.toISOString(),
        commissionRange: body.commissionRange ?? null,
        contractLength: body.contractLength ?? null,
        exitTerms: body.exitTerms ?? null,
        dealsCameIn: body.dealsCameIn ?? null,
      });
      if (!updateRouteStatus(db, route.id, next.status, ["pending", "forwarded"], null)) throw conflict("This route already has an answer.");
      return a;
    })();
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("This route already has an answer.");
    throw err;
  }

  const answer = answerView(db, row, route, { live: opts.live });
  const ts = now.toISOString();
  if (next.status === "answered") {
    emit(db, route.check_id, "route.answered", { routeId: route.id, answer }, ts);
    revealInsider(db, route, ts);
  } else {
    emit(db, route.check_id, "route.stalled", { routeId: route.id, reason: "unsure", answer }, ts);
    revealInsider(db, route, ts);
    rerouteAfterGap(db, route.id, now);
  }
  return { answerId: row.id, status: getRoute(db, route.id)?.status ?? next.status };
}

// ---------------------------------------------------------------- scripted answers (DEMO_TIMING)

/** This check's route to `insiderId`, if any (an insider is never asked twice in one check). */
export function routeToInsider(db: Db, checkId: string, insiderId: string): RouteRow | undefined {
  return listRoutesForCheck(db, checkId).find((r) => r.insider_id === insiderId);
}

/**
 * The "97 days late" answer arrives live: Tessa's route goes answered via transition(answer)
 * and route.answered carries the seeded background row (ans_seed_late, live false). No new
 * answers row is written, so synthesis inputs (and warmed cache keys) do not change.
 */
export function fireLateAnswer(db: Db, checkId: string, now: Date = new Date()): { routeId: string; answerId: string } {
  if (isManagerCheck(db, checkId)) throw conflict("Manager checks have no scripted late answer.");
  const route = routeToInsider(db, checkId, SEED_IDS.insiderLate);
  if (!route) throw new ApiFailure("not_found", "This check has no route to the late-answer insider.");
  if (!isOpen(route.status)) throw conflict(closedMessage(route.status));
  const seeded = getAnswer(db, DEMO_IDS.answers.seedLate);
  if (!seeded) throw new ApiFailure("not_found", "The seeded late answer is missing; reset the demo.");
  const next = transition(stateOf(route), { type: "answer", again: againForTransition(seeded.again) }, now);
  if (!updateRouteStatus(db, route.id, next.status, ["pending", "forwarded"], null)) throw conflict("This route changed; try again.");
  const ts = now.toISOString();
  const answer = answerView(db, seeded, route, { live: false, createdAt: ts });
  if (next.status === "answered") {
    emit(db, checkId, "route.answered", { routeId: route.id, answer }, ts);
    revealInsider(db, route, ts);
  } else {
    emit(db, checkId, "route.stalled", { routeId: route.id, reason: "unsure", answer }, ts);
    revealInsider(db, route, ts);
    rerouteAfterGap(db, route.id, now);
  }
  return { routeId: route.id, answerId: seeded.id };
}

/** The route whose mutual is `mutualId` in this check (the intro goes through Judge A). */
export function routeThroughMutual(db: Db, checkId: string, mutualId: string): RouteRow | undefined {
  return listRoutesForCheck(db, checkId).find((r) => mutualIdOf(r) === mutualId);
}
