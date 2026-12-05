/**
 * F4 — Path finder with "why this path".
 *
 * Undirected graph over creators; each tie of weight w ∈ (0, 1] has cost −ln(w),
 * so the cheapest path is the one with the largest product of weights:
 *
 *   strength(path) = Π w_e            cost(path) = Σ −ln(w_e) = −ln(strength)
 *
 * Dijkstra runs over states (node, hopCount) with hopCount ≤ MAX_HOPS, so a
 * cheap 4-hop path can never shadow a valid ≤3-hop path, and nothing beyond
 * MAX_HOPS is reachable. Only simple paths are produced (no node repeats), so
 * cycles cannot loop.
 *
 * Moderately-weak-tie bonus: a 2-hop path whose two edges both lie in
 * [MODERATE_BAND_MIN, MODERATE_BAND_MAX] gets
 *
 *   effectiveStrength = strength × MODERATE_TIE_BONUS
 *
 * which lets two decent introductions beat a single very weak direct tie
 * (w < VERY_WEAK_TIE) of similar raw strength. All other paths have
 * effectiveStrength = strength. The best path per target maximises
 * effectiveStrength; ties go to fewer hops, then lexicographically smallest
 * node/tie-id sequence (deterministic).
 */
import type { TieInput, TieType } from "./types";

export const MAX_HOPS = 3;
/** Multiplier applied to 2-hop paths whose edges are both in the moderate band. */
export const MODERATE_TIE_BONUS = 1.1;
export const MODERATE_BAND_MIN = 0.3;
export const MODERATE_BAND_MAX = 0.7;
/** Reference threshold: a direct tie below this is "very weak" (the case the bonus targets). */
export const VERY_WEAK_TIE = 0.2;

/** Float tolerance for cost comparisons (costs are sums of logs). */
const EPS = 1e-12;

export const TIE_TYPE_LABELS: Readonly<Record<TieType, string>> = Object.freeze({
  shared_buyers: "shared buyers",
  email: "email contacts",
  community: "same community",
  contact: "in contacts",
  met: "met in person",
});

export interface PathHop {
  tieId: string;
  from: string;
  to: string;
  type: TieType;
  weight: number;
  detail: string;
}

export interface PathResult {
  from: string;
  to: string;
  /** [from, ..., to]; length = hopCount + 1 */
  nodes: string[];
  hops: PathHop[];
  hopCount: number;
  /** Π w (raw) */
  strength: number;
  /** strength × MODERATE_TIE_BONUS when the bonus applies, else strength. Use this for ranking. */
  effectiveStrength: number;
  bonusApplied: boolean;
  /** −ln(strength) */
  cost: number;
  /** nodes[1]: the first person the ask goes through (the insider itself when direct). */
  firstHop: string;
  /** Intermediate nodes (the mutuals). Empty when the insider is directly tied to the requester. */
  mutuals: string[];
  direct: boolean;
  /** One human-readable line per hop. */
  whyItems: string[];
  /** "Why this path": whyItems joined, plus a note when the bonus applied. */
  why: string;
}

export interface PathOptions {
  maxHops?: number;
  /** Display name for a node id in the "why" text. Defaults to the id. */
  label?: (id: string) => string;
}

interface Edge {
  to: string;
  tie: TieInput;
  w: number;
}

interface State {
  node: string;
  hops: number;
  cost: number;
  nodes: string[];
  edges: Edge[];
  key: string;
}

/** True when w lies inside the moderate band (inclusive). */
export function inModerateBand(w: number): boolean {
  return w >= MODERATE_BAND_MIN && w <= MODERATE_BAND_MAX;
}

