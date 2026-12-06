/**
 * Pure helpers for the map: which links/nodes belong to which route status. Unit-tested.
 * Colours and sizes come from `graph` in @/components/ui (docs/DESIGN.md, Graph view).
 */
import type { BoardSnapshot, Route, RouteStatus } from "@/lib/api/contracts";
import { graph, mapStatusColor } from "@/components/ui/tokens";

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
 * Nodes that carry a name on the map: you, the target brand, and everyone on a path still in
 * play (pending, forwarded, answered, stalled). People only on a closed (rerouted) path, insiders
 * without a path, and all context go unlabelled; they are named on hover.
 */
export function namedNodes(s: BoardSnapshot): Set<string> {
  const out = new Set<string>([s.target.id]);
  for (const n of s.graph.nodes) if (n.kind === "you") out.add(n.id);
  for (const r of s.routes) if (r.status !== "rerouted") for (const h of r.hops) out.add(h.id);
  return out;
}

/** Trailing words a management firm's name can drop on the map and still be recognised. */
const FIRM_SUFFIX = new Set(["management", "group", "talent", "creator", "creators", "agency", "partners", "media", "collective"]);

/**
 * The name drawn on the map. On a manager check a firm's long name ("Brightline Creator
 * Management") would sit on the people next to it, so firms keep their first words only
 * ("Brightline"); the header and the lists still say the full name. Brand checks are unchanged.
 */
export function mapLabel(name: string, role: NodeRole, manager: boolean): string {
  if (role === "you") return "You";
  if (!manager || role !== "brand") return name;
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && FIRM_SUFFIX.has(words[words.length - 1].toLowerCase())) words.pop();
  return words.join(" ");
}


/* ------------------------------------------------------------------ */
/* Route map layout: deterministic, left to right, no physics.        */
/* You | people between | insiders | brand. One lane per route.       */
/* ------------------------------------------------------------------ */

/** Rank order, with each reroute replacement right after the route it replaced. */
export function orderRoutes(routes: readonly Route[]): Route[] {
  const byRank = [...routes].sort((a, b) => a.rank - b.rank);
  const replacements = new Map<string, Route>();
  for (const r of byRank) if (r.replacesRouteId) replacements.set(r.replacesRouteId, r);
  const out: Route[] = [];
  const placed = new Set<string>();
  const place = (r: Route) => {
    if (placed.has(r.id)) return;
    placed.add(r.id);
    out.push(r);
    const next = replacements.get(r.id);
    if (next) place(next);
  };
  for (const r of byRank) if (!r.replacesRouteId || !routes.some((x) => x.id === r.replacesRouteId)) place(r);
  for (const r of byRank) place(r);
  return out;
}

/** The livelier of two statuses (null = none yet). */
const livelier = (a: RouteStatus | null, b: RouteStatus): RouteStatus => (a && PRIORITY[a] >= PRIORITY[b] ? a : b);

export interface MapNode {
  id: string;
  name: string;
  role: "you" | "mutual" | "insider" | "brand";
  /** 0 = you, last = the brand. */
  col: number;
  /** Lane (row) position, 0 at the top; a person shared by two routes sits between their lanes. */
  lane: number;
  /** Livelier status of the routes through this person; null for you and the brand. */
  status: RouteStatus | null;
}

export interface MapEdge {
  id: string;
  from: string;
  to: string;
  /** "hop": a tie on a route. "brand": the insider's record with the brand (dotted). */
  kind: "hop" | "brand";
  status: RouteStatus;
  /** 0-based position along the route (draw-in stagger). */
  hop: number;
}

export interface MapLayout {
  /** Number of columns (you + people columns + brand). */
  cols: number;
  /** Number of lanes (one per route; at least 1). */
  lanes: number;
  nodes: MapNode[];
  /** Drawing order: quiet (rerouted, stalled) first, live paths on top. */
  edges: MapEdge[];
}

