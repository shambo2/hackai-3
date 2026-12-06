import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { routeStatusColor } from "@/components/ui";
import { MapLegend, legendKeys } from "./MapLegend";
import { strokeFor } from "./graph-style";

describe("MapLegend", () => {
  it("keys every kind of line on the closed map, open paths as one quiet 'No answer'", () => {
    expect(legendKeys(["answered", "pending", "rerouted", "forwarded", "stalled"])).toEqual(["answered", "stalled", "rerouted", "idle"]);
    expect(legendKeys(["answered"])).toEqual(["answered"]);
    expect(legendKeys([])).toEqual([]);
  });

  it("draws each sample with the map's own stroke", () => {
    const out = renderToStaticMarkup(h(MapLegend, { statuses: ["answered", "pending"] }));
    expect(out).toContain("No answer");
    expect(out).toContain("Answered");
    const idle = strokeFor("pending", "hop", true);
    expect(idle).toMatchObject({ color: routeStatusColor.pending, dash: "2 7" });
    expect(out).toContain(`stroke-dasharray="${idle.dash}"`);
    expect(out).toContain(`stroke="${routeStatusColor.answered}"`);
  });

  it("renders nothing with no routes", () => {
    expect(renderToStaticMarkup(h(MapLegend, { statuses: [] }))).toBe("");
  });
});
