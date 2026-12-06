import { routeStatusLabel } from "@/components/ui";
import type { RouteStatus } from "@/lib/api/contracts";
import { strokeFor } from "./graph-style";

/** A key entry: a route status, or "idle" for an open path once the brief is ready. */
export type LegendKey = Exclude<RouteStatus, "pending" | "forwarded"> | "idle";

const ORDER: readonly LegendKey[] = ["answered", "stalled", "rerouted", "idle"];
const LABEL: Record<LegendKey, string> = {
  answered: routeStatusLabel.answered,
  stalled: routeStatusLabel.stalled,
  rerouted: routeStatusLabel.rerouted,
  idle: "No answer",
};

/** Which keys the closed map needs: one per kind of line on it, open paths folded into "No answer". Exported for tests. */
export function legendKeys(statuses: readonly RouteStatus[]): LegendKey[] {
  const have = new Set<LegendKey>(statuses.map((s) => (s === "pending" || s === "forwarded" ? "idle" : s)));
  return ORDER.filter((k) => have.has(k));
}

/**
 * The map's key once the brief is ready: each sample is drawn with the map's own stroke, so the key
 * always matches the lines. Small, bottom-left; decorative for screen readers (the map summary and
 * the route list carry the same facts in words).
 */
export function MapLegend({ statuses }: { statuses: readonly RouteStatus[] }) {
  const keys = legendKeys(statuses);
  if (!keys.length) return null;
  return (
    <ul className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-caption text-ink-muted" aria-hidden>
      {keys.map((k) => {
        const st = strokeFor(k === "idle" ? "pending" : k, "hop", true);
        return (
          <li key={k} data-legend={k} className="flex items-center gap-2">
            <svg width={28} height={10} viewBox="0 0 28 10" className="shrink-0 overflow-visible">
              <line
                x1={3}
                y1={5}
                x2={25}
                y2={5}
                stroke={st.color}
                strokeOpacity={st.alpha}
                strokeWidth={Math.min(st.width, 5)}
                strokeDasharray={st.dash}
                strokeLinecap="round"
              />
            </svg>
            {LABEL[k]}
          </li>
        );
      })}
    </ul>
  );
}
