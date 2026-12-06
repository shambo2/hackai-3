// The single demo scheduler (F7, DEMO_TIMING). One interval (SCHEDULER_TICK_MS, 0 = off)
// runs `schedulerTick`, which reads everything it needs from the DB, so a restart picks up
// exactly where the last process left off:
//   1. routes past deadline_at (pending/forwarded) -> stall (+ reroute after DEMO_REROUTE_GAP_MS);
//      stalled routes whose route.stalled is at least the gap old -> reroute (restart-safe);
//   2. running checks past t0 + DEMO_LATE_ANSWER_AFTER_MS with an open late-answer route -> late answer;
//   3. running checks whose brief is due (briefDueAt) -> buildBrief (async, tracked).
// Manager checks never stall, reroute or get the scripted late answer (their one route waits
// for the client); step 3 still builds their brief once that route closes.
import type { Db } from "@/lib/db/open";
import { listChecksByStatus, listDueRoutes, listStalledRoutesAwaitingReroute } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { isOpen } from "@/lib/graph";
import { isManagerCheck } from "./checks";
import { briefDueAt, buildBrief, isBriefInFlight } from "./brief";
import { addMs, demoMs } from "./env";
import { fireLateAnswer, rerouteAfterStall, routeToInsider, stallRoute } from "./route-flow";
import { hasEvent } from "./snapshot";

function logTickError(what: string, err: unknown): void {
  const code = (err as { code?: unknown } | null)?.code;
  console.error(`[scheduler] ${what}: ${err instanceof Error ? err.name : "error"}${typeof code === "string" ? ` (${code})` : ""}`);
}

/** One pass. Synchronous DB work; brief builds are started, not awaited. */
export function schedulerTick(db: Db, now: Date = new Date()): void {
  if (!db.open) return;
  const nowIso = now.toISOString();

  for (const r of listDueRoutes(db, nowIso)) {
    if (isManagerCheck(db, r.check_id)) continue; // e.g. a deadline written before manager checks had none
    try {
      stallRoute(db, r.id, now);
    } catch (err) {
      logTickError(`stall ${r.id}`, err);
    }
  }

  const gapMs = demoMs("rerouteGap");
  if (gapMs > 0) {
    for (const r of listStalledRoutesAwaitingReroute(db, addMs(nowIso, -gapMs))) {
      if (r.check_id === SEED_IDS.backgroundCheck || isManagerCheck(db, r.check_id)) continue;
      try {
        rerouteAfterStall(db, r.id, now);
      } catch (err) {
        logTickError(`reroute ${r.id}`, err);
      }
    }
  }

  const lateMs = demoMs("lateAnswerAfter");
  for (const check of listChecksByStatus(db, "running")) {
    if (check.id === SEED_IDS.backgroundCheck) continue;
    if (lateMs > 0 && addMs(check.created_at, lateMs) <= nowIso && !isManagerCheck(db, check.id)) {
      const late = routeToInsider(db, check.id, SEED_IDS.insiderLate);
      if (late && isOpen(late.status)) {
        try {
          fireLateAnswer(db, check.id, now);
        } catch (err) {
          logTickError(`late answer ${check.id}`, err);
        }
      }
    }
    if (isBriefInFlight(check.id) || hasEvent(db, check.id, "brief.ready")) continue;
    const due = briefDueAt(db, check.id);
    if (due && due <= nowIso) {
      buildBrief(db, check.id).catch(() => {
        // buildBrief already marked the check failed and logged; /admin build-brief retries.
      });
    }
  }
}

const g = globalThis as unknown as { __appScheduler?: { timer: ReturnType<typeof setInterval>; db: Db } };

/** Start the interval once per process (idempotent; survives dev HMR via globalThis). */
export function startScheduler(db: Db): boolean {
  const tick = demoMs("schedulerTick");
  if (tick <= 0) return false;
  if (g.__appScheduler?.db === db) return true;
  stopScheduler();
  const timer = setInterval(() => {
    try {
      schedulerTick(db);
    } catch (err) {
      logTickError("tick", err);
    }
  }, tick);
  (timer as { unref?: () => void }).unref?.();
  g.__appScheduler = { timer, db };
  return true;
}

export function stopScheduler(): void {
  if (g.__appScheduler) clearInterval(g.__appScheduler.timer);
  g.__appScheduler = undefined;
}

export function isSchedulerRunning(): boolean {
  return Boolean(g.__appScheduler);
}
