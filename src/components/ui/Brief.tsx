import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { CitationMark, type CitationSource } from "./CitationMark";
import { StatusPill } from "./StatusPill";
import { Skeleton } from "./Skeleton";
import { briefKindLabel, type BriefKind, type ClaimStatus } from "./tokens";

const kindStyle: Record<BriefKind, { color: string; icon: IconName }> = {
  ask_for: { color: "var(--success)", icon: "check" },
  avoid: { color: "var(--danger)", icon: "x" },
  contact: { color: "var(--info)", icon: "users" },
  // Not ember: ember is reserved for the one live thing on screen.
  opener: { color: "var(--cat-lilac)", icon: "quote" },
  red_flag: { color: "var(--danger)", icon: "flag" },
};

export interface BriefItemProps {
  kind: BriefKind;
  children: ReactNode;
  /**
   * Every brief line cites at least one answer/evidence id (F9). Typed as a
   * non-empty tuple; an empty array at runtime renders nothing.
   */
  citations: readonly [CitationSource, ...CitationSource[]];
  /** Position in the list; drives the stagger delay. */
  index?: number;
  /** Animate in (stagger) when the brief first appears. */
  animate?: boolean;
  /** Global source number per citation (matches a Sources list); defaults to 1..n per line. */
  citationNumbers?: readonly (number | string)[];
  className?: string;
}

/** One talking point with visible citations. */
export function BriefItem({ kind, children, citations, index = 0, animate = true, citationNumbers, className }: BriefItemProps) {
  // F9: never show an uncited brief line, even if untyped data slips through.
  if (!Array.isArray(citations) || citations.length === 0) return null;
  const k = kindStyle[kind];
  return (
    <li
      className={cn("grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 py-3", animate && "motion-stagger", className)}
      style={{ ["--i" as string]: index }}
    >
      <span
        className="tint-bg mt-0.5 inline-flex size-8 items-center justify-center rounded-sm"
        style={{ color: k.color }}
        aria-hidden
      >
        <Icon name={k.icon} />
      </span>
      <div className="min-w-0">
        <p className="text-micro font-semibold uppercase tracking-[0.1em]" style={{ color: k.color }}>
          {briefKindLabel[kind]}
        </p>
        <p className={cn("mt-0.5 text-ink text-pretty", kind === "opener" ? "font-serif text-lead leading-snug" : "text-body")}>
          {children}
          {citations.map((c, i) => (
            <CitationMark key={c.id} source={c} index={citationNumbers?.[i] ?? i + 1} />
          ))}
        </p>
      </div>
    </li>
  );
}

export function BriefItemSkeleton() {
  return (
    <li aria-hidden className="grid grid-cols-[auto_1fr] gap-3 py-3">
      <Skeleton width={32} height={32} />
      <span className="flex flex-col gap-2 pt-1">
        <Skeleton shape="text" width="18%" />
        <Skeleton shape="text" width="92%" />
        <Skeleton shape="text" width="60%" />
      </span>
    </li>
  );
}

export interface FlagRowProps {
  /** The claim lifted from the pasted offer. */
  claim: ReactNode;
  status: ClaimStatus;
  /** Why: what the insiders or public facts say. */
  reason?: ReactNode;
  citations?: CitationSource[];
  index?: number;
  animate?: boolean;
  /** Global source number per citation; defaults to 1..n per row. */
  citationNumbers?: readonly (number | string)[];
  className?: string;
}

/** One checked claim in the red-flags panel. */
export function FlagRow({ claim, status, reason, citations = [], index = 0, animate = true, citationNumbers, className }: FlagRowProps) {
  const bar = `var(--claim-${status})`;
  return (
    <li
      className={cn(
        "grid gap-2 rounded-md py-3 pl-4 pr-3 sm:grid-cols-[1fr_auto] sm:items-start sm:gap-4",
        // Tinted row: halve nested tints (pill, citations) so stacked washes keep AA.
        status === "contradicted" && "bg-[color-mix(in_oklab,var(--danger)_7%,transparent)] [--tint:5%]",
        animate && "motion-stagger",
        className,
      )}
      style={{ ["--i" as string]: index, boxShadow: `inset 3px 0 0 0 ${bar}` }}
    >
      <div className="min-w-0">
        <p className="text-body font-medium text-ink text-pretty">&ldquo;{claim}&rdquo;</p>
        {reason ? (
          <p className="mt-1 text-caption text-ink-muted text-pretty">
            {reason}
            {citations.map((c, i) => (
              <CitationMark key={c.id} source={c} index={citationNumbers?.[i] ?? i + 1} />
            ))}
          </p>
        ) : null}
      </div>
      <StatusPill kind="claim" status={status} className="justify-self-start" />
    </li>
  );
}
