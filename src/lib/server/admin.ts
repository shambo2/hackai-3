// /admin services (F10): auth, state, reset, replay, scripted answers, stall, demo mode.
import { createHash, timingSafeEqual } from "node:crypto";
import {
  ADMIN_SECRET_HEADER,
  DEMO_TIMERS,
  type AdminReplayResponse,
  type AdminStallResponse,
  type AdminStateResponse,
  type AdminTriggerAnswerResponse,
  type BoardEvent,
} from "@/lib/api/contracts";
import { isOpen } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { newId } from "@/lib/db/ids";
import { getActiveCheckId, getCheck, getCreator, insertCheck, listRoutesForCheck, setCheckStatus } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { resetOfferLimits } from "./limits";
import { bumpSessionEpoch } from "./session";
import { briefDueAt, forgetBriefsInFlight, settleBriefs } from "./brief";
import { isJudgePath, isManagerCheck, parsePath } from "./checks";
import { emit } from "./emit";
import { addMs, demoMs } from "./env";
import { ApiFailure, conflict, notFound } from "./errors";
import { loadGolden, type GoldenCheck } from "./golden";
import { isDemoMode } from "./init";
import { fireLateAnswer, routeToInsider, stallRoute, stopPendingReroutes, submitAnswer } from "./route-flow";
import { hasEvent, storedEvents } from "./snapshot";

// ---------------------------------------------------------------- auth

function digest(s: string): Buffer {
  return createHash("sha256").update(s, "utf8").digest();
}

/** Constant-time check of the x-admin-secret header. Rejects when ADMIN_SECRET is unset. */
export function isAdminRequest(req: Request): boolean {
  const secret = process.env.ADMIN_SECRET ?? "";
  const given = req.headers.get(ADMIN_SECRET_HEADER) ?? "";
  // Hash both sides so the comparison is fixed-length and never leaks the secret's length.
  const ok = timingSafeEqual(digest(secret), digest(given));
  return secret.length > 0 && given.length > 0 && ok;
}

// ---------------------------------------------------------------- state

/** The active check (what judges' phones follow); null after reset. */
export function latestCheckId(db: Db): string | null {
  return getActiveCheckId(db);
}

/** The route that stalls on its timer: non-judge with a deadline (kept after it stalls). */
export function stallTargetRoute(db: Db, checkId: string) {
  return listRoutesForCheck(db, checkId).find((r) => r.deadline_at !== null && !isJudgePath(db, parsePath(r)));
}

export function adminState(db: Db): AdminStateResponse {
  const checkId = latestCheckId(db);
  const judges = (["A", "B"] as const).map((slot) => {
    const c = getCreator(db, slot === "A" ? SEED_IDS.judgeA : SEED_IDS.judgeB);
    return { slot, name: c?.name ?? `Judge ${slot}`, joined: Boolean(c?.token) };
  });
  const check = checkId ? getCheck(db, checkId) : undefined;
  const timers = DEMO_TIMERS.map((timer) => {
    if (!check) return { timer, dueAt: null, done: false };
    switch (timer) {
      case "stall": {
        const r = stallTargetRoute(db, check.id);
        return { timer, dueAt: r?.deadline_at ?? null, done: Boolean(r && !isOpen(r.status)) };
      }
      case "late_answer": {
        const r = routeToInsider(db, check.id, SEED_IDS.insiderLate);
        const ms = demoMs("lateAnswerAfter");
        return { timer, dueAt: r && ms > 0 ? addMs(check.created_at, ms) : null, done: Boolean(r && !isOpen(r.status)) };
      }
      case "judge_b_answer": {
        const r = routeToInsider(db, check.id, SEED_IDS.judgeB);
        return { timer, dueAt: null, done: Boolean(r && !isOpen(r.status)) };
      }
      case "brief":
        return { timer, dueAt: briefDueAt(db, check.id), done: hasEvent(db, check.id, "brief.ready") };
    }
  });
  return { demoMode: isDemoMode(), latestCheckId: checkId, judges, timers };
}

// ---------------------------------------------------------------- replay

const g = globalThis as unknown as { __appReplays?: Set<ReturnType<typeof setTimeout>> };
const replays = () => (g.__appReplays ??= new Set());

export function stopReplays(): void {
  for (const t of replays()) clearTimeout(t);
  replays().clear();
}

/**
 * Copy a stored run under a NEW check id and re-emit its events with the original relative
 * timing (divided by `speed`). No routes are copied (so no tokens, no timers, no LLM calls).
 */
export function startReplay(db: Db, sourceId: string, speed: number, now: Date = new Date()): AdminReplayResponse {
  const src = getCheck(db, sourceId);
  const events = src ? storedEvents(db, sourceId) : [];
  if (!src || events.length === 0) throw notFound("Check");
  return replayRun(db, { requesterId: src.requester_id, brandId: src.brand_id, goal: src.goal, offerText: src.offer_text }, events, speed, now);
}

