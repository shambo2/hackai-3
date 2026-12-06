import { describe, expect, it } from "vitest";
import { fitView, labelPriority, mapLabel, overlap, placeLabels, segmentHitsBox, segmentInBox, type Box, type LabelRequest } from "./graph-style";

const view: Box = { x0: -500, y0: -500, x1: 500, y1: 500 };
const disc = (id: string, x: number, y: number, r = 10) => ({ id, x0: x - r, y0: y - r, x1: x + r, y1: y + r });

describe("segmentHitsBox", () => {
  const b = { x0: 0, y0: 0, x1: 10, y1: 10 };
  it("detects crossing, containment and misses", () => {
    expect(segmentHitsBox(-5, 5, 15, 5, b)).toBe(true);
    expect(segmentHitsBox(2, 2, 3, 3, b)).toBe(true);
    expect(segmentHitsBox(-5, -5, -1, 20, b)).toBe(false);
    expect(segmentHitsBox(20, 0, 20, 10, b)).toBe(false);
  });
});

describe("segmentInBox", () => {
  const b = { x0: 0, y0: 0, x1: 100, y1: 20 };
  it("measures how much of an edge a label covers: long when lying along, short when crossing", () => {
    expect(segmentInBox(-50, 10, 150, 10, b)).toBeCloseTo(100);
    expect(segmentInBox(50, -50, 50, 70, b)).toBeCloseTo(20);
    expect(segmentInBox(-50, 40, 150, 40, b)).toBe(0);
  });
});

describe("placeLabels", () => {
  it("puts a lone label under its node", () => {
    const out = placeLabels([{ id: "a", x: 0, y: 0, r: 10, w: 80, h: 18 }], { gap: 8, view, nodes: [disc("a", 0, 0)], segments: [] });
    const s = out.get("a")!;
    expect(s.align).toBe("center");
    expect(s.baseline).toBe("top");
    expect(s.box.y0).toBe(18);
    expect(s.leader).toBeNull();
  });

  it("separates two labels whose nodes sit side by side (the Kofi / Riley case)", () => {
    const reqs: LabelRequest[] = [
      { id: "you", x: 0, y: 0, r: 12, w: 60, h: 18 },
      { id: "kofi", x: 40, y: 6, r: 7, w: 120, h: 18 },
    ];
    const out = placeLabels(reqs, { gap: 8, view, nodes: [disc("you", 0, 0, 12), disc("kofi", 40, 6, 7)], segments: [] });
    expect(overlap(out.get("you")!.box, out.get("kofi")!.box)).toBe(0);
  });

  it("keeps a cluster of five labels free of overlaps with each other and with every node", () => {
    const pts = [
      ["a", 0, 0],
      ["b", 30, 10],
      ["c", -25, 20],
      ["d", 10, -30],
      ["e", 45, -20],
    ] as const;
    const reqs = pts.map(([id, x, y]) => ({ id, x, y, r: 8, w: 110, h: 18 }));
    const nodes = pts.map(([id, x, y]) => disc(id, x, y, 8));
    const out = placeLabels(reqs, { gap: 8, view, nodes, segments: [] });
    const boxes = [...out.values()].map((s) => s.box);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i], boxes[j])).toBe(0);
      for (const n of nodes) expect(overlap(boxes[i], n)).toBe(0);
    }
  });

  it("flips a label inward at the frame edge", () => {
    const tight: Box = { x0: -200, y0: -200, x1: 200, y1: 30 };
    const out = placeLabels([{ id: "a", x: 0, y: 10, r: 8, w: 80, h: 18 }], { gap: 8, view: tight, nodes: [disc("a", 0, 10, 8)], segments: [] });
    expect(out.get("a")!.baseline).toBe("bottom");
  });

  it("prefers a spot off the lit path", () => {
    // A path runs straight down from the node: the label should not sit on it.
    const out = placeLabels([{ id: "a", x: 0, y: 0, r: 8, w: 80, h: 18 }], { gap: 8, view, nodes: [disc("a", 0, 0, 8)], segments: [[0, 0, 0, 300]] });
    expect(segmentHitsBox(0, 0, 0, 300, out.get("a")!.box)).toBe(false);
  });

  it("keeps a gap to a neighbour's ring (the brand label touching Judge B at 1280x720)", () => {
    // The spot below "a" (y 18..36) misses b's disc (y 37..53) by 1 unit: without clearance it stays there.
    const req = [{ id: "a", x: 0, y: 0, r: 10, w: 120, h: 18 }];
    const nodes = [disc("a", 0, 0, 10), disc("b", 0, 45, 8)];
    expect(placeLabels(req, { gap: 8, view, nodes, segments: [] }).get("a")!.baseline).toBe("top");
    const spot = placeLabels(req, { gap: 8, view, nodes, segments: [], clearance: 6 }).get("a")!;
    const b = nodes[1];
    expect(overlap(spot.box, { x0: b.x0 - 6, y0: b.y0 - 6, x1: b.x1 + 6, y1: b.y1 + 6 })).toBe(0);
  });

  it("does not lay a label along a drawn edge (Owen on the dotted evidence line)", () => {
    // A dotted line runs level through the spot below, and another runs level through the spot above.
    const req = [{ id: "a", x: 0, y: 0, r: 8, w: 120, h: 18 }];
    const lines: [number, number, number, number][] = [
      [-200, 25, 200, 25],
      [-200, -25, 200, -25],
    ];
    const spot = placeLabels(req, { gap: 8, view, nodes: [disc("a", 0, 0, 8)], segments: [], lines }).get("a")!;
    for (const [x0, y0, x1, y1] of lines) expect(segmentInBox(x0, y0, x1, y1, spot.box)).toBe(0);
  });

  it("prefers a spot an edge only crosses over one it lies along", () => {
    // Below: a level line lies along the label. Above: a steep line crosses it. Left/right and the
    // diagonals are walled off by neighbours, so the choice is between those two.
    const req = [{ id: "a", x: 0, y: 0, r: 8, w: 60, h: 18 }];
    const nodes = [disc("a", 0, 0, 8), disc("l", -50, 0, 18), disc("r", 50, 0, 18)];
    const lines: [number, number, number, number][] = [
      [-30, 25, 30, 25],
      [0, -10, 0, -60],
    ];
    const spot = placeLabels(req, { gap: 8, view, nodes, segments: [], lines }).get("a")!;
    expect(spot.baseline).toBe("bottom");
  });

  it("is deterministic", () => {
    const reqs = [
      { id: "a", x: 0, y: 0, r: 8, w: 90, h: 18 },
      { id: "b", x: 20, y: 0, r: 8, w: 90, h: 18 },
    ];
    const o = { gap: 8, view, nodes: [disc("a", 0, 0, 8), disc("b", 20, 0, 8)], segments: [] };
    expect([...placeLabels(reqs, o).values()].map((s) => s.box)).toEqual([...placeLabels(reqs, o).values()].map((s) => s.box));
  });
});

