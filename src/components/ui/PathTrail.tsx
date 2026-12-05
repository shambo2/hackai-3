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

const lineStyle: Record<RouteStatus, { color: string; style: string; width: number }> = {
  pending: { color: "var(--accent)", style: "border-solid", width: 3 },
  forwarded: { color: "var(--accent)", style: "border-solid", width: 4 },
  answered: { color: "var(--route-answered)", style: "border-solid", width: 4 },
  stalled: { color: "var(--route-stalled)", style: "border-dashed", width: 3 },
  rerouted: { color: "var(--route-rerouted)", style: "border-dotted", width: 3 },
};

// Class sets per orientation. "responsive" = vertical, then md: horizontal.
const k = {
  list: { v: "flex-col", h: "flex-row items-start", r: "flex-col md:flex-row md:items-start" },
  hop: {
    v: "flex-row",
    h: "w-[6.5rem] flex-col text-center",
    r: "flex-row md:w-[6.5rem] md:flex-col md:text-center",
  },
  link: {
    v: "ml-[17px] min-h-12 flex-row gap-3 py-1",
    h: "-mx-7 mt-6 flex-1 flex-col gap-2",
    r: "ml-[17px] min-h-12 flex-row gap-3 py-1 md:-mx-7 md:mt-6 md:ml-0 md:min-h-0 md:flex-1 md:flex-col md:gap-2 md:py-0",
  },
  line: {
    v: "self-stretch border-l-[length:var(--lw)] w-0 origin-top",
    h: "w-full border-t-[length:var(--lw)] origin-left",
    r:
      "self-stretch border-l-[length:var(--lw)] w-0 origin-top " +
      "md:self-auto md:w-full md:border-l-0 md:border-t-[length:var(--lw)] md:origin-left",
  },
  motion: { v: "motion-grow-y", h: "motion-grow", r: "motion-grow-y md:motion-grow" },
} as const;

/**
 * The warm path from you to an insider, hop by hop. Live routes draw in
 * the accent; a stalled route desaturates and goes dashed; a rerouted
 * (replaced) route fades and goes dotted.
 */
export function PathTrail({ hops, status, animate = true, orientation = "responsive", showStatus = true, caption, className }: PathTrailProps) {
  const line = lineStyle[status];
  const o = orientation === "vertical" ? "v" : orientation === "horizontal" ? "h" : "r";
  const names = hops.map((h) => h.name).join(" to ");
  const glow = status === "pending" || status === "forwarded";
  return (
    <figure
      className={cn("min-w-0", status === "stalled" && "motion-stall", status === "rerouted" && "opacity-60", className)}
      aria-label={`Path: ${names}. Status ${status}.`}
    >
      <ol className={cn("flex min-w-0", k.list[o])}>
        {hops.map((hop, i) => {
          const last = i === hops.length - 1;
          return (
            <Fragment key={hop.id}>
              <li className={cn("relative z-10 flex shrink-0 items-center gap-2.5", k.hop[o])}>
                <Avatar
                  name={hop.name}
                  seed={hop.id}
                  size={o === "v" ? "md" : "lg"}
                  className={o === "r" ? "max-md:size-9 max-md:text-[0.875rem]" : undefined}
                  decorative
                  ring={i === 0 ? "you" : last && status !== "stalled" && status !== "rerouted" ? "live" : "none"}
                />
                <span className="min-w-0">
                  <span className="block max-w-full truncate text-caption font-semibold text-ink">{hop.name}</span>
                  {hop.role ? <span className="block text-micro text-ink-subtle">{hop.role}</span> : null}
                </span>
              </li>
              {!last ? (
                <li aria-hidden className={cn("flex min-w-0 items-center", k.link[o])}>
                  <span
                    className={cn(k.line[o], line.style, animate && status !== "rerouted" && k.motion[o])}
                    style={
                      {
                        "--i": i,
                        "--lw": `${line.width}px`,
                        borderColor: line.color,
                        boxShadow: glow ? `0 0 14px 0 color-mix(in oklab, ${line.color} 45%, transparent)` : undefined,
                      } as CSSProperties
                    }
                  />
                  {hop.tie ? <TieBadge type={hop.tie} weight={hop.tieWeight} size="sm" /> : null}
                </li>
              ) : null}
            </Fragment>
          );
        })}
      </ol>
      {showStatus || caption ? (
        <figcaption className="mt-3 flex flex-wrap items-center gap-3">
          {showStatus ? <StatusPill status={status} live={status === "forwarded"} /> : null}
          {caption ? <span className="tabular text-caption text-ink-muted">{caption}</span> : null}
        </figcaption>
      ) : null}
    </figure>
  );
}
