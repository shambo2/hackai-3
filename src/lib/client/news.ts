/**
 * What the board shows, derived from the snapshot. Pure; unit-tested.
 *
 * - holdReroutes: a route that stalls while the page watches stays "Stalled" (grey dashed,
 *   pill) for STALL_HOLD_MS before its replacement path is drawn, so the reroute is a
 *   visible beat even when the server sends stalled + rerouted together.
 * - newsEntries: the right-hand column, one list, newest first (answers and stalls).
 */
import type { Answer, BoardSnapshot, Route } from "@/lib/api/contracts";
import type { StallSeen } from "./board-state";

export const STALL_HOLD_MS = 2500;

export interface HeldBoard {
  snapshot: BoardSnapshot;
  /** Client ms when the earliest active hold ends; null when nothing is held. */
  holdUntil: number | null;
}

export function holdReroutes(s: BoardSnapshot, stalls: Readonly<Record<string, StallSeen>>, now: number): HeldBoard {
  const held = new Set<string>();
  const hidden = new Set<string>();
  let holdUntil: number | null = null;
  for (const r of s.routes) {
    const seen = stalls[r.id]?.seenAt;
    if (r.status !== "rerouted" || seen == null) continue;
    const end = seen + STALL_HOLD_MS;
    if (now >= end) continue;
    held.add(r.id);
    if (r.replacedByRouteId) hidden.add(r.replacedByRouteId);
    holdUntil = holdUntil === null ? end : Math.min(holdUntil, end);
  }
  if (!held.size) return { snapshot: s, holdUntil: null };

  const routes = s.routes
    .filter((r) => !hidden.has(r.id))
    .map((r) => (held.has(r.id) ? { ...r, status: "stalled" as const, replacedByRouteId: null, stallReason: r.stallReason ?? "timeout" } : r));
  // People only on a hidden path stay dark until it is drawn.
  const keep = new Set(routes.flatMap((r) => r.hops.map((h) => h.id)));
  const onlyHidden = new Set(
    s.routes.filter((r) => hidden.has(r.id)).flatMap((r) => r.hops.map((h) => h.id)).filter((id) => !keep.has(id)),
  );
  const nodeIds = s.graph.highlight.nodeIds.filter((id) => !onlyHidden.has(id));
  const keepLinks = new Set(routes.flatMap((r) => r.linkIds));
  const linkIds = s.graph.highlight.linkIds.filter((id) => keepLinks.has(id) || !s.routes.some((r) => hidden.has(r.id) && r.linkIds.includes(id)));
  return {
    snapshot: {
      ...s,
      routes,
      insiders: s.insiders.filter((i) => !onlyHidden.has(i.id)),
      graph: { ...s.graph, highlight: { nodeIds, linkIds } },
    },
    holdUntil,
  };
}

export type NewsEntry =
  | { kind: "answer"; key: string; at: number; answer: Answer }
  | { kind: "stall"; key: string; at: number; route: Route; next: Route | null };

const t = (iso: string | null | undefined) => {
  const v = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(v) ? 0 : v;
};

/** Answers and stalls/reroutes, newest first. Stalls seen live use their event time. */
export function newsEntries(s: BoardSnapshot, stalls: Readonly<Record<string, StallSeen>>): NewsEntry[] {
  const out: NewsEntry[] = s.answers.map((a) => ({ kind: "answer", key: a.id, at: t(a.createdAt), answer: a }));
  for (const r of s.routes) {
    if (r.status !== "stalled" && r.status !== "rerouted") continue;
    // An insider who answered "not sure" already shows as an answer.
    if (r.status === "stalled" && r.stallReason === "unsure" && s.answers.some((a) => a.routeId === r.id)) continue;
    const at = t(stalls[r.id]?.ts) || t(r.deadlineAt) || t(r.forwardedAt) || t(s.check.createdAt);
    const next = r.replacedByRouteId ? (s.routes.find((x) => x.id === r.replacedByRouteId) ?? null) : null;
    out.push({ kind: "stall", key: `stall:${r.id}`, at, route: r, next });
  }
  // Newest first; ties keep answers above the stall they followed.
  return out.sort((a, b) => b.at - a.at || (a.kind === b.kind ? 0 : a.kind === "answer" ? -1 : 1));
}