describe("fitView", () => {
  it("centres the cast and fills the frame minus padding", () => {
    const pts = [
      { x: -100, y: -50, padX: 60, padY: 40 },
      { x: 100, y: 50, padX: 60, padY: 40 },
    ];
    const v = fitView(pts, 1000, 500, 0.4, 3);
    expect(v.cx).toBe(0);
    expect(v.cy).toBe(0);
    // x: (1000 - 120) / 200 = 4.4, y: (500 - 80) / 100 = 4.2 -> clamped to 3
    expect(v.k).toBe(3);
    const wide = fitView(pts.map((p) => ({ ...p, x: p.x * 4 })), 1000, 500, 0.4, 3);
    expect(wide.k).toBeCloseTo(880 / 800);
  });

  it("keeps an inset clear (the status legend) and centres the cast in what is left", () => {
    const pts = [
      { x: -100, y: -100, padX: 0, padY: 0 },
      { x: 100, y: 100, padX: 0, padY: 0 },
    ];
    const v = fitView(pts, 400, 460, 0.1, 10, { top: 0, right: 0, bottom: 60, left: 0 });
    expect(v.k).toBeCloseTo(2);
    // Cast centre (0,0) lands at screen y = 200 (centre of the 400 px above the legend), not 230.
    expect(230 + (0 - v.cy) * v.k).toBeCloseTo(200);
  });

  it("pads each point by its own label, so one long name does not shrink the whole map", () => {
    const pts = [
      { x: -100, y: 0, padX: 150, padY: 10 },
      { x: 100, y: 0, padX: 20, padY: 10 },
    ];
    const v = fitView(pts, 600, 400, 0.1, 10);
    // 200k + 150 + 20 = 600 -> k = 2.15 (a uniform max pad would give (600 - 300) / 200 = 1.5)
    expect(v.k).toBeCloseTo(2.15);
    // Padded extent [-365, 235] centres on screen: cx = -65 / k
    expect(v.cx).toBeCloseTo(-65 / 2.15);
  });

  it("is safe for a single point and an empty cast", () => {
    expect(fitView([{ x: 5, y: 7, padX: 10, padY: 10 }], 800, 600, 0.4, 3)).toEqual({ cx: 5, cy: 7, k: 3 });
    expect(fitView([], 800, 600, 0.4, 3)).toEqual({ cx: 0, cy: 0, k: 1 });
  });
});

describe("labelPriority", () => {
  it("orders you, brand, insider, mutual, context", () => {
    const order = (["context", "mutual", "insider", "brand", "you"] as const).slice().sort((a, b) => labelPriority(a) - labelPriority(b));
    expect(order).toEqual(["you", "brand", "insider", "mutual", "context"]);
  });
});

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

describe("bestTurn", () => {
  const wide = [
    { x: -200, y: -20, padX: 60, padY: 40 },
    { x: 200, y: 20, padX: 60, padY: 40 },
    { x: 0, y: 0, padX: 60, padY: 40 },
  ];
  it("turns a wide cast a quarter in a tall panel, and keeps it in a wide one", async () => {
    const { bestTurn } = await import("./graph-style");
    expect(bestTurn(wide, 500, 900, 0, 0.1, 10)).toBeCloseTo(Math.PI / 2);
    expect(bestTurn(wide, 900, 500, 0, 0.1, 10)).toBe(0);
  });
  it("does not flip back for a marginal gain (hysteresis)", async () => {
    const { bestTurn } = await import("./graph-style");
    const square = wide.map((p) => ({ ...p, y: p.x * 0.9 }));
    expect(bestTurn(square, 700, 640, Math.PI / 2, 0.1, 10)).toBeCloseTo(Math.PI / 2);
  });
});
