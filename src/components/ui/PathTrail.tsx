import { Fragment, type CSSProperties } from "react";
import { cn } from "./cn";
import { Avatar } from "./Avatar";
import { TieBadge } from "./Chip";
import { StatusPill } from "./StatusPill";
import type { RouteStatus, TieType } from "./tokens";

export interface PathHop {
  id: string;
  name: string;
  /** Short role line: "You", "Mutual", "Insider". */
  role?: string;
  /** Tie from this hop to the next one. */
  tie?: TieType;
  tieWeight?: number;
}

export type PathOrientation = "horizontal" | "vertical" | "responsive";

export interface PathTrailProps {
  hops: PathHop[];
  status: RouteStatus;
  /** Draw the connectors in sequence (path light-up). */
  animate?: boolean;
  /** responsive (default): vertical below 768px, horizontal above. */
  orientation?: PathOrientation;
  showStatus?: boolean;
  /** e.g. "Path strength 0.42". */
  caption?: string;
  className?: string;
}

type Dash = "solid" | "dashed" | "dotted";

/**
 * Line spec per route status. Only `forwarded` glows: ember is the single
 * focal point. Pending is a thin, quiet ember (60 %). Stalled is full
 * strength grey with long dashes so the state change reads on a projector.
 */
export const pathLine: Record<RouteStatus, { color: string; dash: Dash; width: number; glow: boolean }> = {
  pending: { color: "color-mix(in oklab, var(--accent) 60%, transparent)", dash: "solid", width: 2.5, glow: false },
  forwarded: { color: "var(--accent)", dash: "solid", width: 6, glow: true },
  answered: { color: "var(--route-answered)", dash: "solid", width: 5, glow: false },
  stalled: { color: "var(--route-stalled)", dash: "dashed", width: 4, glow: false },
  rerouted: { color: "var(--route-rerouted)", dash: "dotted", width: 3, glow: false },
};

/** Dash patterns as [on, off] px, mirrored by graph.edge in tokens.ts. */
const dashPx: Record<Exclude<Dash, "solid">, [number, number]> = { dashed: [10, 8], dotted: [3, 6] };

function lineBackground(color: string, dash: Dash, dir: "90deg" | "180deg"): string {
  if (dash === "solid") return color;
  const [on, off] = dashPx[dash];
  return `repeating-linear-gradient(${dir}, ${color} 0 ${on}px, transparent ${on}px ${on + off}px)`;
}

// Class sets per orientation. Horizontal hops widen from 6.5rem to 8.5rem
// once the figure (an @container) is at least 40rem, so names fit on the
// 1920 board; the link's negative margin tracks the avatar edge (28 / 44px). "responsive" = vertical, then md: horizontal.
const k = {
  list: { v: "flex-col", h: "flex-row items-start", r: "flex-col md:flex-row md:items-start" },
  hop: {
    v: "flex-row",
    h: "w-[6.5rem] @[40rem]:w-[8.5rem] min-w-20 shrink flex-col text-center",
    r: "flex-row md:w-[6.5rem] md:@[40rem]:w-[8.5rem] md:min-w-20 md:shrink md:flex-col md:text-center",
  },
  text: {
    v: "flex-1",
    h: "w-full",
    r: "flex-1 md:w-full md:flex-none",
  },
  link: {
    v: "ml-[calc(18px-var(--lw)/2)] min-h-12 flex-row gap-3 py-1",
    h: "-mx-7 @[40rem]:-mx-11 mt-[calc(24px-var(--lw)/2)] min-w-[6rem] flex-1 flex-col gap-2",
    r:
      "ml-[calc(18px-var(--lw)/2)] min-h-12 flex-row gap-3 py-1 " +
      "md:-mx-7 md:@[40rem]:-mx-11 md:mt-[calc(24px-var(--lw)/2)] md:ml-0 md:min-h-0 md:min-w-[6rem] md:flex-1 md:flex-col md:gap-2 md:py-0",
  },
  line: {
    v: "self-stretch w-[length:var(--lw)] shrink-0 rounded-full origin-top [background:var(--bg-v)]",
    h: "w-full h-[length:var(--lw)] rounded-full origin-left [background:var(--bg-h)]",
    r:
      "self-stretch w-[length:var(--lw)] shrink-0 rounded-full origin-top [background:var(--bg-v)] " +
      "md:self-auto md:w-full md:h-[length:var(--lw)] md:origin-left md:[background:var(--bg-h)]",
  },
  // Badge stays under the line, inside the visible gap between hops, so it
  // never covers the path or meets a name. Below a 40rem container the tie
  // label truncates first (title keeps the full text); the weight never does.
  badge: {
    v: "max-w-full",
    h: "max-w-[calc(100%-3.5rem)] @[40rem]:max-w-[calc(100%-5.5rem)]",
    r: "max-w-full md:max-w-[calc(100%-3.5rem)] md:@[40rem]:max-w-[calc(100%-5.5rem)]",
  },
  motion: { v: "motion-grow-y", h: "motion-grow", r: "motion-grow-y md:motion-grow" },
} as const;

