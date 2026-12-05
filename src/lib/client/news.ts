/**
 * The board's news column, derived from the snapshot: one list, newest first (answers and
 * stalls/reroutes). Pure; unit-tested. The visible "Stalled" beat comes from the server:
 * route.rerouted follows route.stalled by DEMO_REROUTE_GAP_MS.
 */
import type { Answer, BoardSnapshot, Route } from "@/lib/api/contracts";

export type NewsEntry =
  | { kind: "answer"; key: string; at: number; answer: Answer }
  | { kind: "stall"; key: string; at: number; route: Route; next: Route | null };

const t = (iso: string | null | undefined) => {
  const v = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(v) ? 0 : v;
};

/** Answers and stalls/reroutes, newest first. Stalls seen live use their event time. */
export function newsEntries(s: BoardSnapshot, stalls: Readonly<Record<string, string>>): NewsEntry[] {
  const out: NewsEntry[] = s.answers.map((a) => ({ kind: "answer", key: a.id, at: t(a.createdAt), answer: a }));
  for (const r of s.routes) {
    if (r.status !== "stalled" && r.status !== "rerouted") continue;
    // An insider who answered "not sure" already shows as an answer.
    if (r.status === "stalled" && r.stallReason === "unsure" && s.answers.some((a) => a.routeId === r.id)) continue;
    const at = t(stalls[r.id]) || t(r.deadlineAt) || t(r.forwardedAt) || t(s.check.createdAt);
    const next = r.replacedByRouteId ? (s.routes.find((x) => x.id === r.replacedByRouteId) ?? null) : null;
    out.push({ kind: "stall", key: `stall:${r.id}`, at, route: r, next });
  }
  // Newest first; ties keep answers above the stall they followed.
  return out.sort((a, b) => b.at - a.at || (a.kind === b.kind ? 0 : a.kind === "answer" ? -1 : 1));
}

/** A shared-buyers tie that arrived live (F14): "New connection: you and Ravi Menon share 15 buyers." */
export type TieNewsEntry = { kind: "tie"; key: string; at: number; linkId: string; text: string };
export type BoardNewsEntry = NewsEntry | TieNewsEntry;

/** newsEntries plus the ties seen over the stream, newest first. */
export function boardNewsEntries(
  s: BoardSnapshot,
  stalls: Readonly<Record<string, string>>,
  ties: Readonly<Record<string, { at: string; text: string }>>,
): BoardNewsEntry[] {
  const out: BoardNewsEntry[] = newsEntries(s, stalls);
  for (const [linkId, tie] of Object.entries(ties)) {
    out.push({ kind: "tie", key: `tie:${linkId}`, at: t(tie.at), linkId, text: tie.text });
  }
  return out.sort((a, b) => b.at - a.at);
}
