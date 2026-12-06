"use client";

/**
 * The network map (react-force-graph-2d). Load through `GraphMapLazy` (dynamic, ssr:false).
 *
 * Built to read from the back of a room (docs/DESIGN.md, Graph view):
 * - Only the story is named: you, the brand, and the people on paths still in play. Everyone
 *   else is an unlabelled dot, named on hover.
 * - Labels are placed with collision avoidance (graph-style `placeLabels`): 16 candidate spots
 *   each, priority order, avoiding other labels, every node (with a clear gap round its ring),
 *   the lit path, other drawn edges (never lying along one) and the frame edge.
 *   Labels are drawn last, on top of everything.
 * - The camera fits the story (not the whole network) with label-sized padding, and refits
 *   whenever the panel size or the set of named people changes (one 600 ms glide; instant
 *   under reduced motion). The layout itself is computed before first paint and never moves.
 * - A wide cast in a tall panel (the brief-ready board) turns a quarter about you so it fills
 *   the panel (graph-style `bestTurn`); the turn glides with the camera, or snaps under reduced motion.
 * - The lit path draws thick in ember (answered in jade, stalled dashed grey); context recedes.
 * - graphData is a deep copy of the snapshot's nodes/links (the library mutates them), rebuilt
 *   only when the node/link arrays change. Status changes flow through refs read by the canvas
 *   accessors, so the layout never re-heats mid-demo.
 */
import ForceGraph2D, { type ForceGraphMethods, type LinkObject, type NodeObject } from "react-force-graph-2d";
import { useEffect, useMemo, useRef, useState } from "react";
import { ease, graph, motion, prefersReducedMotion } from "@/components/ui";
import type { BoardSnapshot, GraphLink, GraphNode, RouteStatus } from "@/lib/api/contracts";
import {
  bestTurn,
  fitView,
  labelPriority,
  mapLabel,
  namedNodes,
  nodeRoles,
  pathKey,
  pathLinks,
  placeLabels,
  rotate,
  type Box,
  type LabelRequest,
  type LabelSpot,
  type NodeRole,
  type PathLink,
} from "./graph-style";

type N = NodeObject<GraphNode>;
type L = LinkObject<GraphNode, GraphLink>;

/** Layout ticks computed before the first paint; the map never moves after that. */
const WARMUP_TICKS = 300;
/** Wait for a panel resize to settle before refitting (ms). */
const REFIT_SETTLE = 160;

const endId = (end: L["source"]) => (typeof end === "object" && end ? String((end as N).id) : String(end));

