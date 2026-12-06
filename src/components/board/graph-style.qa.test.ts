/**
 * QA (board redesign): routeLayout is deterministic regardless of input order, and route lines
 * never cross on hand-built route sets (shared people, mixed lengths, a direct tie, reroutes).
 * Lines are checked as straight segments in (column, lane) space, ignoring shared endpoints.
 */
import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import type { BoardSnapshot, Route, RouteHop, RouteStatus } from "@/lib/api/contracts";
import { edgePath, placeNodes, routeLayout, type MapLayout } from "./graph-style";

const full = applyEvents(null, DEMO_EVENTS)!;
const snap = (routes: Route[]): BoardSnapshot => ({ ...full, routes });

const hop = (id: string, role: RouteHop["role"]): RouteHop => ({ id, name: `N ${id}`, role, tie: null, tieWeight: null, linkId: null });

/** you -> ...people; last id is the insider. */
function route(id: string, rank: number, people: string[], status: RouteStatus = "pending", extra: Partial<Route> = {}): Route {
  const hops = [hop("you", "you"), ...people.map((p, i) => hop(p, i === people.length - 1 ? "insider" : "mutual"))];
  return {
    id,
    rank,
    score: 1 / rank,
    status,
    insiderId: people[people.length - 1],
    insiderName: `N ${people[people.length - 1]}`,
    mutualId: people.length > 1 ? people[0] : null,
    mutualName: people.length > 1 ? `N ${people[0]}` : null,
    hops,
    linkIds: [],
    deadlineAt: null,
    forwardedAt: null,
    answeredAt: null,
    stallReason: null,
    replacesRouteId: null,
    replacedByRouteId: null,
    intro: null,
    ...extra,
  };
}

type Pt = { x: number; y: number };
const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** Proper crossing of two segments (shared endpoints and touching do not count). */
function properCross(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  if (same(p1, q1) || same(p1, q2) || same(p2, q1) || same(p2, q2)) return false;
  const d1 = cross(q1, q2, p1);
  const d2 = cross(q1, q2, p2);
  const d3 = cross(p1, p2, q1);
  const d4 = cross(p1, p2, q2);
  return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
}

function crossings(l: MapLayout): string[] {
  const at = new Map(l.nodes.map((n) => [n.id, { x: n.col, y: n.lane }]));
  const out: string[] = [];
  for (let i = 0; i < l.edges.length; i++) {
    for (let j = i + 1; j < l.edges.length; j++) {
      const a = l.edges[i];
      const b = l.edges[j];
      if (properCross(at.get(a.from)!, at.get(a.to)!, at.get(b.from)!, at.get(b.to)!)) out.push(`${a.id} x ${b.id}`);
    }
  }
  return out;
}

function shuffled<T>(xs: readonly T[], seed: number): T[] {
  const a = [...xs];
  let s = seed;
  for (let i = a.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const CASES: Record<string, Route[]> = {
  demo: full.routes,
  "three disjoint, mixed lengths": [route("r1", 1, ["a1", "i1"]), route("r2", 2, ["i2"]), route("r3", 3, ["c1", "c2", "i3"])],
  "direct tie last of four": [route("r1", 1, ["a1", "i1"]), route("r2", 2, ["b1", "b2", "i2"]), route("r3", 3, ["c1", "i3"]), route("r4", 4, ["i4"])],
  "shared mutual across non-adjacent ranks": [route("r1", 1, ["m1", "i1"]), route("r2", 2, ["m2", "i2"]), route("r3", 3, ["m1", "i3"])],
  "three routes through one mutual": [route("r1", 1, ["m", "i1"]), route("r2", 2, ["m", "i2"]), route("r3", 3, ["m", "i3"])],
  "reroute chain": [
    route("r1", 1, ["a", "i1"], "rerouted", { replacedByRouteId: "r3" }),
    route("r2", 2, ["b", "i2"], "forwarded"),
    route("r3", 3, ["c", "i3"], "pending", { replacesRouteId: "r1" }),
  ],
};

describe("routeLayout (QA)", () => {
  it("the crossing check itself catches an X and ignores a shared end", () => {
    expect(properCross({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 0 })).toBe(true);
    expect(properCross({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
  });

  for (const [name, routes] of Object.entries(CASES)) {
    it(`no two route lines cross: ${name}`, () => {
      expect(crossings(routeLayout(snap(routes)))).toEqual([]);
    });

    it(`same layout whatever order the routes arrive in: ${name}`, () => {
      const base = routeLayout(snap(routes));
      for (const seed of [1, 7, 42, 99]) expect(routeLayout(snap(shuffled(routes, seed)))).toEqual(base);
    });
  }

  it("every node has a finite position inside the frame (incl. one route and no routes)", () => {
    const pad = { left: 40, right: 40, top: 30, bottom: 30, maxLaneGap: 200 };
    for (const routes of [...Object.values(CASES), [route("r1", 1, ["i1"])], []]) {
      const l = routeLayout(snap(routes));
      const pos = placeNodes(l, 800, 400, pad);
      expect(pos.size).toBe(l.nodes.length);
      for (const p of pos.values()) {
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        expect(p.x).toBeGreaterThanOrEqual(40);
        expect(p.x).toBeLessThanOrEqual(760);
        expect(p.y).toBeGreaterThanOrEqual(30);
        expect(p.y).toBeLessThanOrEqual(370);
      }
    }
  });

  it("each edge connects two drawn nodes and ids are unique", () => {
    for (const routes of Object.values(CASES)) {
      const l = routeLayout(snap(routes));
      const ids = new Set(l.nodes.map((n) => n.id));
      expect(ids.size).toBe(l.nodes.length);
      for (const e of l.edges) {
        expect(ids.has(e.from)).toBe(true);
        expect(ids.has(e.to)).toBe(true);
      }
      expect(new Set(l.edges.map((e) => e.id)).size).toBe(l.edges.length);
    }
  });

  it("edgePath never emits NaN, even for a zero-length edge", () => {
    for (const bend of ["early", "late", "mid"] as const) expect(edgePath({ x: 5, y: 5 }, { x: 5, y: 5 }, bend)).not.toMatch(/NaN/);
  });
});
