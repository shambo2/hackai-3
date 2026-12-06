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

/** Label priority when space is short: you, the brand, insiders, then the people between. */
export function labelPriority(role: NodeRole): number {
  return role === "you" ? 0 : role === "brand" ? 1 : role === "insider" ? 2 : role === "mutual" ? 3 : 4;
}

/* ------------------------------------------------------------------ */
/* Geometry for the projector map: label placement and fit-to-bounds. */
/* Pure and unit-tested (graph-style.test.ts). Units are graph units.  */
/* ------------------------------------------------------------------ */

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Overlap area of two boxes. */
export const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Area of `a` that falls outside `v`. */
export const outside = (a: Box, v: Box) => (a.x1 - a.x0) * (a.y1 - a.y0) - overlap(a, v);

/** True when the segment (x0,y0)-(x1,y1) crosses the box (Liang-Barsky clip). */
export function segmentHitsBox(x0: number, y0: number, x1: number, y1: number, b: Box): boolean {
  return segmentInBox(x0, y0, x1, y1, b) > 0 || (x0 === x1 && y0 === y1 && x0 >= b.x0 && x0 <= b.x1 && y0 >= b.y0 && y0 <= b.y1);
}

/**
 * Length of the segment (x0,y0)-(x1,y1) that lies inside the box (Liang-Barsky clip); 0 if it misses.
 * A label lying along an edge covers a long stretch of it; one an edge merely crosses covers a short one.
 */
export function segmentInBox(x0: number, y0: number, x1: number, y1: number, b: Box): number {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!(clip(-dx, x0 - b.x0) && clip(dx, b.x1 - x0) && clip(-dy, y0 - b.y0) && clip(dy, b.y1 - y0))) return 0;
  return Math.max(0, t1 - t0) * Math.hypot(dx, dy);
}

export interface LabelRequest {
  id: string;
  /** Node centre. */
  x: number;
  y: number;
  /** Node radius (graph units). */
  r: number;
  /** Text box (graph units). */
  w: number;
  h: number;
}

