import type { HTMLAttributes } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import {
  claimStatusLabel,
  routeStatusLabel,
  type ClaimStatus,
  type RouteStatus,
} from "./tokens";

const routeIcon: Record<RouteStatus, IconName> = {
  pending: "pending",
  forwarded: "forwarded",
  answered: "answered",
  stalled: "stalled",
  rerouted: "rerouted",
};
const claimIcon: Record<ClaimStatus, IconName> = {
  consistent: "check",
  contradicted: "x",
  unverified: "help",
};

type Base = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
  size?: "sm" | "md" | "lg";
  /** Override the visible label (status is still announced). */
  label?: string;
  /** Pulse the dot (use for the one route currently in flight). */
  live?: boolean;
};

export type StatusPillProps =
  | (Base & { kind?: "route"; status: RouteStatus })
  | (Base & { kind: "claim"; status: ClaimStatus });

const sizes = {
  sm: "h-7 px-2 text-micro gap-1.5",
  md: "h-8 px-2.5 text-caption gap-1.5",
  lg: "h-10 px-3.5 text-body gap-2",
};

/** Status pill: icon + label + colour. Never colour alone. */
export function StatusPill(props: StatusPillProps) {
  const { size = "md", label, live, className, style, kind = "route", status, ...rest } = props;
  const isRoute = kind === "route";
  const color = isRoute ? `var(--route-${status})` : `var(--claim-${status})`;
  const icon = isRoute ? routeIcon[status as RouteStatus] : claimIcon[status as ClaimStatus];
  const text = label ?? (isRoute ? routeStatusLabel[status as RouteStatus] : claimStatusLabel[status as ClaimStatus]);
  const stalled = isRoute && status === "stalled";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-semibold leading-none whitespace-nowrap",
        stalled ? "border-[1.5px] border-dashed border-current" : "tint-bg shadow-[inset_0_1px_0_rgb(255_255_255/0.12),inset_0_0_0_1px_color-mix(in_oklab,currentColor_22%,transparent)]",
        sizes[size],
        className,
      )}
      style={{ color, ...style }}
      data-status={status}
      {...rest}
    >
      <span className={cn("relative inline-flex rounded-full", live && "motion-pulse")}>
        <Icon name={icon} />
      </span>
      {text}
    </span>
  );
}