function edgeStyle(status: RouteStatus, closed = false) {
  const e = graph.edge;
  // Once the brief is ready nobody waits on a path that is still open: it ends quiet ("not needed"), not ember.
  if (closed && (status === "pending" || status === "forwarded"))
    return { color: e.idle.color, width: e.idle.width, alpha: e.idle.alpha, dash: e.idle.dash, glow: 0 };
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

/** The force engine is stopped, so node positions are ours to set (the quarter turn). */
function moveNode(n: N, p: { x: number; y: number }) {
  n.x = p.x;
  n.y = p.y;
}

/** Node radius in graph units: grows with zoom up to graph.node.maxScale, then holds its screen size. */
function nodeRadius(role: NodeRole, onPath: boolean, scale: number) {
  const r = graph.node.radius;
  const base = role === "you" ? r.requester : role === "insider" || role === "brand" ? r.insider : onPath ? r.person : r.context;
  return (base * Math.min(scale, graph.node.maxScale)) / scale;
}

export interface GraphMapProps {
  snapshot: BoardSnapshot;
}

export default function GraphMap({ snapshot }: GraphMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<ForceGraphMethods<N, L> | undefined>(undefined);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);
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
  const closed = snapshot.brief.ready;
  const manager = snapshot.target.kind === "manager";
  const named = useMemo(() => namedNodes(snapshot), [snapshot]);
  const namedKey = [...named].sort().join(",");
  const style = useRef({
    paths,
    roles,
    lit,
    hover,
    named,
    litAt: new Map<string, number>(),
    reduced: false,
    closed: snapshot.brief.ready,
    /** Manager check: firm names are shortened on the map (see mapLabel). */
    manager: snapshot.target.kind === "manager",
    font: "system-ui, sans-serif",
    labels: new Map<string, LabelSpot>(),
    labelKey: "",
  });
  useEffect(() => {
    const s = style.current;
    s.paths = paths;
    s.roles = roles;
    s.lit = lit;
    s.hover = hover;
    s.named = named;
    s.reduced = prefersReducedMotion();
    s.closed = closed;
    s.manager = manager;
    s.labelKey = ""; // re-place labels next frame
    // Start the draw-in for links that just joined a path (staggered by hop).
    const now = performance.now();
    for (const [id, p] of paths) {
      if (!s.litAt.has(id)) s.litAt.set(id, now + p.hop * motion.duration.path * 0.6);
    }
  }, [paths, roles, lit, hover, named, closed, manager]);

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

  const labelFor = (n: N, role: NodeRole) => mapLabel(String(n.name), role, style.current.manager);

  /**
   * Orientation: positions as laid out ("base", captured once the warm-up stops) turned by
   * `angle` about you. A turn glides over motion.duration.path; reduced motion snaps.
   */
  const turn = useRef({ base: new Map<string, { x: number; y: number }>(), angle: 0, from: 0, to: 0, start: 0, ms: 0 });
  // The library owns node positions; turning writes them through this ref, never through render state.
  const liveNodes = useRef<N[]>([]);
  useEffect(() => {
    liveNodes.current = data.nodes;
    Object.assign(turn.current, { base: new Map(), angle: 0, from: 0, to: 0 });
  }, [data]);
  const applyTurn = (now: number) => {
    const t = turn.current;
    if (t.angle === t.to) return false;
    const k = t.ms ? ease(motion.bezier.standard, Math.min(1, (now - t.start) / t.ms)) : 1;
    t.angle = k >= 1 ? t.to : t.from + (t.to - t.from) * k;
    for (const n of liveNodes.current) {
      const b = t.base.get(String(n.id));
      if (!b) continue;
      moveNode(n, rotate(b.x, b.y, t.angle));
    }
    return true;
  };

  /** Fit the camera to the story (named people) with label-sized padding; turn the map if that fills the panel better. */
  const fit = (ms: number) => {
    const fg = fgRef.current;
    if (!fg || !size) return;
    const s = style.current;
    const t = turn.current;
    if (!t.base.size) for (const n of data.nodes) if (n.x !== undefined && n.y !== undefined) t.base.set(String(n.id), { x: n.x, y: n.y });
    const measure = document.createElement("canvas").getContext("2d");
    if (measure) measure.font = `600 ${graph.label.size}px ${s.font}`;
    const placed = data.nodes.filter((n) => t.base.has(String(n.id)));
    const focus = s.named.size > 2 ? placed.filter((n) => s.named.has(String(n.id))) : placed;
    const base = focus.map((n) => {
      const role = s.roles.get(String(n.id)) ?? "context";
      const w = measure && s.named.has(String(n.id)) ? measure.measureText(labelFor(n, role)).width : 0;
      const r = graph.node.radius.requester * graph.node.maxScale;
      const b = t.base.get(String(n.id))!;
      // A label sits on one side of its node (below, above or beside), so pad by one label, not two.
      return { x: b.x, y: b.y, padX: Math.max(w / 2, r) + graph.fit.margin, padY: r + graph.label.offsetY + graph.label.size + graph.fit.margin / 3 };
    });
    const d = s.reduced || prefersReducedMotion() ? 0 : ms;
    const angle = bestTurn(base, size.w, size.h, t.to, graph.fit.minZoom, graph.fit.maxZoom, graph.fit.inset);
    if (angle !== t.to) Object.assign(t, { from: t.angle, to: angle, start: performance.now(), ms: d });
    const v = fitView(
      base.map((p) => ({ ...p, ...rotate(p.x, p.y, angle) })),
      size.w,
      size.h,
      graph.fit.minZoom,
      graph.fit.maxZoom,
      graph.fit.inset,
    );
    if (!d) applyTurn(performance.now());
    fg.centerAt(v.cx, v.cy, d);
    fg.zoom(v.k, d);
  };

  // Refit on every phase change: the panel resized (map narrows, paths step aside) or the cast
  // changed (a path stalls out, a reroute joins). Tiny height changes (a caption wrapping) do not.
  const lastFit = useRef<{ w: number; h: number; cast: string } | null>(null);
  useEffect(() => {
    if (!ready || !size) return;
    const prev = lastFit.current;
    const small = prev && prev.cast === namedKey && Math.abs(prev.w - size.w) / prev.w < 0.03 && Math.abs(prev.h - size.h) / prev.h < 0.03;
    if (small) return;
    const t = setTimeout(() => {
      lastFit.current = { ...size, cast: namedKey };
      fit(prev ? motion.duration.path : 0);
    }, prev ? REFIT_SETTLE : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fit reads refs; re-run only on size/cast
  }, [ready, size, namedKey]);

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
    return (l: L) => (!closed && paths.get(String(l.id))?.status === "forwarded" && !prefersReducedMotion() ? graph.edge.particle.count : 0);
  }, [key, paths, closed]);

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
    const st = edgeStyle(p.status, s.closed);
    const startAt = s.litAt.get(String(l.id)) ?? 0;
    const t = s.reduced ? 1 : Math.min(1, Math.max(0, (performance.now() - startAt) / motion.duration.path));
    const k = ease(motion.bezier.draw, t);
    if (k <= 0) {
      ctx.restore();
      return;
    }
    const [from, to] = endId(l.source) === p.from ? [a, b] : [b, a];
    ctx.lineCap = "round";
    // A dark casing under the lit path separates it from crossing context edges on a washed-out projector.
    ctx.globalAlpha = 1;
    ctx.strokeStyle = graph.edge.casing.color;
    ctx.lineWidth = (st.width + graph.edge.casing.extra) / scale;
    ctx.beginPath();
    ctx.moveTo(from.x!, from.y!);
    ctx.lineTo(from.x! + (to.x! - from.x!) * k, from.y! + (to.y! - from.y!) * k);
    ctx.stroke();
    ctx.globalAlpha = st.alpha;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.width / scale;
    if (st.dash) ctx.setLineDash(st.dash.map((d) => d / scale));
    if (st.glow) {
      ctx.shadowColor = st.color;
      ctx.shadowBlur = st.glow;
    }
    ctx.stroke();
    ctx.restore();
  };

  /** Before each frame: re-place labels when the view, the cast or the hover changed. */
  const layoutLabels = (ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    if (applyTurn(performance.now())) s.labelKey = "";
    const m = ctx.getTransform();
    if (!m.a || !m.d) return;
    const labelKey = `${m.a.toFixed(4)}|${Math.round(m.e)}|${Math.round(m.f)}|${ctx.canvas.width}x${ctx.canvas.height}|${s.hover}|${s.font}`;
    if (labelKey === s.labelKey) return;
    s.labelKey = labelKey;
    // Canvas pixels include devicePixelRatio; the transform already folds it in. Keep labels off the legend strip.
    const dpr = m.a / scale;
    const inset = graph.fit.inset;
    const view: Box = {
      x0: (inset.left * dpr - m.e) / m.a,
      y0: (inset.top * dpr - m.f) / m.d,
      x1: (ctx.canvas.width - inset.right * dpr - m.e) / m.a,
      y1: (ctx.canvas.height - inset.bottom * dpr - m.f) / m.d,
    };
    const size = graph.label.size / scale;
    ctx.save();
    ctx.font = `600 ${size}px ${s.font}`;
    const placed = data.nodes.filter((n) => n.x !== undefined && n.y !== undefined);
    const nodeBoxes = placed.map((n) => {
      const id = String(n.id);
      const role = s.roles.get(id) ?? "context";
      const onPath = s.lit.has(id);
      // A lit insider's ring sits outside the disc (see drawNode): count it as part of the node.
      const ring = role === "insider" && onPath ? (3 + graph.node.insiderRingWidth / 2) / scale : 0;
      const r = nodeRadius(role, onPath, scale) + ring;
      return { id, x0: n.x! - r, y0: n.y! - r, x1: n.x! + r, y1: n.y! + r };
    });
    const reqs: (LabelRequest & { p: number })[] = [];
    for (const n of placed) {
      const id = String(n.id);
      if (!s.named.has(id) && s.hover !== id) continue;
      const role = s.roles.get(id) ?? "context";
      reqs.push({
        id,
        x: n.x!,
        y: n.y!,
        r: nodeRadius(role, s.lit.has(id), scale),
        w: ctx.measureText(labelFor(n, role)).width,
        h: size,
        // The hovered name goes last so it never shoves the story's labels around.
        p: s.named.has(id) ? labelPriority(role) : 9,
      });
    }
    reqs.sort((a, b) => a.p - b.p || a.id.localeCompare(b.id));
    const segments: [number, number, number, number][] = [];
    // Edges drawn at full strength off the path (see drawLink): dotted evidence ties of lit insiders,
    // or every edge before anything is lit. Dimmed context edges sit under the label halo.
    const lines: [number, number, number, number][] = [];
    const anyLit = s.paths.size > 0;
    for (const l of data.links) {
      const a = l.source as N;
      const b = l.target as N;
      if (a.x === undefined || a.y === undefined || b.x === undefined || b.y === undefined) continue;
      if (s.paths.has(String(l.id))) segments.push([a.x, a.y, b.x, b.y]);
      else if (!anyLit || (l.kind === "evidence" && s.lit.has(endId(l.source)))) lines.push([a.x, a.y, b.x, b.y]);
    }
    s.labels = placeLabels(reqs, {
      gap: graph.label.offsetY / scale,
      view,
      nodes: nodeBoxes,
      segments,
      lines,
      clearance: graph.label.clearance / scale,
    });
    ctx.restore();
  };

  const drawNode = (n: N, ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    if (n.x === undefined || n.y === undefined) return;
    const id = String(n.id);
    const role = s.roles.get(id) ?? "context";
    const onPath = s.lit.has(id);
    const anyLit = s.lit.size > 0;
    const visible = onPath || s.named.has(id) || !anyLit || s.hover === id;
    const r = nodeRadius(role, onPath, scale);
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
    ctx.restore();
  };

  /** After each frame: every label on top of every node and edge, with a halo and, if moved away, a leader. */
  const drawLabels = (ctx: CanvasRenderingContext2D, scale: number) => {
    const s = style.current;
    const size = graph.label.size / scale;
    ctx.save();
    ctx.font = `600 ${size}px ${s.font}`;
    ctx.lineJoin = "round";
    for (const n of data.nodes) {
      const id = String(n.id);
      const spot = s.labels.get(id);
      if (!spot || n.x === undefined || n.y === undefined) continue;
      const role = s.roles.get(id) ?? "context";
      const label = labelFor(n, role);
      if (spot.leader) {
        ctx.beginPath();
        ctx.moveTo(spot.leader.x0, spot.leader.y0);
        ctx.lineTo(spot.leader.x1, spot.leader.y1);
        ctx.lineWidth = graph.label.leaderWidth / scale;
        ctx.strokeStyle = graph.label.leaderColor;
        ctx.stroke();
      }
      ctx.textAlign = spot.align;
      ctx.textBaseline = spot.baseline;
      ctx.lineWidth = graph.label.haloWidth / scale;
      ctx.strokeStyle = graph.label.haloColor;
      ctx.strokeText(label, spot.x, spot.y);
      // Stalled people keep their name in the muted ink; everyone else in full ink.
      const stalledOnly = s.named.has(id) && !s.lit.has(id) && role !== "you" && role !== "brand";
      ctx.fillStyle = stalledOnly ? graph.label.mutedColor : graph.label.color;
      ctx.fillText(label, spot.x, spot.y);
    }
    ctx.restore();
  };

  const paintArea = (n: N, color: string, ctx: CanvasRenderingContext2D, scale: number) => {
    if (n.x === undefined || n.y === undefined) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(n.x, n.y, 14 / scale, 0, 2 * Math.PI);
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
          backgroundColor={graph.canvasBackground}
          nodeCanvasObject={drawNode}
          nodeCanvasObjectMode={() => "replace"}
          nodePointerAreaPaint={paintArea}
          nodeLabel={() => ""}
          linkCanvasObject={drawLink}
          linkCanvasObjectMode={() => "replace"}
          linkDirectionalParticles={particles}
          linkDirectionalParticleWidth={graph.edge.particle.width}
          linkDirectionalParticleColor={() => graph.edge.particle.color}
          linkDirectionalParticleSpeed={graph.edge.particle.speed}
          onNodeHover={(n) => setHover(n ? String(n.id) : null)}
          enableNodeDrag={false}
          enableZoomInteraction={false}
          enablePanInteraction={false}
          autoPauseRedraw={false}
          warmupTicks={WARMUP_TICKS}
          cooldownTicks={0}
          minZoom={graph.fit.minZoom}
          maxZoom={graph.fit.maxZoom}
          onEngineStop={() => setReady(true)}
          onRenderFramePre={layoutLabels}
          onRenderFramePost={drawLabels}
        />
      ) : (
        <div className="absolute inset-0" />
      )}
    </div>
  );
}
