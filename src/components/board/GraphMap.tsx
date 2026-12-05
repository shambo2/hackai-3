"use client";

/**
 * The network map (react-force-graph-2d). Load through `GraphMapLazy` (dynamic, ssr:false).
 *
 * - graphData is a deep copy of the snapshot's nodes/links (the library mutates them),
 *   rebuilt only when the node/link arrays change (check.created). Status changes flow
 *   through refs read by the canvas accessors, so the layout never re-heats mid-demo.
 * - Only path links are coloured; context fades to graph.focus.dimAlpha.
 * - Paths draw in hop by hop (motion.duration.path, ease draw); reduced motion draws them whole.
 */
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { useEffect, useMemo, useRef, useState } from "react";
import { board, ease, graph, motion, prefersReducedMotion } from "@/components/ui";
import type { BoardSnapshot, GraphLink, GraphNode, RouteStatus } from "@/lib/api/contracts";
import { namedNodes, nodeRoles, pathKey, pathLinks, type NodeRole, type PathLink } from "./graph-style";

type N = NodeObject<GraphNode>;
type L = LinkObject<GraphNode, GraphLink>;

/** Room around the fitted graph for labels (px). */
const FIT_PADDING = 72;
/** Layout ticks computed before the first paint; the map never moves after that. */
const WARMUP_TICKS = 300;

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface LabelSpot {
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  box: Box;
}
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
/** Area of `a` outside `v`. */
const outside = (a: Box, v: Box) => (a.x1 - a.x0) * (a.y1 - a.y0) - overlap(a, v);

const endId = (end: L["source"]) => (typeof end === "object" && end ? String((end as N).id) : String(end));

function edgeStyle(status: RouteStatus) {
  const e = graph.edge;
  switch (status) {
    case "pending":
      return { color: e.pending.color, width: e.pending.width, alpha: e.pending.alpha, dash: null, glow: 0 };
    case "forwarded":
      return { color: e.path.color, width: e.path.width, alpha: 1, dash: null, glow: e.path.glow };
    case "answered":
      return { color: e.answered.color, width: e.answered.width, alpha: 1, dash: null, glow: 0 };
    case "stalled":
      return { color: e.stalled.color, width: e.stalled.width, alpha: 1, dash: e.stalled.dash, glow: 0 };
    case "rerouted":
      return { color: e.rerouted.color, width: e.rerouted.width, alpha: e.rerouted.alpha, dash: e.rerouted.dash, glow: 0 };
  }
}

export interface GraphMapProps {
  snapshot: BoardSnapshot;
}

