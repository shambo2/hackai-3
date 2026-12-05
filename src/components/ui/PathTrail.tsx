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
  /**
   * responsive (default): stacked when the trail itself is narrower than
   * 30rem (a container query, not the viewport), horizontal above.
   */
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

interface Drawn {
  hops: PathHop[];
  status: RouteStatus;
  animate: boolean;
}

function decorFor(status: RouteStatus) {
  // Decorative parts only (avatars, lines): never fade or desaturate text.
  return cn(status === "stalled" && "motion-stall", status === "rerouted" && "opacity-60");
}

function lineStyle(status: RouteStatus, i: number, dir: "90deg" | "180deg"): CSSProperties {
  const line = pathLine[status];
  return {
    "--i": i,
    background: lineBackground(line.color, line.dash, dir),
    boxShadow: line.glow ? `0 0 16px 1px color-mix(in oklab, ${line.color} 50%, transparent)` : undefined,
  } as CSSProperties;
}

function HopLabel({ hop, className }: { hop: PathHop; className?: string }) {
  return (
    <span className={cn("min-w-0", className)}>
      <span className="block truncate text-caption font-semibold text-ink" title={hop.name}>
        {hop.name}
      </span>
      {hop.role ? <span className="block truncate text-micro text-ink-subtle">{hop.role}</span> : null}
    </span>
  );
}

/**
 * Horizontal trail. Hops are spread with justify-between in fixed-width
 * columns (--hop). Connectors are drawn centre to centre, absolutely,
 * behind the avatars (z-10), so they never depend on how a hop shrinks.
 * Tie badges get their own row under the names, centred between the two
 * hops they join, sized to content: the label never truncates. With 3+
 * links the badges alternate between two rows so neighbours never collide.
 * Under a 26rem container the badge drops its label to icon + weight.
 */
function HorizontalTrail({ hops, status, animate }: Drawn) {
  const line = pathLine[status];
  const decor = decorFor(status);
  const links = hops.length - 1;
  const ties = hops.slice(0, -1).filter((h) => h.tie).length;
  const rows = links >= 3 ? 2 : ties > 0 ? 1 : 0;
  const at = (k: number) => `calc(var(--hop) / 2 + ${k} * (100% - var(--hop)) / ${Math.max(links, 1)})`;
  return (
    <ol
      className={cn(
        "relative flex min-w-0 justify-between",
        "[--hop:5rem] @min-[22rem]:[--hop:6.5rem] @min-[40rem]:[--hop:9.5rem]",
        rows === 2 ? "pb-[4.75rem]" : rows === 1 ? "pb-10" : undefined,
      )}
      style={{ "--lw": `${line.width}px` } as CSSProperties}
    >
      {hops.map((hop, i) => (
        <li key={hop.id} className="relative z-10 flex w-[var(--hop)] min-w-0 shrink-0 flex-col items-center gap-2.5 text-center">
          <Avatar
            name={hop.name}
            seed={hop.id}
            size="lg"
            className={decor}
            decorative
            ring={i === 0 ? "you" : i === links && status === "forwarded" ? "live" : "none"}
          />
          <HopLabel hop={hop} className="w-full" />
        </li>
      ))}
      {hops.slice(0, -1).map((hop, i) => (
        <li
          key={`line-${hop.id}`}
          aria-hidden
          className="absolute top-[calc(24px-var(--lw)/2)] z-0 h-[length:var(--lw)]"
          style={{ left: at(i), width: `calc((100% - var(--hop)) / ${links})` }}
        >
          <span
            data-line={line.dash}
            className={cn("block size-full rounded-full", decor, animate && status !== "rerouted" && "motion-grow")}
            style={lineStyle(status, i, "90deg")}
          />
        </li>
      ))}
      {hops.slice(0, -1).map((hop, i) =>
        hop.tie ? (
          <li
            key={`tie-${hop.id}`}
            className={cn("absolute z-20 -translate-x-1/2", rows === 2 && i % 2 === 0 ? "bottom-[2.25rem]" : "bottom-0")}
            style={{ left: at(i + 0.5) }}
          >
            <TieBadge type={hop.tie} weight={hop.tieWeight} size="sm" fit labelClassName="@max-[26rem]:sr-only" />
          </li>
        ) : null,
      )}
    </ol>
  );
}

/** Stacked trail for phones and narrow panels: hop, line + badge, hop. */
function VerticalTrail({ hops, status, animate }: Drawn) {
  const line = pathLine[status];
  const decor = decorFor(status);
  const last = hops.length - 1;
  return (
    <ol className="flex min-w-0 flex-col" style={{ "--lw": `${line.width}px` } as CSSProperties}>
      {hops.map((hop, i) => (
        <Fragment key={hop.id}>
          <li className="relative z-10 flex min-w-0 flex-row items-center gap-2.5">
            <Avatar
              name={hop.name}
              seed={hop.id}
              size="md"
              className={decor}
              decorative
              ring={i === 0 ? "you" : i === last && status === "forwarded" ? "live" : "none"}
            />
            <HopLabel hop={hop} className="flex-1" />
          </li>
          {i < last ? (
            <li aria-hidden={!hop.tie} className="ml-[calc(18px-var(--lw)/2)] flex min-h-12 min-w-0 flex-row items-center gap-3 py-1">
              <span
                data-line={line.dash}
                className={cn("w-[length:var(--lw)] shrink-0 self-stretch rounded-full", decor, animate && status !== "rerouted" && "motion-grow-y")}
                style={lineStyle(status, i, "180deg")}
              />
              {hop.tie ? <TieBadge type={hop.tie} weight={hop.tieWeight} size="sm" /> : null}
            </li>
          ) : null}
        </Fragment>
      ))}
    </ol>
  );
}

/**
 * The warm path from you to an insider, hop by hop. A forwarded route is
 * the one glowing ember line; a stalled route goes grey, 4 px, long dashes
 * (text and pill stay full strength; only avatars and line desaturate); a
 * rerouted (replaced) route fades its line and avatars and goes dotted.
 */
export function PathTrail({ hops, status, animate = true, orientation = "responsive", showStatus = true, caption, className }: PathTrailProps) {
  const names = hops.map((h) => h.name).join(" to ");
  const drawn = { hops, status, animate };
  return (
    <figure className={cn("@container min-w-0", className)} data-status={status} aria-label={`Path: ${names}. Status ${status}.`}>
      {orientation === "horizontal" ? (
        <HorizontalTrail {...drawn} />
      ) : orientation === "vertical" ? (
        <VerticalTrail {...drawn} />
      ) : (
        <>
          {/* display:none removes the inactive layout from the a11y tree. */}
          <div className="@min-[30rem]:hidden">
            <VerticalTrail {...drawn} />
          </div>
          <div className="hidden @min-[30rem]:block">
            <HorizontalTrail {...drawn} />
          </div>
        </>
      )}
      {showStatus || caption ? (
        <figcaption className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          {showStatus ? <StatusPill status={status} live={status === "forwarded"} /> : null}
          {caption ? <span className="tabular min-w-0 text-caption text-ink-muted">{caption}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
