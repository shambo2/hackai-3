// Check orchestration (F1/F3/F4): rank insiders x paths with the graph functions and
// persist the check + its selected routes. No events and no LLM calls here; the
// POST /api/checks handler emits check.created / insider.found / route.ranked around this.
//
// No `server-only` guard: warm-cli (tsx, outside Next) builds the rehearsed check with it.
import { DEFAULT_ROUTE_TIMEOUT_MS, deadlineFor, findPaths, insiderScores, rankRoutes, type RankResult } from "@/lib/graph";
import { loadAllEvidenceInputs, loadTargetBrandIds, loadTieInputs } from "@/lib/db/graph-input";
import type { Db } from "@/lib/db/open";
import { insertCheck, insertRoute } from "@/lib/db/queries";
import type { CheckRow, RouteRow } from "@/lib/db/types";

/** Per-route answer deadline. Env ROUTE_TIMEOUT_MS overrides the 45 s demo default. */
export function routeTimeoutMs(): number {
  const raw = Number(process.env.ROUTE_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_ROUTE_TIMEOUT_MS;
}

/**
 * Deterministic ranking for a (requester, brand) pair from current DB state.
 * Restart-safe: the reroute queue can always be recomputed from here.
 */
export function rankForTarget(db: Db, requesterId: string, brandId: string, now: Date): RankResult {
  const targets = loadTargetBrandIds(db, brandId);
  const scores = insiderScores(loadAllEvidenceInputs(db), targets, now);
  const paths = findPaths(loadTieInputs(db), requesterId);
  return rankRoutes(scores, paths);
}

export interface CreateCheckInput {
  requesterId: string;
  brandId: string;
  goal: string;
  offerText?: string | null;
  now?: Date;
  timeoutMs?: number;
  id?: string;
}

export interface CreateCheckResult {
  check: CheckRow;
  /** Inserted routes for ranking.selected, best first (status pending, deadline set). */
  routes: RouteRow[];
  ranking: RankResult;
}

/** Insert the check and its top-ranked routes in one transaction. */
export function createCheckWithRoutes(db: Db, input: CreateCheckInput): CreateCheckResult {
  const now = input.now ?? new Date();
  const ranking = rankForTarget(db, input.requesterId, input.brandId, now);
  const deadlineAt = deadlineFor(now, input.timeoutMs ?? routeTimeoutMs());
  return db.transaction(() => {
    const check = insertCheck(db, {
      id: input.id,
      requesterId: input.requesterId,
      brandId: input.brandId,
      goal: input.goal,
      offerText: input.offerText ?? null,
      createdAt: now.toISOString(),
    });
    const routes = ranking.selected.map((r) =>
      insertRoute(db, { checkId: check.id, insiderId: r.insiderId, path: r.path.nodes, score: r.score, deadlineAt }),
    );
    return { check, routes, ranking };
  })();
}
