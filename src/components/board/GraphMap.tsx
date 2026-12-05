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
import { nodeRoles, pathKey, pathLinks, type NodeRole, type PathLink } from "./graph-style";

type N = NodeObject<GraphNode>;
type L = LinkObject<GraphNode, GraphLink>;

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
  const data = useMemo(() => {
    const ns: N[] = nodes.map((n) => ({ ...n }));
    const you = ns.find((n) => n.kind === "you");
    if (you) {
      you.fx = 0;
      you.fy = 0;
    }
    return { nodes: ns, links: links.map((l) => ({ ...l })) as L[] };
  }, [nodes, links]);

  // Live styling state, read by the canvas callbacks each frame.
  const routes = snapshot.routes;
  const key = pathKey(routes);
  const paths = useMemo(() => pathLinks(routes), [routes]);
  const roles = useMemo(() => nodeRoles(snapshot), [snapshot]);
  const lit = useMemo(() => new Set(snapshot.graph.highlight.nodeIds), [snapshot.graph.highlight.nodeIds]);
  const style = useRef({ paths, roles, lit, hover, litAt: new Map<string, number>(), reduced: false, font: "system-ui, sans-serif" });
  useEffect(() => {
    const s = style.current;
    s.paths = paths;
    s.roles = roles;
    s.lit = lit;
    s.hover = hover;
    s.reduced = prefersReducedMotion();
    // Start the draw-in for links that just joined a path (staggered by hop).
    const now = performance.now();
    for (const [id, p] of paths) {
      if (!s.litAt.has(id)) s.litAt.set(id, now + p.hop * motion.duration.path * 0.6);
    }
  }, [paths, roles, lit, hover]);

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

  useEffect(() => {
    if (fitted.current) fgRef.current?.zoomToFit(300, 60);
  }, [size]);

  // Spread the layout a little; set once the graph exists, before it settles.
  const tuned = useRef<unknown>(null);
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || tuned.current === data) return;
    tuned.current = data;
    fg.d3Force("charge")?.strength?.(-240);
    fg.d3Force("link")?.distance?.(60);
    fg.d3ReheatSimulation();
  });

  // Belt and braces: fit again shortly after mount, in case onEngineStop fired before sizing.
  useEffect(() => {
    if (!size) return;
    const t = setTimeout(() => {
      fitted.current = true;
      fgRef.current?.zoomToFit(400, 60);
    }, 1800);
    return () => clearTimeout(t);
  }, [data, size]);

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
    const showLabel = onPath || role !== "context" || s.hover === id || scale >= graph.label.minZoomForContext;
    if (showLabel) {
      const size = graph.label.size / scale;
      ctx.font = `600 ${size}px ${s.font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const label = role === "you" ? `${n.name} (you)` : String(n.name);
      const y = n.y + r + graph.label.offsetY / scale;
      // Named people never fade their text; dimming uses the muted ink instead.
      if (role !== "context") ctx.globalAlpha = 1;
      ctx.lineJoin = "round";
      ctx.lineWidth = graph.label.haloWidth / scale;
      ctx.strokeStyle = graph.label.haloColor;
      ctx.strokeText(label, n.x, y);
      ctx.fillStyle = visible ? graph.label.color : graph.label.mutedColor;
      ctx.fillText(label, n.x, y);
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
          cooldownTicks={80}
          warmupTicks={40}
          minZoom={0.5}
          maxZoom={4}
          onEngineStop={() => {
            // The layout is frozen once the engine stops; fit it to the panel.
            fitted.current = true;
            fgRef.current?.zoomToFit(400, 60);
          }}
        />
      ) : (
        <div className="absolute inset-0" style={{ background: board.bg }} />
      )}
    </div>
  );
}
