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

/** SSE connection state. Dot + word, never the dot alone. */
export function LiveIndicator({ state = "live", label, className }: LiveIndicatorProps) {
  const color =
    state === "live" ? "var(--accent)" : state === "offline" ? "var(--danger)" : state === "replay" ? "var(--cat-lilac)" : "var(--ink-subtle)";
  return (
    <span
      className={cn("inline-flex items-center gap-2 text-caption font-semibold uppercase tracking-[0.1em]", className)}
      style={{ color }}
      role="status"
    >
      <span
        aria-hidden
        className={cn(
          "inline-block size-2.5 rounded-full",
          state === "live" && "motion-pulse",
          state === "connecting" && "animate-pulse",
          state === "offline" && "rounded-[2px]",
        )}
        style={{ background: state === "connecting" ? "transparent" : color, border: `2px solid ${color}` }}
      />
      {label ?? copy[state]}
    </span>
  );
}
