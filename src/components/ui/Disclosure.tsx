import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";

export interface DisclosureProps {
  /** The always-visible row; a 48px tap target. */
  summary: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

/**
 * Native <details>/<summary>: works without JS, keyboard and screen-reader ready.
 * The chevron turns from right to down when open (rotation only, skipped with reduced motion).
 */
export function Disclosure({ summary, children, defaultOpen, className }: DisclosureProps) {
  return (
    <details open={defaultOpen} className={cn("group rounded-lg border border-line bg-surface", className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 text-body font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{summary}</span>
        <Icon
          name="chevronRight"
          size={20}
          className="shrink-0 text-ink-subtle group-open:rotate-90 motion-safe:transition-transform motion-safe:duration-150"
        />
      </summary>
      <div className="border-t border-line px-4 py-3">{children}</div>
    </details>
  );
}
