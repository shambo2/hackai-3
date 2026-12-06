import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS, DEMO_ROUTES } from "@/lib/api/demo-fixture";
import type { BoardSnapshot, Route } from "@/lib/api/contracts";
import { edgePath, mapLabel, placeNodes, routeLayout } from "./graph-style";

const full = applyEvents(null, DEMO_EVENTS)!;
const withRoutes = (routes: Route[]): BoardSnapshot => ({ ...full, routes });

describe("mapLabel", () => {
  it("shortens a firm's name on a manager check only", () => {
    expect(mapLabel("Brightline Creator Management", "brand", true)).toBe("Brightline");
    expect(mapLabel("Starpath Talent Group", "brand", true)).toBe("Starpath");
    expect(mapLabel("Harbor & Vine Management", "brand", true)).toBe("Harbor & Vine");
    // Never empty: a one-word name stays.
    expect(mapLabel("Management", "brand", true)).toBe("Management");
    // People keep their names; brand checks (Lumen) are unchanged.
    expect(mapLabel("Leah Ferreira", "insider", true)).toBe("Leah Ferreira");
    expect(mapLabel("Lumen Skincare", "brand", false)).toBe("Lumen Skincare");
    expect(mapLabel("Glow Agency", "brand", false)).toBe("Glow Agency");
    expect(mapLabel("Riley Moreau", "you", false)).toBe("You");
  });
});

describe("routeLayout", () => {
  it("puts you left, the people between by hop, insiders before the brand, the brand right", () => {
    const l = routeLayout(full);
    const byId = new Map(l.nodes.map((n) => [n.id, n]));
    expect(l.cols).toBe(4);
    expect(byId.get("cr_you")).toMatchObject({ col: 0, role: "you", name: "You" });
    expect(byId.get("cr_judge_a")).toMatchObject({ col: 1, role: "mutual" });
    expect(byId.get("cr_judge_b")).toMatchObject({ col: 2, role: "insider", status: "answered" });
    expect(byId.get(full.target.id)).toMatchObject({ col: 3, role: "brand" });
  });

  it("draws only people on a route and the brand (no background network)", () => {
    const l = routeLayout(full);
    const onRoutes = new Set(full.routes.flatMap((r) => r.hops.map((h) => h.id)));
    expect(l.nodes.length).toBe(onRoutes.size + 1);
    expect(full.graph.nodes.length).toBeGreaterThan(l.nodes.length);
  });

  it("gives each route its own lane, in the routes list order, so lines never cross", () => {
    const l = routeLayout(full);
    expect(l.lanes).toBe(4);
    const lane = (id: string) => l.nodes.find((n) => n.id === id)!.lane;
    // judgeb, noor, dev (replaces noor, right after it), tessa
    expect([lane("cr_judge_b"), lane("cr_01"), lane("cr_04"), lane("cr_02")]).toEqual([0, 1, 2, 3]);
    // You and the brand sit in the middle.
    expect(lane("cr_you")).toBe(1.5);
    expect(lane(full.target.id)).toBe(1.5);
    // Every hop edge between two people stays on its lane: no line crosses another.
    for (const e of l.edges) {
      const a = l.nodes.find((n) => n.id === e.from)!;
      const b = l.nodes.find((n) => n.id === e.to)!;
      if (a.role !== "you" && b.role !== "brand") expect(a.lane).toBe(b.lane);
    }
  });

  it("colours each edge by its route and draws live paths last", () => {
    const l = routeLayout(full);
    const edge = (id: string) => l.edges.find((e) => e.id === id)!;
    expect(edge("tie_001").status).toBe("answered");
    expect(edge("tie_002").status).toBe("rerouted");
    expect(edge("brand:cr_judge_b")).toMatchObject({ kind: "brand", from: "cr_judge_b", to: full.target.id });
    const order = l.edges.map((e) => e.status);
    expect(order.indexOf("rerouted")).toBeLessThan(order.lastIndexOf("answered"));
  });

  it("keeps a person shared by two routes between their lanes, with the routes side by side", () => {
    const shared: Route = { ...DEMO_ROUTES.tessa, id: "rt_x", rank: 5, hops: [DEMO_ROUTES.tessa.hops[0], DEMO_ROUTES.judgeB.hops[1], { ...DEMO_ROUTES.tessa.hops[2], linkId: null }] };
    const l = routeLayout(withRoutes([DEMO_ROUTES.judgeB, DEMO_ROUTES.noor, shared]));
    const lane = (id: string) => l.nodes.find((n) => n.id === id)!.lane;
    // The shared route moves up next to Judge B's, so Judge A sits between the two lanes.
    expect(lane("cr_judge_b")).toBe(0);
    expect(lane("cr_02")).toBe(1);
    expect(lane("cr_01")).toBe(2);
    expect(lane("cr_judge_a")).toBe(0.5);
  });

  it("handles a direct tie and no routes", () => {
    const direct: Route = { ...DEMO_ROUTES.judgeB, hops: [DEMO_ROUTES.judgeB.hops[0], { ...DEMO_ROUTES.judgeB.hops[2] }], mutualId: null, mutualName: null };
    const l = routeLayout(withRoutes([direct]));
    expect(l.cols).toBe(3);
    expect(l.nodes.map((n) => n.col)).toEqual([0, 1, 2]);
    const none = routeLayout(withRoutes([]));
    expect(none.nodes.map((n) => n.role)).toEqual(["you", "brand"]);
    expect(none.edges).toEqual([]);
  });

  it("is deterministic", () => {
    expect(routeLayout(full)).toEqual(routeLayout(full));
  });
});

describe("placeNodes", () => {
  const pad = { left: 50, right: 100, top: 40, bottom: 60, maxLaneGap: 1000 };
  it("spreads columns across the frame and lanes evenly, centred", () => {
    const l = routeLayout(full);
    const p = placeNodes(l, 1050, 400, pad);
    expect(p.get("cr_you")).toEqual({ x: 50, y: 40 + 1.5 * 100 });
    expect(p.get(full.target.id)!.x).toBe(950);
    expect(p.get("cr_judge_b")).toEqual({ x: 50 + 2 * 300, y: 40 });
    expect(p.get("cr_02")!.y).toBe(340);
  });
  it("caps the lane gap and centres the cast in a tall frame", () => {
    const l = routeLayout(full);
    const p = placeNodes(l, 1050, 1000, { ...pad, maxLaneGap: 100 });
    // 900 px of room, 300 used: 300 px above and below.
    expect(p.get("cr_judge_b")!.y).toBe(40 + 300);
    expect(p.get("cr_02")!.y).toBe(40 + 300 + 300);
  });
});

describe("edgePath", () => {
  it("is an even S by default (flat control points make a straight line on one lane)", () => {
    expect(edgePath({ x: 0, y: 10 }, { x: 100, y: 10 })).toBe("M 0 10 C 50 10 50 10 100 10");
    expect(edgePath({ x: 0, y: 0 }, { x: 100, y: 50 })).toBe("M 0 0 C 50 0 50 50 100 50");
  });
  it("bends early from you and late into the brand, flat at the person's end", () => {
    expect(edgePath({ x: 0, y: 0 }, { x: 100, y: 50 }, "early")).toBe("M 0 0 C 30 0 30 50 62 50 L 100 50");
    expect(edgePath({ x: 0, y: 0 }, { x: 100, y: 50 }, "late")).toBe("M 0 0 L 38 0 C 70 0 70 50 100 50");
  });
});
