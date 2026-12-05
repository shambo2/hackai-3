import { describe, expect, it } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS, DEMO_ROUTES } from "@/lib/api/demo-fixture";
import { nodeRoles, pathLinks } from "./graph-style";
import { orderRoutes, routeCaption } from "./RoutesPanel";

const full = applyEvents(null, DEMO_EVENTS)!;
const now = Date.parse("2026-12-06T15:00:00.000Z");

describe("routes panel", () => {
  it("puts a reroute replacement right after the route it replaced", () => {
    expect(orderRoutes(full.routes).map((r) => r.id)).toEqual(["rt_demo_judgeb", "rt_demo_noor", "rt_demo_dev", "rt_demo_tessa"]);
  });

  it("captions say what is happening in plain words", () => {
    const byId = (id: string) => full.routes.find((r) => r.id === id)!;
    expect(routeCaption(byId("rt_demo_noor"), full.routes, now)).toBe("No answer in time. Trying Dev Arora instead");
    expect(routeCaption(byId("rt_demo_dev"), full.routes, now)).toBe("Waiting for Owen Takahashi to pass it on");
    expect(routeCaption(byId("rt_demo_judgeb"), full.routes, now)).toBe("Judge B answered");
    const soon = { ...DEMO_ROUTES.noor, deadlineAt: "2026-12-06T15:00:30.000Z" };
    expect(routeCaption(soon, [soon], now)).toBe("Waiting for Maya Lindqvist to pass it on · next path in 0:30");
  });
});

describe("map styling", () => {
  it("colours each path link by its route, the livelier status winning", () => {
    const links = pathLinks(full.routes);
    expect(links.get("tie_001")).toMatchObject({ status: "answered", from: "cr_you", hop: 0 });
    expect(links.get("tie_009")).toMatchObject({ status: "answered", from: "cr_judge_a", hop: 1 });
    expect(links.get("tie_002")?.status).toBe("rerouted");
    expect(links.get("tie_022")?.status).toBe("pending");
    // A shared link takes the livelier status.
    const shared = [
      { ...DEMO_ROUTES.noor, status: "stalled" as const },
      { ...DEMO_ROUTES.noor, id: "x", status: "forwarded" as const },
    ];
    expect(pathLinks(shared).get("tie_002")?.status).toBe("forwarded");
  });

  it("assigns node roles", () => {
    const roles = nodeRoles(full);
    expect(roles.get("cr_you")).toBe("you");
    expect(roles.get("cr_judge_b")).toBe("insider");
    expect(roles.get("cr_judge_a")).toBe("mutual");
    expect(roles.get("br_lumen")).toBe("brand");
  });
});

describe("namedNodes", () => {
  it("names you, the brand and people on open paths; not a closed (rerouted) path", async () => {
    const { namedNodes } = await import("./graph-style");
    const names = namedNodes(full);
    expect(names.has(full.target.id)).toBe(true);
    expect(names.has("cr_you")).toBe(true);
    const noor = full.routes.find((r) => r.id === "rt_demo_noor")!;
    const insider = noor.hops[noor.hops.length - 1].id;
    expect(names.has(insider)).toBe(false);
    const dev = full.routes.find((r) => r.id === "rt_demo_dev")!;
    for (const h of dev.hops) expect(names.has(h.id)).toBe(true);
  });
});
