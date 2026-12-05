/**
 * Pure helpers for the map: which links/nodes belong to which route status. Unit-tested.
 * Colours and sizes come from `graph` in @/components/ui (docs/DESIGN.md, Graph view).
 */
import type { BoardSnapshot, Route, RouteStatus } from "@/lib/api/contracts";

/** When two routes share a link, the livelier status wins. */
const PRIORITY: Record<RouteStatus, number> = { forwarded: 5, answered: 4, pending: 3, stalled: 2, rerouted: 1 };

export interface PathLink {
  status: RouteStatus;
  /** Node id the path enters this link from (the hop nearer to you), for the draw direction. */
  from: string;
  /** 0-based hop index on its route (stagger). */
  hop: number;
  routeId: string;
}

export function pathLinks(routes: readonly Route[]): Map<string, PathLink> {
  const out = new Map<string, PathLink>();
  for (const r of routes) {
    r.hops.forEach((h, i) => {
      if (!h.linkId) return;
      const cur = out.get(h.linkId);
      if (cur && PRIORITY[cur.status] >= PRIORITY[r.status]) return;
      out.set(h.linkId, { status: r.status, from: h.id, hop: i, routeId: r.id });
    });
  }
  return out;
}

export type NodeRole = "you" | "insider" | "mutual" | "brand" | "context";

/** Role of each node for sizing and labels. Insiders = anyone the board found; mutuals = middle hops of any route. */
export function nodeRoles(s: BoardSnapshot): Map<string, NodeRole> {
  const roles = new Map<string, NodeRole>();
  for (const n of s.graph.nodes) roles.set(n.id, n.kind === "you" ? "you" : n.kind === "brand" ? "brand" : "context");
  for (const r of s.routes) for (const h of r.hops) if (h.role === "mutual" && roles.get(h.id) === "context") roles.set(h.id, "mutual");
  for (const i of s.insiders) if (roles.get(i.id) !== "you") roles.set(i.id, "insider");
  return roles;
}

/** A stable key for "what is lit and how", so effects re-run only when it changes. */
export function pathKey(routes: readonly Route[]): string {
  return routes.map((r) => `${r.id}:${r.status}`).join("|");
}

/**
 * Nodes that always carry a name on the map: you, the target brand, insiders found, and everyone
 * on a path that is not closed. People only on a closed (rerouted) path go quiet.
 */
export function namedNodes(s: BoardSnapshot): Set<string> {
  const out = new Set<string>([s.target.id]);
  for (const n of s.graph.nodes) if (n.kind === "you") out.add(n.id);
  const closedOnly = (id: string) => {
    const on = s.routes.filter((r) => r.insiderId === id);
    return on.length > 0 && on.every((r) => r.status === "rerouted");
  };
  for (const i of s.insiders) if (!closedOnly(i.id)) out.add(i.id);
  for (const r of s.routes) if (r.status !== "rerouted") for (const h of r.hops) out.add(h.id);
  return out;
}