/**
 * Route lanes: rank order (the order of the routes list), but a route that shares a person with
 * an earlier one sits right after it, so a shared person lands between neighbouring lanes and no
 * line crosses another.
 */
function laneOrder(routes: readonly Route[]): Route[] {
  const out: Route[] = [];
  for (const r of orderRoutes(routes)) {
    const people = new Set(r.hops.slice(1).map((h) => h.id));
    let at = -1;
    out.forEach((o, i) => {
      if (o.hops.slice(1).some((h) => people.has(h.id))) at = i;
    });
    if (at < 0) out.push(r);
    else out.splice(at + 1, 0, r);
  }
  return out;
}

/**
 * The map as columns and lanes: you on the left, then the people between by hop, every insider
 * in the column before the brand, the brand on the right. Each route gets its own lane, so its
 * line runs left to right on its own row and route lines never cross. Pure; unit-tested.
 */
export function routeLayout(s: Pick<BoardSnapshot, "routes" | "target" | "graph">): MapLayout {
  const routes = laneOrder(s.routes);
  const lanes = Math.max(1, routes.length);
  const longest = routes.reduce((m, r) => Math.max(m, r.hops.length), 2);
  const insiderCol = longest - 1;
  const brandCol = longest;
  const center = (lanes - 1) / 2;
  const you = s.graph.nodes.find((n) => n.kind === "you");
  const youId = routes[0]?.hops[0]?.id ?? you?.id ?? "you";

  const acc = new Map<string, { name: string; role: MapNode["role"]; col: number; lanes: number[]; status: RouteStatus | null }>();
  routes.forEach((r, lane) => {
    r.hops.forEach((h, i) => {
      if (i === 0) return;
      const last = i === r.hops.length - 1;
      const cur = acc.get(h.id);
      const role: MapNode["role"] = last || cur?.role === "insider" ? "insider" : "mutual";
      acc.set(h.id, {
        name: h.name,
        role,
        // An insider always sits in the insider column; a person met at different depths keeps the deepest.
        col: role === "insider" ? insiderCol : Math.max(cur?.col ?? 0, i),
        lanes: [...(cur?.lanes ?? []), lane],
        status: livelier(cur?.status ?? null, r.status),
      });
    });
  });

  const nodes: MapNode[] = [{ id: youId, name: "You", role: "you", col: 0, lane: center, status: null }];
  for (const [id, a] of acc) {
    if (id === youId) continue;
    nodes.push({ id, name: a.name, role: a.role, col: a.col, lane: a.lanes.reduce((x, y) => x + y, 0) / a.lanes.length, status: a.status });
  }
  nodes.push({ id: s.target.id, name: s.target.name, role: "brand", col: brandCol, lane: center, status: null });

  const edges = new Map<string, MapEdge>();
  const put = (e: MapEdge) => {
    const cur = edges.get(e.id);
    if (!cur || PRIORITY[e.status] > PRIORITY[cur.status]) edges.set(e.id, e);
  };
  for (const r of routes) {
    for (let i = 0; i < r.hops.length - 1; i++) {
      const a = r.hops[i];
      const b = r.hops[i + 1];
      put({ id: a.linkId ?? `${a.id}>${b.id}`, from: a.id === r.hops[0].id ? youId : a.id, to: b.id, kind: "hop", status: r.status, hop: i });
    }
    const insider = r.hops[r.hops.length - 1].id;
    put({ id: `brand:${insider}`, from: insider, to: s.target.id, kind: "brand", status: r.status, hop: r.hops.length - 1 });
  }
  const sorted = [...edges.values()].sort((a, b) => PRIORITY[a.status] - PRIORITY[b.status] || (a.kind === b.kind ? 0 : a.kind === "brand" ? -1 : 1));
  return { cols: brandCol + 1, lanes, nodes, edges: sorted };
}

/** Screen position of every node for a w x h frame. */
export interface FramePad {
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Most room between two lanes (px), so three routes don't spread over a tall panel. */
  maxLaneGap: number;
}

