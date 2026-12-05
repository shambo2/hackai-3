import type { ReactNode } from "react";
import { cn } from "./cn";
import { Skeleton } from "./Skeleton";

export interface StatProps {
  label: ReactNode;
  value?: ReactNode;
  /** e.g. "days", "USD". Rendered smaller after the value. */
  unit?: ReactNode;
  /** One-line context under the value, e.g. "2 of 3 insiders". */
  hint?: ReactNode;
  tone?: "default" | "accent" | "success" | "danger";
  size?: "md" | "lg" | "xl";
  loading?: boolean;
  /** Shown when value is undefined and not loading. */
  emptyText?: string;
  className?: string;
}

const valueSize = { md: "text-lead", lg: "text-title", xl: "text-display" };
const toneClass = {
  default: "text-ink",
  accent: "text-accent-text",
  success: "text-success",
  danger: "text-danger",
};

/** Key number. Tabular numerals so live values do not jitter. */
export function Stat({ label, value, unit, hint, tone = "default", size = "lg", loading, emptyText = "—", className }: StatProps) {
  return (
    <dl className={cn("flex min-w-0 flex-col gap-1", className)} aria-busy={loading || undefined}>
      <dt className="text-micro font-semibold uppercase tracking-[0.1em] text-ink-subtle">{label}</dt>
      <dd className={cn("tabular flex items-baseline gap-1.5 font-semibold tracking-tight", valueSize[size], toneClass[tone])}>
        {loading ? (
          <Skeleton shape="text" width="4ch" className="h-[0.85em]" />
        ) : value === undefined || value === null ? (
          <span className="text-body font-medium text-ink-subtle">{emptyText}</span>
        ) : (
          <>
            <span>{value}</span>
            {unit ? <span className="text-caption font-medium text-ink-muted">{unit}</span> : null}
          </>
        )}
      </dd>
      {hint ? <dd className="text-caption text-ink-muted">{hint}</dd> : null}
    </dl>
  );
}

/** Lays Stats out in a responsive grid. */
export function StatGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]", className)}>{children}</div>;
}