export default function GraphMap({ snapshot }: GraphMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const fitted = useRef(false);
  const [hover, setHover] = useState<string | null>(null);

  // Deep copy: react-force-graph mutates nodes (x, y, vx...) and links (source -> object).
  const { nodes, links } = snapshot.graph;
  // Rebuild (and re-layout) only when the set of people or ties changes, never on status changes.
  const shape = `${nodes.map((n) => n.id).join(",")}|${links.map((l) => l.id).join(",")}`;
  const [stable, setStable] = useState({ shape, nodes, links });
  if (stable.shape !== shape) setStable({ shape, nodes, links });
  const data = useMemo(() => {
    const ns: N[] = stable.nodes.map((n) => ({ ...n }));
    const you = ns.find((n) => n.kind === "you");
    if (you) {
      you.fx = 0;
      you.fy = 0;
    }
    return { nodes: ns, links: stable.links.map((l) => ({ ...l })) as L[] };
  }, [stable]);

  // Live styling state, read by the canvas callbacks each frame.
  const routes = snapshot.routes;
  const key = pathKey(routes);
  const paths = useMemo(() => pathLinks(routes), [routes]);
  const roles = useMemo(() => nodeRoles(snapshot), [snapshot]);
  const lit = useMemo(() => new Set(snapshot.graph.highlight.nodeIds), [snapshot.graph.highlight.nodeIds]);
  const named = useMemo(() => namedNodes(snapshot), [snapshot]);
  const style = useRef({
    paths,
    roles,
    lit,
    hover,
    litAt: new Map<string, number>(),
    reduced: false,
    font: "system-ui, sans-serif",
    labels: new Map<string, LabelSpot>(),
    named,
  });
  useEffect(() => {
    const s = style.current;
    s.paths = paths;
    s.roles = roles;
    s.lit = lit;
    s.hover = hover;
    s.named = named;
    s.reduced = prefersReducedMotion();
    // Start the draw-in for links that just joined a path (staggered by hop).
    const now = performance.now();
    for (const [id, p] of paths) {
      if (!s.litAt.has(id)) s.litAt.set(id, now + p.hop * motion.duration.path * 0.6);
    }
  }, [paths, roles, lit, hover, named]);

  useEffect(() => {
    // next/font exposes the generated family name as a CSS variable on <html>.
    const fam = getComputedStyle(document.documentElement).getPropertyValue("--font-sans-face").trim();
    if (fam) style.current.font = `${fam}, system-ui, sans-serif`;
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((prev) => (prev && Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1 ? prev : { w: Math.floor(width), h: Math.floor(height) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The panel changes size only when the board changes phase (map narrows, paths step aside):
  // refit once, after the resize settles.
  // Small height changes (a caption wrapping in the paths list) do not refit, so the map holds still.
  const fittedSize = useRef<{ w: number; h: number } | null>(null);
  useEffect(() => {
    if (!fitted.current || !size) return;
    const prev = fittedSize.current;
    if (prev && prev.w === size.w && Math.abs(prev.h - size.h) / prev.h < 0.2) return;
    const t = setTimeout(() => {
      fittedSize.current = size;
      fgRef.current?.zoomToFit(motion.duration.path, FIT_PADDING);
    }, 120);
    return () => clearTimeout(t);
  }, [size]);

  // Spread the layout a little; set once per graph, before the (synchronous) warm-up.
  const tuned = useRef<unknown>(null);
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || tuned.current === data) return;
    tuned.current = data;
    fg.d3Force("charge")?.strength?.(-240);
    fg.d3Force("link")?.distance?.(60);
  });

  // Particles only on the in-flight (forwarded) route. The accessor identity changes with
  // the route statuses so the library rebuilds its particles without touching the layout.
  const particles = useMemo(() => {
    void key;
    return (l: L) => (paths.get(String(l.id))?.status === "forwarded" && !prefersReducedMotion() ? graph.edge.particle.count : 0);
  }, [key, paths]);

  const drawLink = (l: L, ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    const a = l.source as N;
    const b = l.target as N;
    if (a.x === undefined || a.y === undefined || b.x === undefined || b.y === undefined) return;
    const p: PathLink | undefined = s.paths.get(String(l.id));
    const anyLit = s.paths.size > 0;
    ctx.save();
    if (!p) {
      const insiderEvidence = l.kind === "evidence" && s.lit.has(endId(l.source));
      ctx.globalAlpha = insiderEvidence ? 1 : anyLit ? graph.focus.dimAlpha : 1;
      ctx.strokeStyle = insiderEvidence ? graph.node.stroke : graph.edge.context.color;
      ctx.lineWidth = (insiderEvidence ? 1.5 : graph.edge.context.width) / scale;
      if (l.kind === "evidence") ctx.setLineDash([3 / scale, 5 / scale]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const st = edgeStyle(p.status);
    const startAt = s.litAt.get(String(l.id)) ?? 0;
    const t = s.reduced ? 1 : Math.min(1, Math.max(0, (performance.now() - startAt) / motion.duration.path));
    const k = ease(motion.bezier.draw, t);
    if (k <= 0) {
      ctx.restore();
      return;
    }
    const [from, to] = endId(l.source) === p.from ? [a, b] : [b, a];
    ctx.globalAlpha = st.alpha;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width / scale;
    ctx.lineCap = "round";
    if (st.dash) ctx.setLineDash(st.dash.map((d) => d / scale));
    if (st.glow) {
      ctx.shadowColor = st.color;
      ctx.shadowBlur = st.glow;
    }
    ctx.beginPath();
    ctx.moveTo(from.x!, from.y!);
    ctx.lineTo(from.x! + (to.x! - from.x!) * k, from.y! + (to.y! - from.y!) * k);
    ctx.stroke();
    ctx.restore();
  };

  const labelFor = (n: N, role: NodeRole) => (role === "you" ? `${n.name} (you)` : String(n.name));
  // Names only for the story: you, the brand, and the people on paths still in play.
  // Everyone else (a closed path, a related brand) is named on hover, so labels never pile up.
  const showsLabel = (id: string, scale: number) =>
    style.current.named.has(id) || style.current.hover === id || scale >= graph.label.minZoomForContext;

  /** Before each frame: put every visible label where it collides least (below, above, right, left). */
  const placeLabels = (ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    const m = ctx.getTransform();
    if (!m.a || !m.d) return;
    const view = { x0: -m.e / m.a, y0: -m.f / m.d, x1: (ctx.canvas.width - m.e) / m.a, y1: (ctx.canvas.height - m.f) / m.d };
    const size = graph.label.size / scale;
    const gap = graph.label.offsetY / scale;
    ctx.save();
    ctx.font = `600 ${size}px ${s.font}`;
    const items = data.nodes
      .filter((n) => n.x !== undefined && n.y !== undefined)
      .map((n) => {
        const id = String(n.id);
        const role = s.roles.get(id) ?? "context";
        const onPath = s.lit.has(id);
        return { n, id, role, onPath, r: radius(role, onPath) };
      });
    const obstacles: Box[] = items.map(({ n, r }) => ({ x0: n.x! - r, y0: n.y! - r, x1: n.x! + r, y1: n.y! + r }));
    // Candidate spots per label: below, above, right, left (preferred in that order).
    const cands: { id: string; spots: LabelSpot[] }[] = [];
    for (const it of items) {
      if (!showsLabel(it.id, scale)) continue;
      const w = ctx.measureText(labelFor(it.n, it.role)).width;
      const { x, y } = it.n as { x: number; y: number };
      const d = it.r + gap;
      cands.push({
        id: it.id,
        spots: [
          { x, y: y + d, align: "center", baseline: "top", box: { x0: x - w / 2, y0: y + d, x1: x + w / 2, y1: y + d + size } },
          { x, y: y - d, align: "center", baseline: "bottom", box: { x0: x - w / 2, y0: y - d - size, x1: x + w / 2, y1: y - d } },
          { x: x + d, y, align: "left", baseline: "middle", box: { x0: x + d, y0: y - size / 2, x1: x + d + w, y1: y + size / 2 } },
          { x: x - d, y, align: "right", baseline: "middle", box: { x0: x - d - w, y0: y - size / 2, x1: x - d, y1: y + size / 2 } },
        ],
      });
    }
    // Greedy rounds: each label moves to its cheapest spot given every other label's current spot.
    const pick = cands.map(() => 0);
    const tiny = size * size * 0.01; // a slight preference for the earlier spot
    for (let round = 0; round < 4; round++) {
      let moved = false;
      cands.forEach((c, i) => {
        let best = pick[i];
        let bestCost = Infinity;
        c.spots.forEach((spot, k) => {
          let cost = outside(spot.box, view) * 4 + k * tiny;
          for (const o of obstacles) cost += overlap(spot.box, o);
          cands.forEach((other, j) => {
            if (j !== i) cost += overlap(spot.box, other.spots[pick[j]].box);
          });
          if (cost < bestCost) {
            best = k;
            bestCost = cost;
          }
        });
        if (best !== pick[i]) {
          pick[i] = best;
          moved = true;
        }
      });
      if (!moved) break;
    }
    const labels = new Map<string, LabelSpot>(cands.map((c, i) => [c.id, c.spots[pick[i]]]));
    ctx.restore();
    s.labels = labels;
  };

  const radius = (role: NodeRole, onPath: boolean) => {
    const r = graph.node.radius;
    if (role === "you") return r.requester;
    if (role === "insider" || role === "brand") return r.insider;
    return onPath ? r.person : r.context;
  };

  const drawNode = (n: N, ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    if (n.x === undefined || n.y === undefined) return;
    const id = String(n.id);
    const role = s.roles.get(id) ?? "context";
    const onPath = s.lit.has(id);
    const anyLit = s.lit.size > 0;
    const isTarget = n.kind === "brand" && id === snapshot.target.id;
    const visible = onPath || role === "you" || isTarget || !anyLit || s.hover === id;
    const r = radius(role, onPath);
    ctx.save();
    ctx.globalAlpha = visible ? 1 : graph.focus.dimAlpha;
    ctx.beginPath();
    if (role === "brand") {
      const h = r * 0.9;
      ctx.roundRect(n.x - h, n.y - h, h * 2, h * 2, h * 0.35);
    } else {
      ctx.arc(n.x, n.y, r, 0, 2 * Math.PI);
    }
    ctx.fillStyle = role === "you" ? graph.node.requesterFill : graph.node.fill;
    ctx.fill();
    ctx.lineWidth = graph.node.strokeWidth / scale;
    ctx.strokeStyle = graph.node.stroke;
    ctx.stroke();
    if (role === "insider" && onPath) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + 3 / scale, 0, 2 * Math.PI);
      ctx.lineWidth = graph.node.insiderRingWidth / scale;
      ctx.strokeStyle = graph.node.insiderRing;
      ctx.stroke();
    }
    if (s.hover === id) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, r + 6 / scale, 0, 2 * Math.PI);
      ctx.lineWidth = 1.5 / scale;
      ctx.strokeStyle = graph.focus.hoverRing;
      ctx.stroke();
    }
    // Everyone on any route keeps a name (a stalled path stays readable, in the muted colour).
    if (showsLabel(id, scale)) {
      const size = graph.label.size / scale;
      ctx.font = `600 ${size}px ${s.font}`;
      const spot = s.labels.get(id);
      ctx.textAlign = spot?.align ?? "center";
      ctx.textBaseline = spot?.baseline ?? "top";
      const label = labelFor(n, role);
      const lx = spot?.x ?? n.x;
      const ly = spot?.y ?? n.y + r + graph.label.offsetY / scale;
      // Named people never fade their text; dimming uses the muted ink instead.
      if (role !== "context") ctx.globalAlpha = 1;
      ctx.lineJoin = "round";
      ctx.lineWidth = graph.label.haloWidth / scale;
      ctx.strokeStyle = graph.label.haloColor;
      ctx.strokeText(label, lx, ly);
      ctx.fillStyle = visible ? graph.label.color : graph.label.mutedColor;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  };

  const paintArea = (n: N, color: string, ctx: CanvasRenderingContext2D, scale: number) => {
    if (n.x === undefined || n.y === undefined) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(n.x, n.y, Math.max(14 / scale, 8), 0, 2 * Math.PI);
    ctx.fill();
  };

  return (
    <div ref={wrapRef} className="absolute inset-0" aria-hidden>
      {size ? (
        <ForceGraph2D<GraphNode, GraphLink>
          ref={fgRef}
          width={size.w}
          height={size.h}
          graphData={data}
          backgroundColor={graph.background}
          nodeCanvasObject={drawNode}
          nodeCanvasObjectMode={() => "replace"}
          nodePointerAreaPaint={paintArea}
          linkCanvasObject={drawLink}
          linkCanvasObjectMode={() => "replace"}
          linkDirectionalParticles={particles}
          linkDirectionalParticleWidth={graph.edge.particle.width}
          linkDirectionalParticleColor={() => graph.edge.particle.color}
          linkDirectionalParticleSpeed={graph.edge.particle.speed}
          onNodeHover={(n) => setHover(n ? String(n.id) : null)}
          enableNodeDrag={false}
          autoPauseRedraw={false}
          warmupTicks={WARMUP_TICKS}
          cooldownTicks={0}
          minZoom={0.5}
          maxZoom={4}
          onEngineStop={() => {
            // The layout is computed before the first paint and frozen; fit it once, without animation.
            if (fitted.current) return;
            fitted.current = true;
            fittedSize.current = size;
            fgRef.current?.zoomToFit(0, FIT_PADDING);
          }}
          onRenderFramePre={placeLabels}
        />
      ) : (
        <div className="absolute inset-0" style={{ background: board.bg }} />
      )}
    </div>
  );
}
