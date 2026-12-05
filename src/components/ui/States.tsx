import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  /** Primary next step, e.g. a Button. */
  action?: ReactNode;
  size?: "sm" | "md";
  className?: string;
}

/** Empty: say what will appear here and how to get it. */
export function EmptyState({ title, description, icon = "inbox", action, size = "md", className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-line text-center",
        size === "sm" ? "gap-2 px-4 py-6" : "gap-3 px-6 py-10",
        className,
      )}
    >
      <span className="inline-flex size-12 items-center justify-center rounded-full bg-sunken text-ink-subtle">
        <Icon name={icon} size={24} />
      </span>
      <p className="text-body font-semibold text-ink text-balance">{title}</p>
      {description ? <p className="max-w-[36ch] text-caption text-ink-muted text-pretty">{description}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Retry or fallback control. */
  action?: ReactNode;
  /** Error code or request id, shown in mono. */
  code?: string;
  icon?: IconName;
  layout?: "block" | "inline";
  className?: string;
}

/** Error: what failed, what still works, what to do next. */
export function ErrorState({
  title = "Something went wrong",
  description,
  action,
  code,
  icon = "alert",
  layout = "block",
  className,
}: ErrorStateProps) {
  if (layout === "inline") {
    return (
      <div
        role="alert"
        className={cn(
          "flex items-start gap-3 rounded-md border px-3 py-2.5 text-caption",
          "border-[color-mix(in_oklab,var(--danger)_45%,transparent)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)]",
          className,
        )}
      >
        <Icon name={icon} className="mt-[0.2em] shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-ink">{title}</p>
          {description ? <p className="text-ink-muted">{description}</p> : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    );
  }
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border px-6 py-10 text-center",
        "border-[color-mix(in_oklab,var(--danger)_40%,transparent)] bg-[color-mix(in_oklab,var(--danger)_6%,transparent)]",
        className,
      )}
    >
      <span className="tint-bg inline-flex size-12 items-center justify-center rounded-full text-danger">
        <Icon name={icon} size={24} />
      </span>
      <p className="text-body font-semibold text-ink text-balance">{title}</p>
      {description ? <p className="max-w-[40ch] text-caption text-ink-muted text-pretty">{description}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
      {code ? <p className="font-mono text-micro text-ink-subtle">{code}</p> : null}
    </div>
  );
}
