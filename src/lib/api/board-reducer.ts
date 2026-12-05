/**
 * Pure board reducer: fold one BoardEvent into a BoardSnapshot. CLIENT-SAFE.
 *
 * - Never mutates its input; returns a new snapshot (or the same reference when the
 *   event is ignored, so React can skip a render).
 * - Ignores events with id <= snapshot.lastEventId (reconnect overlap) and events for
 *   another check.
 * - check.created builds a fresh board, so replay can start from `null`.
 * - The server builds GET /api/checks/[id] as applyEvents(null, storedEvents), so a
 *   snapshot and "snapshot + later events" always agree.
 */
import type {
  Answer,
  BoardEvent,
  BoardEventOf,
  BoardSnapshot,
  GraphHighlight,
  Route,
  RouteStatus,
} from "./contracts";

/** Route statuses whose path is lit on the map. */
export const HIGHLIGHTED_ROUTE_STATUSES: readonly RouteStatus[] = ["pending", "forwarded", "answered"];

/** Union of the paths (node ids + tie link ids) of live/answered routes, in first-seen order. */
export function highlightFor(routes: readonly Route[]): GraphHighlight {
  const nodeIds = new Set<string>();
  const linkIds = new Set<string>();
  for (const r of routes) {
    if (!HIGHLIGHTED_ROUTE_STATUSES.includes(r.status)) continue;
    for (const h of r.hops) nodeIds.add(h.id);
    for (const l of r.linkIds) linkIds.add(l);
  }
  return { nodeIds: [...nodeIds], linkIds: [...linkIds] };
}

/** The board right after check.created. */
export function snapshotFromCreated(e: BoardEventOf<"check.created">): BoardSnapshot {
  const { check, target, graph } = e.payload;
  return {
    check,
    target,
    graph: { nodes: graph.nodes, links: graph.links, highlight: { nodeIds: [], linkIds: [] } },
    insiders: [],
    routes: [],
    answers: [],
    brief: { ready: false, items: [], droppedCount: 0, dropped: [] },
    offerFlags: [],
    aiSteps: [],
    lastEventId: e.id,
  };
}

function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

function patchRoute(routes: readonly Route[], id: string, patch: Partial<Route>): Route[] {
  return routes.map((r) => (r.id === id ? { ...r, ...patch } : r));
}

function withRoutes(s: BoardSnapshot, routes: Route[]): BoardSnapshot {
  return { ...s, routes, graph: { ...s.graph, highlight: highlightFor(routes) } };
}

function addAnswer(answers: readonly Answer[], a: Answer | null): Answer[] {
  return a ? upsert(answers, a) : answers.slice();
}

/**
 * person.renamed: swap one creator's display name everywhere the snapshot holds it, so
 * routes ranked before a judge (re)joined show the current name. The AI strip's matched-record
 * lines ("Judge B's invoice, 40 days ago", built by the server) get the new name too. Text
 * the LLM wrote (intro body, brief lines) is left as is.
 */
export function renamePerson(s: BoardSnapshot, creatorId: string, name: string): BoardSnapshot {
  const oldName =
    s.graph.nodes.find((n) => n.id === creatorId && n.kind !== "brand")?.name ?? s.insiders.find((i) => i.id === creatorId)?.name;
  const prefix = oldName && oldName !== name ? `${oldName}'s ` : null;
  const aiSteps = prefix
    ? s.aiSteps.map((st) =>
        st.details.some((d) => d.text.startsWith(prefix))
          ? { ...st, details: st.details.map((d) => (d.text.startsWith(prefix) ? { ...d, text: `${name}'s ${d.text.slice(prefix.length)}`.slice(0, 200) } : d)) }
          : st,
      )
    : s.aiSteps;
  const routes = s.routes.map((r) =>
    r.insiderId === creatorId || r.mutualId === creatorId || r.hops.some((h) => h.id === creatorId)
      ? {
          ...r,
          insiderName: r.insiderId === creatorId ? name : r.insiderName,
          mutualName: r.mutualId === creatorId ? name : r.mutualName,
          hops: r.hops.map((h) => (h.id === creatorId ? { ...h, name } : h)),
        }
      : r,
  );
  const mutualOf = new Map(s.routes.map((r) => [r.id, r.mutualId]));
  const answers = s.answers.map((a) => {
    const isAuthor = a.insiderId === creatorId;
    const isVia = a.viaName !== null && a.routeId !== null && mutualOf.get(a.routeId) === creatorId;
    return isAuthor || isVia ? { ...a, insiderName: isAuthor ? name : a.insiderName, viaName: isVia ? name : a.viaName } : a;
  });
  return {
    ...s,
    check: s.check.requester.id === creatorId ? { ...s.check, requester: { ...s.check.requester, name } } : s.check,
    graph: { ...s.graph, nodes: s.graph.nodes.map((n) => (n.id === creatorId && n.kind !== "brand" ? { ...n, name } : n)) },
    insiders: s.insiders.map((i) => (i.id === creatorId ? { ...i, name } : i)),
    routes,
    answers,
    aiSteps,
  };
}