/**
 * The warm path from you to an insider, hop by hop. A forwarded route is
 * the one glowing ember line; a stalled route goes grey, 4 px, long dashes
 * (text and pill stay full strength; only avatars and line desaturate); a
 * rerouted (replaced) route fades its line and avatars and goes dotted.
 */
export function PathTrail({ hops, status, animate = true, orientation = "responsive", showStatus = true, caption, className }: PathTrailProps) {
  const line = pathLine[status];
  const o = orientation === "vertical" ? "v" : orientation === "horizontal" ? "h" : "r";
  const names = hops.map((h) => h.name).join(" to ");
  const stalled = status === "stalled";
  const replaced = status === "rerouted";
  // Decorative parts only: never fade or desaturate text.
  const decor = cn(stalled && "motion-stall", replaced && "opacity-60");
  return (
    <figure className={cn("@container min-w-0", className)} data-status={status} aria-label={`Path: ${names}. Status ${status}.`}>
      <ol className={cn("flex min-w-0", k.list[o])}>
        {hops.map((hop, i) => {
          const last = i === hops.length - 1;
          return (
            <Fragment key={hop.id}>
              <li className={cn("relative z-10 flex min-w-0 items-center gap-2.5", k.hop[o])}>
                <Avatar
                  name={hop.name}
                  seed={hop.id}
                  size={o === "v" ? "md" : "lg"}
                  className={cn(o === "r" && "max-md:size-9 max-md:text-[0.875rem]", decor)}
                  decorative
                  ring={i === 0 ? "you" : last && status === "forwarded" ? "live" : "none"}
                />
                <span className={cn("min-w-0", k.text[o])}>
                  <span className="block truncate text-caption font-semibold text-ink" title={hop.name}>
                    {hop.name}
                  </span>
                  {hop.role ? <span className="block truncate text-micro text-ink-subtle">{hop.role}</span> : null}
                </span>
              </li>
              {!last ? (
                <li
                  aria-hidden
                  className={cn("flex min-w-0 items-center", k.link[o])}
                  style={{ "--lw": `${line.width}px` } as CSSProperties}
                >
                  <span
                    data-line={line.dash}
                    className={cn(k.line[o], decor, animate && !replaced && k.motion[o])}
                    style={
                      {
                        "--i": i,
                        "--bg-h": lineBackground(line.color, line.dash, "90deg"),
                        "--bg-v": lineBackground(line.color, line.dash, "180deg"),
                        boxShadow: line.glow ? `0 0 16px 1px color-mix(in oklab, ${line.color} 50%, transparent)` : undefined,
                      } as CSSProperties
                    }
                  />
                  {hop.tie ? (
                    <span className={cn("flex min-w-0 justify-center", k.badge[o])}>
                      <TieBadge type={hop.tie} weight={hop.tieWeight} size="sm" />
                    </span>
                  ) : null}
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
      {showStatus || caption ? (
        <figcaption className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {showStatus ? <StatusPill status={status} live={status === "forwarded"} /> : null}
          {caption ? <span className="tabular min-w-0 text-caption text-ink-muted">{caption}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