/** Replay the golden file (saved by /api/admin/golden/save; survives reset) into a fresh check. */
export function startGoldenReplay(db: Db, speed: number, now: Date = new Date()): AdminReplayResponse {
  const golden = loadGolden(db);
  return replayRun(db, golden.check, golden.events, speed, now);
}

function replayRun(db: Db, check: GoldenCheck, events: readonly BoardEvent[], speed: number, now: Date): AdminReplayResponse {
  if (events.length === 0) throw notFound("Check");
  const id = newId("chk");
  const createdAt = now.toISOString();
  insertCheck(db, { id, requesterId: check.requesterId, brandId: check.brandId, goal: check.goal, offerText: check.offerText, createdAt });
  const t0 = Date.parse(events[0].ts);
  const steps = events.map((e) => ({ e, delay: Math.max(0, Math.round((Date.parse(e.ts) - t0) / speed)) }));

  const send = (e: BoardEvent) => {
    if (!db.open || !getCheck(db, id)) return;
    if (e.type === "check.created") {
      const p = e.payload;
      emit(db, id, "check.created", { ...p, check: { ...p.check, id, createdAt: new Date().toISOString() } });
    } else {
      emit(db, id, e.type, e.payload as never);
    }
    if (e.type === "check.status" && e.payload.status !== "running") setCheckStatus(db, id, e.payload.status);
  };
  for (const { e, delay } of steps) {
    const t = setTimeout(() => {
      replays().delete(t);
      try {
        send(e);
      } catch (err) {
        const code = (err as { code?: unknown } | null)?.code;
        console.error(`[replay] ${id}: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
      }
    }, delay);
    replays().add(t);
  }
  const durationMs = steps.length ? steps[steps.length - 1].delay : 0;
  return { checkId: id, eventCount: steps.length, durationMs };
}

// ---------------------------------------------------------------- reset

/**
 * Drop, migrate, seed in-process (LLM cache kept). Stops replays and forgets in-flight briefs.
 * Never touches the golden run file (src/lib/server/golden.ts), so it can be replayed after.
 */
export async function resetDemo(db: Db): Promise<void> {
  stopReplays();
  stopPendingReroutes();
  await settleBriefs();
  forgetBriefsInFlight();
  resetOfferLimits();
  resetAndSeed(db); // also clears judge slots (tokens), the active check and app_state
  bumpSessionEpoch(db); // old presenter sessions end (persisted); the reset route re-issues one
}

// ---------------------------------------------------------------- scripted answers + stall

export async function triggerAnswer(db: Db, checkId: string, who: "judge_b" | "late", now: Date = new Date()): Promise<AdminTriggerAnswerResponse> {
  if (!getCheck(db, checkId)) throw notFound("Check");
  if (who === "late") return fireLateAnswer(db, checkId, now);
  const route = routeToInsider(db, checkId, SEED_IDS.judgeB);
  if (!route) throw new ApiFailure("not_found", "This check has no route to Judge B.");
  if (!isOpen(route.status)) throw conflict("Judge B's route is already closed.");
  // Lazy import: warm.ts builds the rehearsed inputs at module load.
  const { REHEARSED_JUDGE_B_ANSWER } = await import("@/lib/llm/warm");
  const a = REHEARSED_JUDGE_B_ANSWER;
  const res = submitAnswer(
    db,
    route,
    {
      rateRange: a.rateRange ?? "Not sure",
      daysToPay: a.daysToPayLabel ?? undefined,
      contact: a.contact ?? undefined,
      again: a.again ?? undefined,
      redFlags: a.redFlags ?? undefined,
      note: a.note ?? undefined,
    },
    { live: false, now },
  );
  return { routeId: route.id, answerId: res.answerId };
}

/** Stall a route now (default: the stall target, else the best open non-judge route) and reroute. */
export function stallNow(db: Db, checkId: string, routeId?: string, now: Date = new Date()): AdminStallResponse {
  if (!getCheck(db, checkId)) throw notFound("Check");
  // A manager check has one route and no other path: a stall would leave it with no brief.
  if (isManagerCheck(db, checkId)) throw conflict("Manager checks do not stall; wait for the client's answer.");
  let id = routeId;
  if (id) {
    if (!listRoutesForCheck(db, checkId).some((r) => r.id === id)) throw notFound("Route");
  } else {
    const target = stallTargetRoute(db, checkId);
    const fallback = listRoutesForCheck(db, checkId).find((r) => isOpen(r.status) && !isJudgePath(db, parsePath(r)) && r.insider_id !== SEED_IDS.insiderLate);
    id = (target && isOpen(target.status) ? target : fallback)?.id;
    if (!id) throw conflict("No open route to stall.");
  }
  return stallRoute(db, id, now, { force: true });
}