/** Bonus multiplier for a path given its edge weights. */
export function pathBonus(weights: readonly number[]): number {
  return weights.length === 2 && weights.every(inModerateBand) ? MODERATE_TIE_BONUS : 1;
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function pathKey(nodes: readonly string[], edges: readonly Edge[]): string {
  return nodes.join("\u0001") + "\u0002" + edges.map((e) => e.tie.id).join("\u0001");
}

/** Undirected adjacency list; drops w <= 0, non-finite weights and self-loops; clamps w > 1 to 1. */
export function buildAdjacency(ties: readonly TieInput[]): Map<string, Edge[]> {
  const adj = new Map<string, Edge[]>();
  const add = (from: string, e: Edge) => {
    const list = adj.get(from);
    if (list) list.push(e);
    else adj.set(from, [e]);
  };
  for (const tie of ties) {
    if (!Number.isFinite(tie.weight) || tie.weight <= 0) continue;
    if (tie.aId === tie.bId) continue;
    const w = Math.min(1, tie.weight);
    add(tie.aId, { to: tie.bId, tie, w });
    add(tie.bId, { to: tie.aId, tie, w });
  }
  for (const list of adj.values()) {
    list.sort((x, y) => cmpStr(x.to, y.to) || cmpStr(x.tie.id, y.tie.id));
  }
  return adj;
}

function better(a: { cost: number; hops: number; key: string }, b: { cost: number; hops: number; key: string }): boolean {
  if (a.cost < b.cost - EPS) return true;
  if (a.cost > b.cost + EPS) return false;
  if (a.hops !== b.hops) return a.hops < b.hops;
  return a.key < b.key;
}

function toResult(from: string, nodes: string[], edges: Edge[], label: (id: string) => string): PathResult {
  const hops: PathHop[] = edges.map((e, i) => ({
    tieId: e.tie.id,
    from: nodes[i],
    to: nodes[i + 1],
    type: e.tie.type,
    weight: e.w,
    detail: e.tie.detail,
  }));
  const strength = edges.reduce((p, e) => p * e.w, 1);
  const bonus = pathBonus(edges.map((e) => e.w));
  const whyItems = hops.map(
    (h) => `${label(h.from)} → ${label(h.to)}: ${TIE_TYPE_LABELS[h.type]} (${h.weight.toFixed(2)}) — ${h.detail}`,
  );
  const why =
    whyItems.join("; ") + (bonus > 1 ? "; two moderate ties preferred over a single weak one" : "");
  const to = nodes[nodes.length - 1];
  return {
    from,
    to,
    nodes,
    hops,
    hopCount: edges.length,
    strength,
    effectiveStrength: strength * bonus,
    bonusApplied: bonus > 1,
    cost: 0 - Math.log(strength), // avoid -0 for strength 1
    firstHop: nodes[1],
    mutuals: nodes.slice(1, -1),
    direct: edges.length === 1,
    whyItems,
    why,
  };
}

/**
 * Best path from `from` to every reachable node within maxHops (default 3).
 * The source itself is not included. Unreachable nodes are absent from the map.
 */
export function findPaths(ties: readonly TieInput[], from: string, opts?: PathOptions): Map<string, PathResult> {
  const maxHops = Math.max(0, Math.min(opts?.maxHops ?? MAX_HOPS, MAX_HOPS));
  const label = opts?.label ?? ((id: string) => id);
  const adj = buildAdjacency(ties);

  // --- Hop-layered Dijkstra over (node, hops) ---
  const best = new Map<string, State>(); // key `${node}#${hops}`
  const settled = new Set<string>();
  const sk = (node: string, hops: number) => `${hops}#${node}`;
  const start: State = { node: from, hops: 0, cost: 0, nodes: [from], edges: [], key: pathKey([from], []) };
  best.set(sk(from, 0), start);

  for (;;) {
    let cur: State | undefined;
    for (const [k, s] of best) {
      if (settled.has(k)) continue;
      if (!cur || better(s, cur)) cur = s;
    }
    if (!cur) break;
    settled.add(sk(cur.node, cur.hops));
    if (cur.hops >= maxHops) continue;
    for (const e of adj.get(cur.node) ?? []) {
      if (cur.nodes.includes(e.to)) continue; // simple paths only (blocks cycles and returning to source)
      const nodes = [...cur.nodes, e.to];
      const edges = [...cur.edges, e];
      const next: State = {
        node: e.to,
        hops: cur.hops + 1,
        cost: cur.cost - Math.log(e.w),
        nodes,
        edges,
        key: pathKey(nodes, edges),
      };
      const k = sk(next.node, next.hops);
      if (settled.has(k)) continue;
      const prev = best.get(k);
      if (!prev || better(next, prev)) best.set(k, next);
    }
  }

  // --- Candidates per target: best state per hop count ... ---
  const candidates = new Map<string, State[]>();
  const push = (s: State) => {
    const list = candidates.get(s.node);
    if (list) list.push(s);
    else candidates.set(s.node, [s]);
  };
  for (const s of best.values()) if (s.node !== from) push(s);

  // ... plus the strongest 2-hop path made only of moderate-band edges (bonus-eligible),
  // which may not be the raw-best 2-hop path.
  if (maxHops >= 2) {
    const bonusBest = new Map<string, State>();
    for (const e1 of adj.get(from) ?? []) {
      if (!inModerateBand(e1.w)) continue;
      for (const e2 of adj.get(e1.to) ?? []) {
        if (e2.to === from || !inModerateBand(e2.w)) continue;
        const nodes = [from, e1.to, e2.to];
        const edges = [e1, e2];
        const s: State = {
          node: e2.to,
          hops: 2,
          cost: -Math.log(e1.w) - Math.log(e2.w),
          nodes,
          edges,
          key: pathKey(nodes, edges),
        };
        const prev = bonusBest.get(s.node);
        if (!prev || better(s, prev)) bonusBest.set(s.node, s);
      }
    }
    for (const s of bonusBest.values()) push(s);
  }

  // --- Pick by effective cost = cost − ln(bonus) ---
  const out = new Map<string, PathResult>();
  for (const target of [...candidates.keys()].sort(cmpStr)) {
    let pick: { cost: number; hops: number; key: string; s: State } | undefined;
    for (const s of candidates.get(target) ?? []) {
      const eff = { cost: s.cost - Math.log(pathBonus(s.edges.map((e) => e.w))), hops: s.hops, key: s.key, s };
      if (!pick || better(eff, pick)) pick = eff;
    }
    if (pick) out.set(target, toResult(from, pick.s.nodes, pick.s.edges, label));
  }
  return out;
}

/** Alias with the Build Plan name. */
export const shortestPaths = findPaths;

/** Best path from `from` to `to`, or null if `to` is unreachable within maxHops (or is `from`). */
export function findPath(
  ties: readonly TieInput[],
  from: string,
  to: string,
  opts?: PathOptions,
): PathResult | null {
  return findPaths(ties, from, opts).get(to) ?? null;
}
