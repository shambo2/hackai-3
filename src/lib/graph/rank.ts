/**
 * F4/F7 — Route ranking.
 *
 *   routeScore = insiderScore × path.effectiveStrength
 *
 * Candidates are sorted by routeScore desc (ties: insiderId asc). The top
 * `limit` (default 3) are picked greedily with DISTINCT first hops, so no one
 * mutual is asked to forward more than one ask. Everything not picked is the
 * reroute queue, in rank order. Insiders without a path (unreachable within 3
 * hops, or the requester themself) are excluded and listed in `unreachable`.
 *
 * A 1-hop path means the insider is directly tied to the requester: there is
 * no mutual (`mutualId === null`) and the first hop is the insider.
 */
import type { PathResult } from "./paths";
import type { InsiderScore } from "./score";

export const DEFAULT_ROUTE_LIMIT = 3;

export interface RankedRoute {
  insiderId: string;
  insiderScore: number;
  /** path.effectiveStrength (raw Π w, times the moderate-tie bonus when it applies) */
  pathStrength: number;
  /** insiderScore × pathStrength */
  score: number;
  path: PathResult;
  firstHop: string;
  /** The person who forwards the ask (path.nodes[1]); null when the insider is directly tied to the requester. */
  mutualId: string | null;
  /** 1-based position in the full candidate ranking. */
  rank: number;
}

export interface RankResult {
  /** Up to `limit` routes with distinct first hops, best first. */
  selected: RankedRoute[];
  /** Remaining reachable candidates in rank order (the reroute queue). */
  queue: RankedRoute[];
  /** Insider ids with no path (fallback handled elsewhere), sorted. */
  unreachable: string[];
}

export interface RankOptions {
  limit?: number;
}

/** Rank insider × path and pick the top `limit` with distinct first hops. */
export function rankRoutes(
  scores: readonly InsiderScore[],
  paths: ReadonlyMap<string, PathResult>,
  opts?: RankOptions,
): RankResult {
  const limit = Math.max(0, Math.floor(opts?.limit ?? DEFAULT_ROUTE_LIMIT));
  const candidates: Omit<RankedRoute, "rank">[] = [];
  const unreachable: string[] = [];
  for (const s of scores) {
    if (!(s.score > 0)) continue;
    const path = paths.get(s.creatorId);
    if (!path || path.hopCount < 1) {
      unreachable.push(s.creatorId);
      continue;
    }
    candidates.push({
      insiderId: s.creatorId,
      insiderScore: s.score,
      pathStrength: path.effectiveStrength,
      score: s.score * path.effectiveStrength,
      path,
      firstHop: path.firstHop,
      mutualId: path.direct ? null : path.firstHop,
    });
  }
  candidates.sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.insiderId < b.insiderId ? -1 : a.insiderId > b.insiderId ? 1 : 0,
  );
  const ranked: RankedRoute[] = candidates.map((c, i) => ({ ...c, rank: i + 1 }));

  const selected: RankedRoute[] = [];
  const queue: RankedRoute[] = [];
  const usedFirstHops = new Set<string>();
  for (const r of ranked) {
    if (selected.length < limit && !usedFirstHops.has(r.firstHop)) {
      selected.push(r);
      usedFirstHops.add(r.firstHop);
    } else {
      queue.push(r);
    }
  }
  return { selected, queue, unreachable: unreachable.sort() };
}
