// Check orchestration (F1/F3/F4): rank insiders x paths with the graph functions and
// persist the check + its selected routes with the DEMO_TIMING deadlines. No events and no
// LLM calls here; the POST /api/checks service emits check.created / insider.found /
// route.ranked around this.
//
// No `server-only` guard: warm-cli (tsx, outside Next) builds the rehearsed check with it.
import { findPaths, insiderScores, rankRoutes, type RankedRoute, type RankResult } from "@/lib/graph";
import { loadAllEvidenceInputs, loadTargetBrandIds, loadTieInputs } from "@/lib/db/graph-input";
import type { Db } from "@/lib/db/open";
import { getBrand, getCheck, insertCheck, insertRoute } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { CheckRow, RouteRow } from "@/lib/db/types";
import { addMs, demoMs } from "./env";

/**
 * Deterministic ranking for a (requester, brand) pair from current DB state.
 * Restart-safe: the reroute queue can always be recomputed from here (pass the check's
 * created_at as `now` so recency decay matches the original ranking).
 */
export function rankForTarget(db: Db, requesterId: string, brandId: string, now: Date): RankResult {
  const targets = loadTargetBrandIds(db, brandId);
  const scores = insiderScores(loadAllEvidenceInputs(db), targets, now);
  const paths = findPaths(loadTieInputs(db), requesterId);
  return rankRoutes(scores, paths);
}

export function parsePath(route: Pick<RouteRow, "path_json">): string[] {
  try {
    const p = JSON.parse(route.path_json) as unknown;
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

/** The mutual (path[1]) of a route, or null for a direct tie. */
export function mutualIdOf(route: Pick<RouteRow, "path_json">): string | null {
  const p = parsePath(route);
  return p.length >= 3 ? p[1] : null;
}

function judgeIds(db: Db): Set<string> {
  const rows = db.prepare("SELECT id FROM creators WHERE is_judge = 1").all() as { id: string }[];
  return new Set(rows.map((r) => r.id));
}

/** A judge is the insider or any hop of this path. */
export function isJudgePath(db: Db, path: readonly string[], judges: ReadonlySet<string> = judgeIds(db)): boolean {
  return path.some((id) => judges.has(id));
}

/**
 * Index (into `selected`) of the one route that stalls on a timer: the best-ranked route
 * with no judge on it whose insider is not the late-answer insider. -1 if none.
 */
export function stallTargetIndex(db: Db, selected: readonly RankedRoute[]): number {
  const judges = judgeIds(db);
  return selected.findIndex((r) => !isJudgePath(db, r.path.nodes, judges) && r.insiderId !== SEED_IDS.insiderLate);
}

/** The target is a manager (managers feature), not a brand. */
export function isManagerBrandId(db: Db, brandId: string): boolean {
  return getBrand(db, brandId)?.kind === "manager";
}

/** A manager check: no demo stall, no reroute, no scripted answers; the brief follows its routes. */
export function isManagerCheck(db: Db, checkId: string): boolean {
  const check = getCheck(db, checkId);
  return check ? isManagerBrandId(db, check.brand_id) : false;
}

/**
 * Initial deadline for each selected route (DEMO_TIMING; see src/lib/api/contracts.ts).
 * Manager checks (`opts.manager`) get none: their one route waits for the client's answer,
 * since a stall would leave the check with no other path and no brief.
 */
export function initialDeadlines(db: Db, selected: readonly RankedRoute[], t0: string, opts: { manager?: boolean } = {}): (string | null)[] {
  if (opts.manager) return selected.map(() => null);
  const judges = judgeIds(db);
  const stallIdx = stallTargetIndex(db, selected);
  const stallMs = demoMs("stallAfter");
  const judgeMs = demoMs("judgeRouteTimeout");
  return selected.map((r, i) => {
    if (isJudgePath(db, r.path.nodes, judges)) return judgeMs > 0 ? addMs(t0, judgeMs) : null;
    if (i === stallIdx) return stallMs > 0 ? addMs(t0, stallMs) : null;
    return null;
  });
}

export interface CreateCheckInput {
  requesterId: string;
  brandId: string;
  goal: string;
  offerText?: string | null;
  now?: Date;
  id?: string;
}

export interface CreateCheckResult {
  check: CheckRow;
  /** Inserted routes for ranking.selected, best first (status pending). */
  routes: RouteRow[];
  ranking: RankResult;
}

/** Insert the check and its top-ranked routes in one transaction. */
export function createCheckWithRoutes(db: Db, input: CreateCheckInput): CreateCheckResult {
  const now = input.now ?? new Date();
  const t0 = now.toISOString();
  const ranking = rankForTarget(db, input.requesterId, input.brandId, now);
  const deadlines = initialDeadlines(db, ranking.selected, t0, { manager: isManagerBrandId(db, input.brandId) });
  return db.transaction(() => {
    const check = insertCheck(db, {
      id: input.id,
      requesterId: input.requesterId,
      brandId: input.brandId,
      goal: input.goal,
      offerText: input.offerText ?? null,
      createdAt: t0,
    });
    const routes = ranking.selected.map((r, i) =>
      insertRoute(db, { checkId: check.id, insiderId: r.insiderId, path: r.path.nodes, score: r.score, deadlineAt: deadlines[i] }),
    );
    return { check, routes, ranking };
  })();
}
