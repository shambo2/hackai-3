import { cn } from "./cn";

export type LiveState = "live" | "connecting" | "offline" | "replay";

const copy: Record<LiveState, string> = {
  live: "Live",
  connecting: "Reconnecting",
  offline: "Offline",
  replay: "Replay",
};

export interface LiveIndicatorProps {
  state?: LiveState;
  /** Override the label, e.g. "Live · 3 routes". */
  label?: string;
  className?: string;
}

/**
 * SSE connection state. Dot + word, never the dot alone.
 * Use exactly one per screen (the page header), never per panel.
 */
export function LiveIndicator({ state = "live", label, className }: LiveIndicatorProps) {
  // Text uses accent-text (AA on light); the dot keeps the brighter ember.
  const text =
    state === "live" ? "var(--accent-text)" : state === "offline" ? "var(--danger)" : state === "replay" ? "var(--cat-lilac)" : "var(--ink-subtle)";
  const dot = state === "live" ? "var(--accent)" : text;
  return (
    <span
      className={cn("inline-flex items-center gap-2 text-caption font-semibold uppercase tracking-[0.1em]", className)}
      style={{ color: text }}
      role="status"
    >
      <span
        aria-hidden
        className={cn(
          "inline-block size-2.5 rounded-full",
          // motion-pulse stops under prefers-reduced-motion (animate-pulse would not).
          (state === "live" || state === "connecting") && "motion-pulse",
          state === "offline" && "rounded-[2px]",
        )}
        style={{ color: dot, background: state === "connecting" ? "transparent" : dot, border: `2px solid ${dot}` }}
      />
      {label ?? copy[state]}
    </span>
  );
}