export interface LabelSpot {
  /** Text anchor (use with align/baseline). */
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  box: Box;
  /** Set when the label sits away from its node: draw a hairline from node edge to label. */
  leader: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** 8 compass spots in preference order: below, above, right, left, then the diagonals. */
const DIRS: readonly [number, number][] = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

function spotFor(req: LabelRequest, dx: number, dy: number, dist: number, far: boolean): LabelSpot {
  const { x, y, w, h } = req;
  const diag = dx !== 0 && dy !== 0 ? Math.SQRT1_2 : 1;
  const ax = x + dx * dist * diag;
  const ay = y + dy * dist * diag;
  const align: CanvasTextAlign = dx > 0 ? "left" : dx < 0 ? "right" : "center";
  const baseline: CanvasTextBaseline = dy > 0 ? "top" : dy < 0 ? "bottom" : "middle";
  const bx0 = align === "left" ? ax : align === "right" ? ax - w : ax - w / 2;
  const by0 = baseline === "top" ? ay : baseline === "bottom" ? ay - h : ay - h / 2;
  const box = { x0: bx0, y0: by0, x1: bx0 + w, y1: by0 + h };
  const leader = far ? { x0: x + dx * req.r * diag, y0: y + dy * req.r * diag, x1: ax, y1: ay } : null;
  return { x: ax, y: ay, align, baseline, box, leader };
}

export interface PlaceOptions {
  /** Gap between node edge and label (graph units). */
  gap: number;
  /** Visible area; labels outside it are heavily penalised. */
  view: Box;
  /** Every node's disc as a box (labels avoid covering any node). */
  nodes: readonly (Box & { id: string })[];
  /** Lit path segments; labels prefer not to sit on the warm path. */
  segments: readonly [number, number, number, number][];
  /** Other drawn edges (e.g. dotted evidence ties): labels avoid lying along them, a little less strongly. */
  lines?: readonly [number, number, number, number][];
  /**
   * Clear space kept around every other node's disc (graph units), so a label never touches a
   * neighbour's ring. Defaults to 0.
   */
  clearance?: number;
}

/**
 * Edge penalties (x label area): `cross` when an edge just crosses the label, rising to `along` when
 * it runs the label's full length. The thick lit path through a name costs about as much as a leader
 * line (0.9); lying along it costs more. A thin dotted tie crossing a haloed name is cheap.
 */
const EDGE_COST = { path: { cross: 0.7, along: 1.3 }, line: { cross: 0.25, along: 0.8 } } as const;

/** Cost of a label box on an edge: a crossing is cheap, lying along it is expensive. */
function edgeCost(seg: readonly [number, number, number, number], box: Box, k: { cross: number; along: number }): number {
  const inside = segmentInBox(seg[0], seg[1], seg[2], seg[3], box);
  if (inside <= 0) return 0;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  return w * h * (k.cross + (k.along - k.cross) * Math.min(1, inside / Math.max(w, h)));
}

/**
 * Collision-avoiding label placement. Labels arrive in priority order (most important first) and
 * each takes its cheapest spot among 8 near and 8 far (leader-line) candidates, given the labels
 * already placed, every node (plus `clearance` around the others), the lit path, other drawn edges
 * (lying along an edge costs far more than crossing it) and the view edge. A second pass lets each label move
 * once with all others fixed. Deterministic, ~16 x n x (n + nodes) box tests: cheap for < 30 labels.
 */
export function placeLabels(reqs: readonly LabelRequest[], o: PlaceOptions): Map<string, LabelSpot> {
  const cands = reqs.map((r) => {
    const near = r.r + o.gap;
    const far = near + Math.max(r.h * 1.6, o.gap * 4);
    return [...DIRS.map(([dx, dy]) => spotFor(r, dx, dy, near, false)), ...DIRS.map(([dx, dy]) => spotFor(r, dx, dy, far, true))];
  });
  const chosen: (LabelSpot | null)[] = reqs.map(() => null);
  const cost = (i: number, s: LabelSpot) => {
    const area = (s.box.x1 - s.box.x0) * (s.box.y1 - s.box.y0);
    let c = outside(s.box, o.view) * 40;
    for (let j = 0; j < chosen.length; j++) {
      const other = chosen[j];
      if (j !== i && other) c += overlap(s.box, other.box) * 25;
    }
    for (const n of o.nodes) {
      if (n.id === reqs[i].id) {
        c += overlap(s.box, n) * 10;
        continue;
      }
      // Another node: its disc plus clearance (its ring and a gap) is off limits.
      const g = o.clearance ?? 0;
      c += overlap(s.box, { x0: n.x0 - g, y0: n.y0 - g, x1: n.x1 + g, y1: n.y1 + g }) * 8;
    }
    for (const seg of o.segments) c += edgeCost(seg, s.box, EDGE_COST.path);
    for (const seg of o.lines ?? []) c += edgeCost(seg, s.box, EDGE_COST.line);
    if (s.leader) c += area * 0.9;
    return c;
  };
  const best = (i: number) => {
    let pick = cands[i][0];
    let low = Infinity;
    cands[i].forEach((s, k) => {
      const c = cost(i, s) + k * 1e-3 * (s.box.x1 - s.box.x0) * (s.box.y1 - s.box.y0);
      if (c < low) {
        low = c;
        pick = s;
      }
    });
    return pick;
  };
  for (let i = 0; i < reqs.length; i++) chosen[i] = best(i);
  for (let i = 0; i < reqs.length; i++) chosen[i] = best(i);
  return new Map(reqs.map((r, i) => [r.id, chosen[i]!]));
}

export interface FitPoint {
  x: number;
  y: number;
  /** Screen pixels to keep clear left/right of this point (half a label plus margin). */
  padX: number;
  /** Screen pixels to keep clear above/below this point. */
  padY: number;
}

/** Screen pixels the camera keeps clear on each side (e.g. the status legend along the bottom). */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
const NO_INSET: Inset = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Camera that fits every point, each with its own screen-pixel padding (its label), into a
 * w x h viewport minus `inset`. Per axis, the padded screen extent
 *   max(v_i * k + pad_i) - min(v_i * k - pad_i)
 * grows with zoom k, so the largest k that fits is found by bisection; then clamped. Per-point
 * padding matters: a long name on the far left should not cost room on the right.
 * Returns the graph point to centre the camera on (the cast centres in the inset area).
 */
export function fitView(
  points: readonly FitPoint[],
  w: number,
  h: number,
  minK: number,
  maxK: number,
  inset: Inset = NO_INSET,
): { cx: number; cy: number; k: number } {
  if (!points.length || w <= 0 || h <= 0) return { cx: 0, cy: 0, k: 1 };
  const aw = Math.max(1, w - inset.left - inset.right);
  const ah = Math.max(1, h - inset.top - inset.bottom);
  const span = (k: number, axis: "x" | "y") => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of points) {
      const v = p[axis] * k;
      const pad = axis === "x" ? p.padX : p.padY;
      lo = Math.min(lo, v - pad);
      hi = Math.max(hi, v + pad);
    }
    return { lo, hi };
  };
  const fits = (k: number) => {
    const x = span(k, "x");
    const y = span(k, "y");
    return x.hi - x.lo <= aw && y.hi - y.lo <= ah;
  };
  let k = maxK;
  if (!fits(maxK)) {
    let lo = 0;
    let hi = maxK;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
    k = Math.max(minK, lo);
  }
  const x = span(k, "x");
  const y = span(k, "y");
  // Screen centre of the padded cast, in graph units, shifted so it lands mid-inset-area.
  const cx = (x.lo + x.hi) / 2 / k - (inset.left - inset.right) / 2 / k;
  const cy = (y.lo + y.hi) / 2 / k - (inset.top - inset.bottom) / 2 / k;
  return { cx, cy, k };
}

/** Rotate a point about the origin ("you" is pinned at the origin). */
export function rotate(x: number, y: number, angle: number): { x: number; y: number } {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

/**
 * Quarter turn that best fills a w x h frame: 0 (as laid out) or PI/2 (turned a quarter). A wide
 * cast in a tall panel (the brief-ready board) turns, so it fills the panel instead of sitting as
 * a strip in an empty box. Hysteresis: the map only turns when the other orientation zooms at
 * least `gain` times closer, so it never flips back and forth.
 */
export function bestTurn(
  points: readonly FitPoint[],
  w: number,
  h: number,
  current: number,
  minK: number,
  maxK: number,
  inset: Inset = NO_INSET,
  gain = 1.3,
): number {
  const at = (angle: number) =>
    fitView(
      points.map((p) => ({ ...rotate(p.x, p.y, angle), padX: p.padX, padY: p.padY })),
      w,
      h,
      minK,
      maxK,
      inset,
    ).k;
  const other = current === 0 ? Math.PI / 2 : 0;
  return at(other) >= at(current) * gain ? other : current;
}
