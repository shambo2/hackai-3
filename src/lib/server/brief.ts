// Brief (F8/F9): synthesizeBrief -> insertGroundedBriefItems -> brief.item* -> draftIntro ->
// intro.drafted -> brief.ready -> check.status(done). Auto-starts DEMO_BRIEF_SETTLE_MS after
// Judge B's route is closed and the late answer is in (scheduler; a manager check: after its
// route closes); /admin build-brief runs
// it now and is also the retry after a failed (LLM error) brief.
import { DROPPED_LINE_REASON_TEXT, type AdminBuildBriefResponse, type BriefItem, type DroppedBriefLine } from "@/lib/api/contracts";
import { isOpen } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { insertGroundedBriefItems } from "@/lib/db/brief-items";
import { deleteBriefItemsForCheck, getCheck, listEventRowsOfType, listRoutesForCheck, setCheckStatus } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { RouteRow } from "@/lib/db/types";
import { isLlmError, synthesizeBrief } from "@/lib/llm";
import { emitAiStep, plural, withAiSource } from "./ai-steps";
import { emit } from "./emit";
import { addMs, demoMs } from "./env";
import { ApiFailure, conflict, notFound } from "./errors";
import { isManagerCheck } from "./checks";
import { introForRoute } from "./intro";
import { routeThroughMutual } from "./route-flow";
import { hasEvent } from "./snapshot";
import { buildSynthesisInput, primaryRoute } from "./synthesis-input";
import { citationSources } from "./views";

const g = globalThis as unknown as { __appBriefsInFlight?: Map<string, Promise<unknown>> };
function inFlight(): Map<string, Promise<unknown>> {
  return (g.__appBriefsInFlight ??= new Map());
}

export function isBriefInFlight(checkId: string): boolean {
  return inFlight().has(checkId);
}

/** Await every brief currently being written (tests, admin reset). */
export async function settleBriefs(): Promise<void> {
  await Promise.allSettled([...inFlight().values()]);
}

export function forgetBriefsInFlight(): void {
  inFlight().clear();
}

/** When a route closed: the ts of its route.answered / route.stalled event. */
function closedAt(db: Db, checkId: string, routeId: string): string | null {
  for (const type of ["route.answered", "route.stalled"]) {
    const hit = listEventRowsOfType(db, checkId, type).find((e) => (e.payload as { routeId?: string }).routeId === routeId);
    if (hit) return hit.ts;
  }
  return null;
}

/**
 * When the brief should auto-build (ISO), or null if not yet determinable / disabled.
 * Waits for whichever of (Judge B's route, the late-answer route) this check has; a check
 * with neither never auto-builds (use /admin). A manager check waits for all of its own
 * routes (one, normally: the client's answer) and builds DEMO_BRIEF_SETTLE_MS after the last closes.
 */
export function briefDueAt(db: Db, checkId: string): string | null {
  const settle = demoMs("briefSettle");
  const check = getCheck(db, checkId);
  if (settle <= 0 || !check) return null;
  const routes = listRoutesForCheck(db, checkId);
  const gates: RouteRow[] = [];
  if (isManagerCheck(db, checkId)) gates.push(...routes);
  else {
    const jb = routes.find((r) => r.insider_id === SEED_IDS.judgeB);
    const late = routes.find((r) => r.insider_id === SEED_IDS.insiderLate);
    if (jb) gates.push(jb);
    if (late) gates.push(late);
  }
  if (gates.length === 0 || gates.some((r) => isOpen(r.status))) return null;
  const times = gates.map((r) => closedAt(db, checkId, r.id) ?? check.created_at).map((t) => Date.parse(t));
  return addMs(new Date(Math.max(...times)).toISOString(), settle);
}

/** Route the intro is drafted for: the one through Judge A, else the primary route with a mutual. */
function introRoute(db: Db, checkId: string): RouteRow | undefined {
  return routeThroughMutual(db, checkId, SEED_IDS.judgeA) ?? primaryRoute(db, checkId);
}

