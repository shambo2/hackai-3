import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import {
  evidenceLabel,
  tieLabel,
  tieStrength,
  tieStrengthLabel,
  type EvidenceType,
  type TieType,
} from "./tokens";

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  /** Any CSS colour; the chip text, icon and 9-14% tint derive from it. */
  color?: string;
  icon?: IconName;
  size?: "sm" | "md";
  variant?: "tint" | "outline";
  children: ReactNode;
  /** Never truncated (a number, a weight). The label truncates first. */
  trailing?: ReactNode;
  /** Size to content (w-max): the label never truncates. */
  fit?: boolean;
  /** Extra classes on the label span (e.g. container-query hiding). */
  labelClassName?: string;
}

/** Generic chip. Colour comes from a semantic token, never ad hoc. */
export function Chip({ color = "var(--ink-muted)", icon, size = "md", variant = "tint", className, style, children, trailing, fit, labelClassName, ...rest }: ChipProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm font-medium leading-none whitespace-nowrap",
        fit ? "w-max min-w-max" : "max-w-full",
        size === "sm" ? "h-7 px-2 text-micro" : "h-8 px-2.5 text-caption",
        variant === "tint"
          ? "tint-bg"
          : "border border-[color-mix(in_oklab,currentColor_45%,transparent)]",
        className,
      )}
      style={{ color, ...style }}
      {...rest}
    >
      {icon ? <Icon name={icon} className="shrink-0" /> : null}
      <span className={cn(fit ? "whitespace-nowrap" : "min-w-0 truncate", labelClassName)}>{children}</span>
      {trailing !== undefined && trailing !== null ? <span className="tabular shrink-0">{trailing}</span> : null}
    </span>
  );
}

const evidenceIcon: Record<EvidenceType, IconName> = {
  email: "mail",
  invoice: "invoice",
  post: "post",
  answer: "answer",
};

export interface EvidenceChipProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  type: EvidenceType;
  /** Days since the evidence (last_at). */
  ageDays?: number;
  /** Strength x recency, 0..1. Drawn as a 4-step meter. */
  score?: number;
  /** Short detail, e.g. "$1,800 · paid in 61 d". */
  detail?: ReactNode;
  /** Evidence ID (e.g. "ev_12"); rendered in mono for citations. */
  evidenceId?: string;
  size?: "sm" | "md";
}

export function formatAge(days: number): string {
  if (days < 1) return "today";
  if (days < 14) return `${Math.round(days)}d`;
  if (days < 60) return `${Math.round(days / 7)}w`;
  if (days < 365) return `${Math.round(days / 30)}mo`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, "")}y`;
}

/** Evidence chip: type (icon + label + colour), age, strength. */
export function EvidenceChip({ type, ageDays, score, detail, evidenceId, size = "md", className, ...rest }: EvidenceChipProps) {
  const steps = score === undefined ? 0 : Math.max(1, Math.min(4, Math.ceil(score * 4)));
  const label = [
    evidenceLabel[type],
    detail ? String(typeof detail === "string" ? detail : "") : "",
    ageDays !== undefined ? `${formatAge(ageDays)} ago` : "",
    score !== undefined ? `strength ${steps} of 4` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-2 rounded-sm border border-line bg-raised leading-none whitespace-nowrap",
        size === "sm" ? "h-8 pl-1 pr-2 text-micro" : "h-9 pl-1 pr-2.5 text-caption",
        className,
      )}
      title={label}
      data-evidence={type}
      {...rest}
    >
      <span
        className="tint-bg inline-flex h-[calc(100%-8px)] items-center gap-1.5 rounded-xs px-1.5 font-semibold"
        style={{ color: `var(--evidence-${type})` }}
      >
        <Icon name={evidenceIcon[type]} />
        {evidenceLabel[type]}
      </span>
      {detail ? <span className="truncate text-ink">{detail}</span> : null}
      {ageDays !== undefined ? (
        <span className="tabular text-ink-subtle">{formatAge(ageDays)}</span>
      ) : null}
      {score !== undefined ? (
        <span className="inline-flex items-end gap-[2px]" role="img" aria-label={`Strength ${steps} of 4`}>
          {[1, 2, 3, 4].map((s) => (
            <span
              key={s}
              className="w-[3px] rounded-[1px]"
              style={{
                height: `${6 + s * 3}px`,
                background: s <= steps ? `var(--evidence-${type})` : "var(--line-strong)",
                opacity: s <= steps ? 1 : 0.5,
              }}
            />
          ))}
        </span>
      ) : null}
      {evidenceId ? <span className="font-mono text-micro text-ink-subtle">{evidenceId}</span> : null}
    </span>
  );
}

const tieIcon: Record<TieType, IconName> = {
  shared_buyers: "users",
  email: "mail",
  community: "radio",
  contact: "link",
  met: "sparkle",
};

export interface TieBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  type: TieType;
  /** Tie weight 0..1, shown as a plain word: strong / medium / weak tie. */
  weight?: number;
  size?: "sm" | "md";
  /** Size to content; the label never truncates (board path trails). */
  fit?: boolean;
  /** Classes for the label span, e.g. hide it in a very narrow container. */
  labelClassName?: string;
}

/** Tie type label for path hops and the graph legend. */
export function TieBadge({ type, weight, size = "sm", fit, labelClassName, ...rest }: TieBadgeProps) {
  return (
    <Chip
      color={`var(--tie-${type.replace("_", "-")})`}
      icon={tieIcon[type]}
      size={size}
      variant="outline"
      title={weight !== undefined ? `${tieLabel[type]}, ${tieStrengthLabel[tieStrength(weight)]} (how well they know each other)` : tieLabel[type]}
      trailing={
        weight !== undefined ? (
          <>
            <span aria-hidden className={cn("mr-1.5", labelClassName)}>
              ·
            </span>
            {tieStrengthLabel[tieStrength(weight)]}
          </>
        ) : undefined
      }
      fit={fit}
      labelClassName={labelClassName}
      {...rest}
    >
      {tieLabel[type]}
    </Chip>
  );
}