export function applyEvent(snapshot: BoardSnapshot, event: BoardEvent): BoardSnapshot;
export function applyEvent(snapshot: BoardSnapshot | null, event: BoardEvent): BoardSnapshot | null;
export function applyEvent(snapshot: BoardSnapshot | null, event: BoardEvent): BoardSnapshot | null {
  if (event.type === "check.created") {
    if (snapshot && (snapshot.check.id !== event.checkId || event.id <= snapshot.lastEventId)) return snapshot;
    return snapshotFromCreated(event);
  }
  if (!snapshot) return null;
  if (event.checkId !== snapshot.check.id || event.id <= snapshot.lastEventId) return snapshot;

  const s: BoardSnapshot = { ...snapshot, lastEventId: event.id };

  switch (event.type) {
    case "check.status":
      return { ...s, check: { ...s.check, status: event.payload.status, stage: event.payload.stage } };

    case "insider.found":
      return { ...s, insiders: upsert(s.insiders, event.payload.insider) };

    case "route.ranked":
      return withRoutes(s, upsert(s.routes, event.payload.route));

    case "route.forwarded":
      return withRoutes(
        s,
        patchRoute(s.routes, event.payload.routeId, {
          status: "forwarded",
          forwardedAt: event.ts,
          deadlineAt: event.payload.deadlineAt,
        }),
      );

    case "route.answered": {
      const next = withRoutes(
        s,
        patchRoute(s.routes, event.payload.routeId, {
          status: "answered",
          answeredAt: event.ts,
          deadlineAt: null,
        }),
      );
      return { ...next, answers: addAnswer(s.answers, event.payload.answer) };
    }

    case "route.stalled": {
      const next = withRoutes(
        s,
        patchRoute(s.routes, event.payload.routeId, {
          status: "stalled",
          stallReason: event.payload.reason,
          deadlineAt: null,
        }),
      );
      return { ...next, answers: addAnswer(s.answers, event.payload.answer) };
    }

    case "route.rerouted": {
      const { routeId, newRoute } = event.payload;
      const closed = patchRoute(s.routes, routeId, { status: "rerouted", deadlineAt: null, replacedByRouteId: newRoute.id });
      return withRoutes(s, upsert(closed, { ...newRoute, replacesRouteId: newRoute.replacesRouteId ?? routeId }));
    }

    case "answer.added":
      return { ...s, answers: addAnswer(s.answers, event.payload.answer) };

    case "intro.drafted":
      return { ...s, routes: patchRoute(s.routes, event.payload.routeId, { intro: event.payload.intro }) };

    case "brief.item":
      return { ...s, brief: { ...s.brief, items: upsert(s.brief.items, event.payload.item) } };

    case "brief.ready":
      return {
        ...s,
        brief: { ...s.brief, ready: true, droppedCount: event.payload.droppedCount, dropped: event.payload.dropped ?? [] },
      };

    case "offer.submitted":
      return { ...s, check: { ...s.check, offerText: event.payload.offerText }, offerFlags: [] };

    case "offer.flag":
      return { ...s, offerFlags: upsert(s.offerFlags, event.payload.flag) };

    case "ai.step":
      return { ...s, aiSteps: upsert(s.aiSteps, event.payload.step).slice(-40) };

    case "tie.added":
      return { ...s, graph: { ...s.graph, links: upsert(s.graph.links, event.payload.link) } };

    case "tie.removed":
      return { ...s, graph: { ...s.graph, links: s.graph.links.filter((l) => l.id !== event.payload.linkId) } };

    case "person.renamed":
      return renamePerson(s, event.payload.creatorId, event.payload.name);

    default: {
      const never: never = event;
      void never;
      return snapshot;
    }
  }
}

/** Fold a list of events (e.g. a replay, or a Last-Event-ID catch-up batch). */
export function applyEvents(snapshot: BoardSnapshot | null, events: readonly BoardEvent[]): BoardSnapshot | null {
  return events.reduce<BoardSnapshot | null>((acc, e) => applyEvent(acc, e), snapshot);
}