async function runBrief(db: Db, checkId: string, now: () => Date): Promise<AdminBuildBriefResponse> {
  const check = getCheck(db, checkId);
  if (!check) throw notFound("Check");
  if (check.status !== "running") setCheckStatus(db, checkId, "running");
  emit(db, checkId, "check.status", { status: "running", stage: "writing_brief" }, now().toISOString());

  const input = buildSynthesisInput(db, checkId);
  if (!input) throw notFound("Check");
  const { value: items, source } = await withAiSource(() => synthesizeBrief(input.answers, input.evidence, input.context));
  if (!getCheck(db, checkId)) throw notFound("Check"); // reset while the model was writing
  if (source) {
    emitAiStep(db, checkId, {
      id: "ai_brief",
      step: "synthesizeBrief",
      source,
      summary: `Drafted ${plural(items.length, "brief line")} from ${plural(input.answers.length, "answer")} and ${plural(input.evidence.length, "record")}`,
    }, now());
  }

  deleteBriefItemsForCheck(db, checkId); // retry after a failed run starts clean
  const { kept, dropped } = insertGroundedBriefItems(db, checkId, items);
  const droppedLines: DroppedBriefLine[] = dropped.map((d) => ({
    kind: d.item.kind,
    text: d.item.text.slice(0, 300),
    reason: d.reason === "no_citations" ? "no_source" : "unknown_source",
  }));
  let itemCount = 0;
  const ts = now();
  for (const row of kept) {
    const ids = JSON.parse(row.citations_json) as string[];
    const citations = citationSources(db, checkId, ids, ts);
    if (citations.length === 0) {
      droppedLines.push({ kind: row.kind, text: row.text.slice(0, 300), reason: "unknown_source" });
      continue;
    }
    const item: BriefItem = { id: row.id, kind: row.kind, text: row.text.slice(0, 300), citations };
    emit(db, checkId, "brief.item", { item }, ts.toISOString());
    itemCount += 1;
  }
  const droppedCount = droppedLines.length;
  // Deterministic grounding (F9), shown next to the model's steps: always emitted, source "code".
  emitAiStep(db, checkId, {
    id: "ai_grounding",
    step: "grounding",
    source: "code",
    summary: droppedCount
      ? `Checked every citation: kept ${itemCount}, removed ${plural(droppedCount, "line")} with no real source`
      : `Checked every citation: all ${plural(itemCount, "line")} cite a real answer or record`,
    details: droppedLines.map((d) => ({ text: d.text, reason: DROPPED_LINE_REASON_TEXT[d.reason] })),
  }, ts);

  // Manager checks: the client already answered through this route, and phase 2 drafts its
  // own referral note (draftReferralIntro), so no draftIntro here.
  const route = isManagerCheck(db, checkId) ? undefined : introRoute(db, checkId);
  if (route) {
    const intro = await introForRoute(db, route.id);
    if (intro) emit(db, checkId, "intro.drafted", { routeId: route.id, intro }, now().toISOString());
  }
  emit(db, checkId, "brief.ready", { itemCount, droppedCount, dropped: droppedLines.slice(0, 12) }, now().toISOString());
  setCheckStatus(db, checkId, "complete");
  emit(db, checkId, "check.status", { status: "complete", stage: "done" }, now().toISOString());
  return { itemCount, droppedCount };
}

/**
 * Build the brief now. 409 if it is already ready or being written. On an LLM error the
 * check goes to status/stage failed and this throws llm_unavailable; calling it again retries.
 */
export function buildBrief(db: Db, checkId: string, now: () => Date = () => new Date()): Promise<AdminBuildBriefResponse> {
  if (!getCheck(db, checkId)) return Promise.reject(notFound("Check"));
  if (isBriefInFlight(checkId)) return Promise.reject(conflict("The brief is already being written."));
  if (hasEvent(db, checkId, "brief.ready")) return Promise.reject(conflict("The brief is already ready."));

  const job = runBrief(db, checkId, now).catch((err: unknown) => {
    if (err instanceof ApiFailure && err.code === "not_found") throw err;
    console.error(`[brief] check ${checkId}: could not write the brief (${isLlmError(err) ? err.code : "error"})`);
    try {
      if (getCheck(db, checkId)) {
        setCheckStatus(db, checkId, "failed");
        emit(db, checkId, "check.status", { status: "failed", stage: "failed" }, now().toISOString());
      }
    } catch {
      // DB reset mid-brief; nothing left to mark.
    }
    throw new ApiFailure("llm_unavailable", "We couldn't write the brief right now. Press Build brief to try again.");
  });
  const tracked = job.finally(() => inFlight().delete(checkId));
  inFlight().set(checkId, tracked.catch(() => undefined));
  return tracked;
}
