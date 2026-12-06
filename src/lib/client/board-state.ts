/**
 * Client board state: the contract snapshot (folded with applyEvent) plus connection
 * state and what the page announces. Pure and client-safe; unit-tested.
 */
import { applyEvent } from "@/lib/api/board-reducer";
import type { BoardEvent, BoardSnapshot } from "@/lib/api/contracts";

/** connecting = first load; live = stream open; reconnecting = lost, retrying; offline = gave up (fatal error). */
export type ConnState = "connecting" | "live" | "reconnecting" | "offline";

export interface BoardError {
  code: string;
  message: string;
  /** Fatal errors (unknown check) stop retrying. */
  fatal: boolean;
}

export interface BoardState {
  snapshot: BoardSnapshot | null;
  conn: ConnState;
  error: BoardError | null;
  /** Answer ids that arrived over the stream (not in the first snapshot): they get the arrival glow. */
  fresh: readonly string[];
  /** Last plain-words announcement for the polite live region. */
  announcement: string | null;
  /** A short notice for a toast (stall + reroute), with an increasing id. */
  notice: { id: number; text: string } | null;
  /** Events folded so far (for tests and the debug overlay). */
  applied: number;
  /** Route id -> server time it stalled, for stalls seen over the stream (orders the news column). */
  stalls: Readonly<Record<string, string>>;
  /** Link id -> the latest shared-buyers tie seen over the stream (F14), for the news column. */
  ties: Readonly<Record<string, TieNews>>;
}

/** A tie that arrived live: server time and the sentence the board shows. */
export interface TieNews {
  at: string;
  text: string;
}

export type BoardAction =
  | { type: "snapshot"; snapshot: BoardSnapshot }
  | { type: "event"; event: BoardEvent }
  | { type: "conn"; conn: ConnState }
  | { type: "error"; error: BoardError | null };

export const initialBoardState: BoardState = {
  snapshot: null,
  conn: "connecting",
  error: null,
  fresh: [],
  announcement: null,
  notice: null,
  applied: 0,
  stalls: {},
  ties: {},
};

/** "You and Ravi Menon share 15 buyers" -> "you and Ravi Menon share 15 buyers" (mid-sentence). */
function midSentence(label: string): string {
  const l = label.trim().replace(/\.+$/, "");
  return /^You /.test(l) ? `y${l.slice(1)}` : l;
}

function routeById(s: BoardSnapshot, id: string) {
  return s.routes.find((r) => r.id === id);
}

/** One plain sentence for screen readers (and the toast for reroutes). Null = nothing to say. */
export function describeEvent(event: BoardEvent, after: BoardSnapshot): string | null {
  switch (event.type) {
    case "route.forwarded": {
      const r = routeById(after, event.payload.routeId);
      return r ? `${r.mutualName ?? "Your contact"} forwarded your ask to ${r.insiderName}.` : null;
    }
    case "route.answered": {
      const a = event.payload.answer;
      const bits = [a.rateRange, a.daysToPayLabel ?? (a.daysToPay !== null ? `paid in ${a.daysToPay} days` : null)].filter(Boolean);
      return `${a.insiderName} answered${bits.length ? `: ${bits.join(", ")}` : ""}.`;
    }
    case "route.stalled": {
      const r = routeById(after, event.payload.routeId);
      if (!r) return null;
      return event.payload.reason === "unsure" ? `${r.insiderName} wasn't sure.` : `No answer yet from ${r.insiderName}.`;
    }
    case "route.rerouted": {
      const old = routeById(after, event.payload.routeId);
      const n = event.payload.newRoute;
      const via = n.mutualName ? ` via ${n.mutualName}` : "";
      return `${old ? `${old.insiderName}'s path stalled. ` : ""}Trying ${n.insiderName}${via}.`;
    }
    case "check.status":
      if (event.payload.stage === "writing_brief") return "Writing your brief.";
      if (event.payload.stage === "failed") return "This check stopped. Try again.";
      return null;
    case "brief.ready":
      return `Your brief is ready: ${event.payload.itemCount} talking points.`;
    case "offer.flag":
      return event.payload.flag.status === "contradicted" ? `Red flag: ${event.payload.flag.claim}.` : null;
    case "tie.added": {
      const line = midSentence(event.payload.label);
      return event.payload.change === "updated" ? `Connection updated: ${line}.` : `New connection: ${line}.`;
    }
    default:
      return null;
  }
}

export function boardReducer(state: BoardState, action: BoardAction): BoardState {
  switch (action.type) {
    case "snapshot": {
      const cur = state.snapshot;
      // A refetch never moves the board backwards (same check, older cursor).
      if (cur && cur.check.id === action.snapshot.check.id && cur.lastEventId >= action.snapshot.lastEventId) {
        return state.error ? { ...state, error: null } : state;
      }
      // A newer snapshot of the same check (polling fallback): answers it adds still glow.
      let fresh = state.fresh;
      if (cur && cur.check.id === action.snapshot.check.id) {
        const known = new Set(cur.answers.map((a) => a.id));
        const added = action.snapshot.answers.filter((a) => !known.has(a.id)).map((a) => a.id);
        if (added.length) fresh = [...fresh, ...added];
      } else if (cur) {
        return { ...state, snapshot: action.snapshot, fresh: [], stalls: {}, ties: {}, error: null };
      }
      return { ...state, snapshot: action.snapshot, fresh, error: null };
    }
    case "event": {
      const before = state.snapshot;
      const after = applyEvent(before, action.event);
      if (after === before || after === null) return state; // duplicate, stale, other check, or no board yet
      let fresh = state.fresh;
      if (before) {
        const known = new Set(before.answers.map((a) => a.id));
        const added = after.answers.filter((a) => !known.has(a.id)).map((a) => a.id);
        if (added.length) fresh = [...fresh, ...added];
      }
      const text = describeEvent(action.event, after);
      const notice =
        action.event.type === "route.rerouted" && text ? { id: (state.notice?.id ?? 0) + 1, text } : state.notice;
      let stalls = state.stalls;
      const ev = action.event;
      if ((ev.type === "route.stalled" || ev.type === "route.rerouted") && !stalls[ev.payload.routeId]) {
        stalls = { ...stalls, [ev.payload.routeId]: ev.ts };
      }
      let ties = state.ties;
      let announcement = text ?? state.announcement;
      if (ev.type === "tie.added" && text) ties = { ...ties, [ev.payload.link.id]: { at: ev.ts, text } };
      if (ev.type === "tie.removed" && ties[ev.payload.linkId]) {
        // The link left the map, so its news line goes too, and so does its live-region line
        // if nothing newer replaced it (it names the other creator). Other announcements stay.
        if (state.announcement === ties[ev.payload.linkId].text) announcement = null;
        const rest = { ...ties };
        delete rest[ev.payload.linkId];
        ties = rest;
      }
      return {
        ...state,
        snapshot: after,
        fresh,
        announcement,
        notice,
        applied: state.applied + 1,
        stalls,
        ties,
      };
    }
    case "conn":
      return state.conn === action.conn ? state : { ...state, conn: action.conn };
    case "error":
      return { ...state, error: action.error, conn: action.error?.fatal ? "offline" : state.conn };
    default:
      return state;
  }
}
