"use client";

/**
 * The route map: a fixed, left-to-right drawing of the warm paths (SVG). Load through
 * `GraphMapLazy` (client only).
 *
 * Built to read from the back of a room (docs/DESIGN.md, Graph view):
 * - Columns: you on the left, the people between by hop, the insiders, the brand on the right.
 *   One lane per route, in the order of the routes list, so route lines never cross
 *   (graph-style `routeLayout`). Only people on a route and the brand are drawn; the wider
 *   network stays off the map.
 * - Positions are computed, never simulated: nothing drifts. When a reroute adds a lane, people
 *   glide to their new rows (motion.duration.path) and the new path draws in after the glide.
 * - One colour per route status, the same as the status pills (routeStatusColor): pending grey,
 *   forwarded ember (the only glowing line, with moving dots), answered jade, stalled grey
 *   dashed, rerouted cyan dotted. Once the brief is ready an open path goes quiet.
 * - Reduced motion: no glide, no draw-in, no moving dots.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { board, graph, motion, routeStatusColor, useMediaQuery } from "@/components/ui";
import type { BoardSnapshot, RouteStatus } from "@/lib/api/contracts";
import { edgePath, mapLabel, placeNodes, routeLayout, type MapEdge, type MapNode } from "./graph-style";

/** Size scale from the panel width: 1 at a big projector map, smaller in a narrow side view. */
function scaleFor(w: number) {
  return w >= 1000 ? 1.15 : w >= 680 ? 1.05 : w >= 500 ? 0.92 : 0.82;
}

const RADIUS = { you: 18, insider: 15, mutual: 12, brand: 17 } as const;

interface Stroke {
  color: string;
  width: number;
  alpha: number;
  dash: string | undefined;
  glow: boolean;
}

function strokeFor(status: RouteStatus, kind: MapEdge["kind"], closed: boolean): Stroke {
  const open = status === "pending" || status === "forwarded";
  const s: RouteStatus | "idle" = closed && open ? "idle" : status;
  const color = s === "idle" ? routeStatusColor.pending : routeStatusColor[s];
  if (kind === "brand") {
    // The insider's record with the brand: a thin dotted line in the route's colour.
    return { color, width: 2, alpha: s === "rerouted" || s === "idle" ? 0.35 : 0.6, dash: "2 7", glow: false };
  }
  switch (s) {
    case "idle":
      return { color, width: 2.5, alpha: 0.6, dash: "2 7", glow: false };
    case "pending":
      return { color, width: 4, alpha: 0.9, dash: undefined, glow: false };
    case "forwarded":
      return { color, width: 6, alpha: 1, dash: undefined, glow: true };
    case "answered":
      return { color, width: 6, alpha: 1, dash: undefined, glow: false };
    case "stalled":
      return { color, width: 4, alpha: 1, dash: "10 8", glow: false };
    case "rerouted":
      return { color, width: 2.5, alpha: 0.6, dash: "2 8", glow: false };
  }
}

function nodeColor(n: MapNode, closed: boolean): string {
  if (!n.status) return board.lineStrong;
  if (closed && (n.status === "pending" || n.status === "forwarded")) return routeStatusColor.pending;
  return routeStatusColor[n.status];
}

/** Rough text width for the frame padding (the labels themselves are real SVG text). */
const textWidth = (s: string, size: number) => s.length * size * 0.56;

export interface GraphMapProps {
  snapshot: BoardSnapshot;
}