export function placeNodes(layout: MapLayout, w: number, h: number, pad: FramePad): Map<string, { x: number; y: number }> {
  const spanX = Math.max(1, w - pad.left - pad.right);
  const colGap = layout.cols > 1 ? spanX / (layout.cols - 1) : 0;
  const spanY = Math.max(0, h - pad.top - pad.bottom);
  const laneGap = layout.lanes > 1 ? Math.min(pad.maxLaneGap, spanY / (layout.lanes - 1)) : 0;
  const top = pad.top + (spanY - laneGap * (layout.lanes - 1)) / 2;
  const out = new Map<string, { x: number; y: number }>();
  for (const n of layout.nodes) out.set(n.id, { x: pad.left + n.col * colGap, y: top + n.lane * laneGap });
  return out;
}

/**
 * A left-to-right line between two points. `early` bends right after the start and runs flat into
 * the end (you fanning out to the first people); `late` runs flat out of the start and bends near
 * the end (insiders fanning in to the brand); `mid` is an even S. Flat ends keep the lines off the
 * names above and below each person. Same command structure per kind, so a lane change can glide.
 */
export function edgePath(a: { x: number; y: number }, b: { x: number; y: number }, bend: "early" | "late" | "mid" = "mid"): string {
  const r = (v: number) => Math.round(v * 10) / 10;
  const dx = b.x - a.x;
  if (bend === "early") {
    const c = a.x + dx * 0.3;
    const e = a.x + dx * 0.62;
    return `M ${r(a.x)} ${r(a.y)} C ${r(c)} ${r(a.y)} ${r(c)} ${r(b.y)} ${r(e)} ${r(b.y)} L ${r(b.x)} ${r(b.y)}`;
  }
  if (bend === "late") {
    const st = a.x + dx * 0.38;
    const c = a.x + dx * 0.7;
    return `M ${r(a.x)} ${r(a.y)} L ${r(st)} ${r(a.y)} C ${r(c)} ${r(a.y)} ${r(c)} ${r(b.y)} ${r(b.x)} ${r(b.y)}`;
  }
  const mx = a.x + dx / 2;
  return `M ${r(a.x)} ${r(a.y)} C ${r(mx)} ${r(a.y)} ${r(mx)} ${r(b.y)} ${r(b.x)} ${r(b.y)}`;
}

/** How a map line is drawn. Shared by the map and its legend so the key always matches the lines. */
export interface Stroke {
  /** Solid colour (also the legend sample); the map paints `gradient` instead when it is set. */
  color: string;
  width: number;
  alpha: number;
  dash: string | undefined;
  glow: boolean;
  /** Answered hops: paint with the map's ember gradient (the logo's lit arc). */
  gradient: boolean;
}

export function strokeFor(status: RouteStatus, kind: MapEdge["kind"], closed: boolean): Stroke {
  const open = status === "pending" || status === "forwarded";
  const s: RouteStatus | "idle" = closed && open ? "idle" : status;
  const color = mapStatusColor[s];
  const e = graph.edge;
  if (kind === "brand") {
    // The insider's record with the brand: a thin dotted line in the route's colour.
    return { color, width: 2, alpha: s === "rerouted" || s === "idle" || s === "pending" ? 0.35 : 0.6, dash: "2 7", glow: false, gradient: false };
  }
  switch (s) {
    case "idle":
      return { color, width: 2.5, alpha: 0.6, dash: "2 7", glow: false, gradient: false };
    case "pending":
      return { color, width: e.pending.width, alpha: e.pending.alpha, dash: undefined, glow: false, gradient: false };
    case "forwarded":
      return { color, width: e.path.width, alpha: 1, dash: undefined, glow: true, gradient: false };
    case "answered":
      return { color, width: e.answered.width, alpha: 1, dash: undefined, glow: false, gradient: true };
    case "stalled":
      return { color, width: 4, alpha: 1, dash: "10 8", glow: false, gradient: false };
    case "rerouted":
      return { color, width: 2.5, alpha: 0.6, dash: "2 8", glow: false, gradient: false };
  }
}
