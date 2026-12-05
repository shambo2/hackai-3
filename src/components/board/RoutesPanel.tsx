"use client";

import { EmptyState, EvidenceChip, PathTrail, Skeleton, StatusPill, cn } from "@/components/ui";
import type { BoardSnapshot, Route } from "@/lib/api/contracts";
import { ageDays, countdown, hopRole } from "@/lib/client/format";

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

export function RoutesPanelBody({ snapshot, now }: { snapshot: BoardSnapshot; now: number }) {
  const routes = orderRoutes(snapshot.routes);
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
  return (
    <ol className="flex flex-col divide-y divide-line" aria-label="Warm paths, best first">
      {routes.map((r) => {
        const closed = r.status === "rerouted";
        if (closed) {
          // A replaced route collapses to one line: the hand-off, not the detail.
          return (
            <li key={r.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-3">
              <StatusPill status="rerouted" size="sm" />
              <span className="min-w-0 truncate text-caption text-ink-muted" title={routeCaption(r, routes, now)}>
                {r.insiderName}
                {r.mutualName ? ` via ${r.mutualName}` : ""} · {routeCaption(r, routes, now)}
              </span>
            </li>
          );
        }
        const insider = snapshot.insiders.find((i) => i.id === r.insiderId);
        const chips = (insider?.evidence ?? []).slice(0, 2);
        return (
          <li key={r.id} className={cn("flex min-w-0 flex-col gap-3 py-4 first:pt-0", r.replacesRouteId && "motion-stagger")}>
            <PathTrail
              hops={r.hops.map((h) => ({
                id: h.id,
                name: h.name,
                role: hopRole(h.role),
                tie: h.tie ?? undefined,
                tieWeight: h.tieWeight ?? undefined,
              }))}
              status={r.status}
              caption={routeCaption(r, routes, now)}
            />
            {chips.length && (r.status === "pending" || r.status === "forwarded") ? (
              <div className="flex min-w-0 flex-wrap gap-2" aria-label={`Why ${r.insiderName}`}>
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
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function RoutesSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-6">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <Skeleton shape="circle" width={36} height={36} />
            <Skeleton shape="text" width="30%" />
            <Skeleton shape="circle" width={36} height={36} />
            <Skeleton shape="text" width="30%" />
            <Skeleton shape="circle" width={36} height={36} />
          </div>
          <Skeleton shape="pill" width="9rem" height={28} />
        </div>
      ))}
    </div>
  );
}