export default function GraphMap({ snapshot }: GraphMapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  // When the map first had a size: edges born in the first moments stagger in by hop; later ones
  // (a reroute) wait for the people to glide to their new rows, then draw in.
  const born = useRef(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!born.current) born.current = performance.now();
      setSize((prev) => (prev && Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1 ? prev : { w: Math.floor(width), h: Math.floor(height) }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => routeLayout(snapshot), [snapshot]);
  const closed = snapshot.brief.ready;
  const manager = snapshot.target.kind === "manager";

  if (!size) return <div ref={wrapRef} className="absolute inset-0" aria-hidden />;

  const k = scaleFor(size.w);
  const fs = Math.round(19 * k);
  const r = (role: MapNode["role"]) => RADIUS[role] * k;
  const labelOf = (n: MapNode) => mapLabel(n.name, n.role === "mutual" ? "mutual" : n.role, manager);
  const brandNode = layout.nodes.find((n) => n.role === "brand");
  const gap = 10 * k;
  const pos = placeNodes(layout, size.w, size.h, {
    left: Math.max(textWidth("You", fs) / 2, r("you")) + 24,
    right: Math.max(textWidth(brandNode ? labelOf(brandNode) : "", fs) / 2, r("brand")) + 24,
    // A label above (people between, the brand) and below (you, insiders): room for one line each side.
    top: r("insider") + gap + fs + 12,
    bottom: r("insider") + gap + fs + 48,
    // The calm side view (brief ready) keeps the lanes closer, with more air around the map.
    maxLaneGap: (closed ? 150 : 190) * k,
  });

  const youId = layout.nodes[0]?.id;
  // The brand's name sits clear of the insider beside it: above when a person shares the middle lane
  // (odd lane count), below when the middle is empty (even), where the nearest names are further off.
  const brandAbove = layout.lanes % 2 === 1;
  const glide = reduced ? undefined : `transform ${motion.duration.path}ms ${motion.easing.standard}`;

  return (
    <div ref={wrapRef} className="absolute inset-0" aria-hidden>
      <svg width={size.w} height={size.h} viewBox={`0 0 ${size.w} ${size.h}`} className="block overflow-visible font-sans">
        <defs>
          {/* User-space region: a straight path has a zero-height box, which would clip a box-relative filter to nothing. */}
          <filter id="map-glow" filterUnits="userSpaceOnUse" x={0} y={0} width={size.w} height={size.h}>
            <feGaussianBlur stdDeviation={5} result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <g>
          {layout.edges.map((e) => {
            const a = pos.get(e.from);
            const b = pos.get(e.to);
            if (!a || !b) return null;
            return (
              <Edge
                key={e.id}
                id={e.id}
                d={edgePath(a, b, e.kind === "brand" ? "late" : e.from === youId ? "early" : "mid")}
                stroke={strokeFor(e.status, e.kind, closed)}
                particles={!reduced && !closed && e.kind === "hop" && e.status === "forwarded"}
                hop={e.hop}
                born={born}
                reduced={reduced}
              />
            );
          })}
        </g>
        <g>
          {layout.nodes.map((n) => {
            const p = pos.get(n.id);
            if (!p) return null;
            const rad = r(n.role);
            const color = nodeColor(n, closed);
            const quiet = n.status === "rerouted";
            const above = n.role === "mutual" || (n.role === "brand" && brandAbove);
            const label = labelOf(n);
            return (
              <g
                key={n.id}
                data-node={n.id}
                style={{ transform: `translate(${p.x}px, ${p.y}px)`, transition: glide, opacity: quiet ? 0.55 : 1 }}
              >
                {n.role === "brand" ? (
                  <rect x={-rad} y={-rad} width={rad * 2} height={rad * 2} rx={rad * 0.35} fill={board.raised} stroke={board.inkMuted} strokeWidth={2} />
                ) : n.role === "you" ? (
                  <circle r={rad} fill={board.ink} stroke={board.ink} strokeWidth={2} />
                ) : (
                  <circle
                    r={rad}
                    fill={board.raised}
                    stroke={color}
                    strokeWidth={n.role === "insider" ? 3.5 : 2.5}
                    strokeDasharray={n.status === "stalled" ? "5 4" : undefined}
                    style={reduced ? undefined : { transition: `stroke ${motion.duration.stall}ms ${motion.easing.standard}` }}
                  />
                )}
                <text
                  y={above ? -(rad + gap) : rad + gap + fs * 0.8}
                  textAnchor="middle"
                  fontSize={fs}
                  fontWeight={600}
                  fill={quiet ? graph.label.mutedColor : graph.label.color}
                  stroke={graph.label.haloColor}
                  strokeWidth={5}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

interface EdgeProps {
  id: string;
  d: string;
  stroke: Stroke;
  particles: boolean;
  hop: number;
  born: React.RefObject<number>;
  reduced: boolean;
}

function Edge({ id, d, stroke, particles, hop, born, reduced }: EdgeProps) {
  const ref = useRef<SVGGElement>(null);
  // Draw in left to right (the map always reads left to right), once, when the path first appears.
  useLayoutEffect(() => {
    const el = ref.current;
    if (reduced || !el || typeof el.animate !== "function") return;
    const first = performance.now() - born.current < 400;
    const drawIn = first ? hop * motion.duration.path * 0.6 : motion.duration.path + motion.duration.rerouteDelay;
    el.animate([{ clipPath: "inset(-24px 100% -24px -24px)" }, { clipPath: "inset(-24px -24px -24px -24px)" }], {
      duration: motion.duration.path,
      delay: drawIn,
      easing: motion.easing.draw,
      fill: "backwards",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per edge, on mount
  }, []);
  const pathId = `map-edge-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const shape = reduced ? undefined : ({ d: `path("${d}")`, transition: `d ${motion.duration.path}ms ${motion.easing.standard}, stroke ${motion.duration.stall}ms ${motion.easing.standard}` } as React.CSSProperties);
  return (
    <g ref={ref}>
      {/* A dark casing under the line keeps it apart from anything behind it on a washed-out projector. */}
      <path d={d} fill="none" stroke={graph.edge.casing.color} strokeWidth={stroke.width + graph.edge.casing.extra} strokeLinecap="round" style={shape} />
      <path
        id={pathId}
        d={d}
        fill="none"
        stroke={stroke.color}
        strokeOpacity={stroke.alpha}
        strokeWidth={stroke.width}
        strokeDasharray={stroke.dash}
        strokeLinecap="round"
        filter={stroke.glow ? "url(#map-glow)" : undefined}
        style={shape}
      />
      {particles
        ? [0, 0.7].map((begin) => (
            <circle key={begin} r={graph.edge.particle.width} fill={graph.edge.particle.color}>
              <animateMotion dur="1.4s" begin={`${begin}s`} repeatCount="indefinite" rotate="auto">
                <mpath href={`#${pathId}`} />
              </animateMotion>
            </circle>
          ))
        : null}
    </g>
  );
}
