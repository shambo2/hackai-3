import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import type { Tone } from "./tokens";

const toneColor: Record<Tone, string> = {
  neutral: "var(--ink-muted)",
  accent: "var(--accent)",
  info: "var(--info)",
  success: "var(--success)",
  danger: "var(--danger)",
};
const toneIcon: Record<Tone, IconName> = {
  neutral: "info",
  accent: "sparkle",
  info: "info",
  success: "answered",
  danger: "alert",
};

export interface ToastProps {
  title: ReactNode;
  description?: ReactNode;
  tone?: Tone;
  icon?: IconName;
  /** e.g. an "Undo" or "View" button. */
  action?: ReactNode;
  /** Pass from a client component to show a close button. */
  onDismiss?: () => void;
  className?: string;
}

/** Toast card. Render inside <ToastViewport> so it is announced. */
export function Toast({ title, description, tone = "neutral", icon, action, onDismiss, className }: ToastProps) {
  const color = toneColor[tone];
  return (
    <div
      className={cn(
        "motion-toast pointer-events-auto flex w-full items-start gap-3 rounded-lg border border-line bg-raised p-4 shadow-3",
        className,
      )}
      style={{ boxShadow: `inset 3px 0 0 0 ${color}, var(--shadow-3)` }}
    >
      <Icon name={icon ?? toneIcon[tone]} size={22} className="mt-0.5 shrink-0" style={{ color }} />
      <div className="min-w-0 flex-1">
        <p className="text-caption font-semibold text-ink">{title}</p>
        {description ? <p className="mt-0.5 text-caption text-ink-muted text-pretty">{description}</p> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-ink-subtle hover:text-ink"
        >
          <Icon name="x" />
        </button>
      ) : null}
    </div>
  );
}

export interface ToastViewportProps {
  children?: ReactNode;
  /** bottom on phones (thumb zone), top-right on the board. */
  placement?: "bottom" | "top-right";
  className?: string;
}

/** Fixed, polite live region that stacks toasts. */
export function ToastViewport({ children, placement = "bottom", className }: ToastViewportProps) {
  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed z-50 flex flex-col gap-2",
        placement === "bottom"
          ? "inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] mx-auto max-w-md"
          : "right-6 top-6 w-[26rem]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface LiveRegionProps {
  /** Text to announce. Change it to announce again. */
  message?: string;
  politeness?: "polite" | "assertive";
}

/** Visually hidden announcer for SSE updates (answer arrived, route stalled). */
export function LiveRegion({ message = "", politeness = "polite" }: LiveRegionProps) {
  return (
    <div aria-live={politeness} aria-atomic="true" role={politeness === "assertive" ? "alert" : "status"} className="sr-only">
      {message}
    </div>
  );
}
