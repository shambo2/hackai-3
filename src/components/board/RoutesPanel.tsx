"use client";

import { EmptyState, EvidenceChip, Icon, Skeleton, StatusPill, TieBadge, cn } from "@/components/ui";
import type { BoardSnapshot, Route } from "@/lib/api/contracts";
import { ageDays, countdown } from "@/lib/client/format";

/** Rank order, with each reroute replacement right after the route it replaced. */
export function orderRoutes(routes: readonly Route[]): Route[] {
  const byRank = [...routes].sort((a, b) => a.rank - b.rank);
  const replacements = new Map<string, Route>();
  for (const r of byRank) if (r.replacesRouteId) replacements.set(r.replacesRouteId, r);
  const out: Route[] = [];
  const placed = new Set<string>();
  const place = (r: Route) => {
    if (placed.has(r.id)) return;
    placed.add(r.id);
    out.push(r);
    const next = replacements.get(r.id);
    if (next) place(next);
  };
  for (const r of byRank) if (!r.replacesRouteId || !routes.some((x) => x.id === r.replacesRouteId)) place(r);
  for (const r of byRank) place(r);
  return out;
}

/** One plain line under a path: what is happening on it now. */
export function routeCaption(r: Route, routes: readonly Route[], now: number): string {
  const mutual = r.mutualName ?? "your contact";
  let text: string;
  switch (r.status) {
    case "pending":
      text = r.mutualName ? `Waiting for ${mutual} to pass it on` : `Waiting for ${r.insiderName}`;
      break;
    case "forwarded":
      text = `${mutual} passed it on. Waiting for ${r.insiderName}`;
      break;
    case "answered":
      text = `${r.insiderName} answered`;
      break;
    case "stalled":
      text = r.stallReason === "unsure" ? `${r.insiderName} wasn't sure` : "No answer in time";
      break;
    case "rerouted": {
      const next = routes.find((x) => x.id === r.replacedByRouteId);
      text = next ? `No answer in time. Trying ${next.insiderName} instead` : "No answer in time. Trying another path";
      break;
    }
  }
  const left = countdown(r.deadlineAt, now);
  if (left && (r.status === "pending" || r.status === "forwarded")) text += ` · next path in ${left}`;
  return text;
}

/** "Judge B via Judge A" (or just the insider for a direct tie). */
export function routeName(r: Route): string {
  return r.mutualName ? `${r.insiderName} via ${r.mutualName}` : r.insiderName;
}

/**
 * Warm paths as compact rows: status pill, who, one plain caption (wraps, never cut).
 * `detailed` adds "why this path": the tie types/weights along it and the insider's evidence.
 */
export function RoutesPanelBody({ snapshot, now, variant = "full" }: { snapshot: BoardSnapshot; now: number; variant?: "detailed" | "full" | "compact" }) {
  const detailed = variant === "detailed";
  const compact = variant === "compact";
  const all = orderRoutes(snapshot.routes);
  // Compact (beside the news): a closed path is already told in the news column.
  const routes = compact ? all.filter((r) => r.status !== "rerouted") : all;
  if (routes.length === 0) {
    if (snapshot.check.stage === "finding_insiders") return <RoutesSkeleton />;
    return (
      <EmptyState
        size="sm"
        icon="users"
        title="No warm path yet"
        description="Nobody in your network has worked with this brand yet. Try a related brand or agency."
      />
    );
  }
  // Detailed: only the best open path shows its "why" (ties and records); the others fold it away, one tap to open.
  const firstOpen = routes.find((r) => r.status === "pending" || r.status === "forwarded")?.id;
  return (
    <ol className="flex flex-col" aria-label="Warm paths, best first">
      {routes.map((r) => {
        const open = r.status === "pending" || r.status === "forwarded";
        const insider = snapshot.insiders.find((i) => i.id === r.insiderId);
        const chips = detailed && open ? (insider?.evidence ?? []).slice(0, 2) : [];
        const ties = detailed && open ? r.hops.filter((h) => h.tie) : [];
        return (
          <li
            key={r.id}
            data-status={r.status}
            className={cn("relative flex min-w-0 flex-col gap-1.5 first:pt-0 last:pb-0", compact ? "py-1.5" : "py-3.5", r.replacesRouteId && "motion-stagger")}
          >
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <StatusPill status={r.status} size="sm" live={r.status === "forwarded"} />
              <span className={cn("min-w-0 text-body font-semibold text-pretty", r.status === "rerouted" ? "text-ink-muted" : "text-ink")}>
                {routeName(r)}
              </span>
              {/* On a short screen (1280x720) the map needs the room: one line per path, the news column tells the rest. */}
              {compact ? <span className="tabular min-w-0 text-caption text-ink-muted text-pretty [@media(max-height:799px)]:sr-only">{routeCaption(r, all, now)}</span> : null}
            </div>
            {compact ? null : <p className="tabular min-w-0 text-caption text-ink-muted text-pretty">{routeCaption(r, all, now)}</p>}
            {ties.length || chips.length ? (
              <WhyFold folded={r.id !== firstOpen}>
              <div className="flex min-w-0 flex-wrap gap-2" aria-label={`Why ${r.insiderName}`}>
                {ties.map((h) => (
                  <TieBadge key={h.id} type={h.tie!} weight={h.tieWeight ?? undefined} size="sm" fit />
                ))}
                {chips.map((c) => (
                  <EvidenceChip
                    key={c.id}
                    type={c.type}
                    score={c.score}
                    detail={c.brandId === snapshot.target.id ? c.detail : `${c.brandName} · ${c.detail}`}
                    ageDays={ageDays(c.lastAt, now)}
                    size="sm"
                  />
                ))}
              </div>
              </WhyFold>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

/** Folded: a native disclosure ("Why this path"), so it works without JS and by keyboard. */
function WhyFold({ folded, children }: { folded: boolean; children: React.ReactNode }) {
  if (!folded) return <>{children}</>;
  return (
    <details className="group">
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1 rounded-full text-caption font-medium text-ink-subtle hover:text-ink [&::-webkit-details-marker]:hidden">
        Why this path
        <Icon name="chevronRight" className="shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
      </summary>
      <div className="pt-1">{children}</div>
    </details>
  );
}

export function RoutesSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Skeleton shape="pill" width="6rem" height={28} />
            <Skeleton shape="text" width="40%" />
          </div>
          <Skeleton shape="text" width="70%" />
        </div>
      ))}
    </div>
  );
}
