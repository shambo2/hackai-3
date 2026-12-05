/**
 * Live board stream: initial snapshot from GET /api/checks/[id], then the SSE stream from
 * snapshot.lastEventId. Events fold through boardReducer (applyEvent ignores ids already
 * applied, so overlap after a reconnect is harmless).
 *
 * Reconnect: on any stream error the controller closes the EventSource and reopens it with
 * backoff (1, 2, 4, 8, 15 s ...) from the newest applied id (`?after=`, the same cursor as
 * Last-Event-ID). After 3 failed attempts it re-reads the snapshot, so a reset or deleted
 * check turns into a clear "not found" instead of retrying forever.
 *
 * The controller is framework-free (injected source factory, timers, fetch) so it is unit
 * tested; useBoardStream is the thin React wrapper.
 */
import { API_PATHS, parseBoardEvent, type BoardSnapshot } from "@/lib/api/contracts";
import { boardReducer, initialBoardState, type BoardAction, type BoardState } from "./board-state";

/** The slice of EventSource the controller uses. */
export interface StreamSource {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  close(): void;
}

export interface BoardStreamDeps {
  fetchSnapshot: (checkId: string, signal?: AbortSignal) => Promise<BoardSnapshot>;
  openSource: (url: string) => StreamSource;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Turn a thrown error into { code, message }. */
  describeError?: (e: unknown) => { code: string; message: string };
}

export const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000] as const;
export function backoffDelay(attempt: number): number {
  return BACKOFF_MS[Math.min(Math.max(attempt, 0), BACKOFF_MS.length - 1)];
}
/** Failed reconnects before the snapshot is re-read. */
export const RESNAPSHOT_AFTER = 3;

export class BoardStream {
  private state: BoardState = initialBoardState;
  private listeners = new Set<() => void>();
  private source: StreamSource | null = null;
  private timer: unknown = null;
  private attempts = 0;
  private stopped = false;
  private abort: AbortController | null = null;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(
    readonly checkId: string,
    private readonly deps: BoardStreamDeps,
  ) {
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  getState = (): BoardState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  dispatch(action: BoardAction): void {
    const next = boardReducer(this.state, action);
    if (next === this.state) return;
    this.state = next;
    for (const l of this.listeners) l();
  }

  start(): void {
    this.stopped = false;
    void this.loadSnapshot();
  }

  stop(): void {
    this.stopped = true;
    this.closeSource();
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.abort?.abort();
    this.abort = null;
  }

  /** Visible for tests: the cursor the next connection resumes from. */
  get cursor(): number {
    return this.state.snapshot?.lastEventId ?? 0;
  }

  private describe(e: unknown) {
    if (this.deps.describeError) return this.deps.describeError(e);
    return { code: "internal", message: "Something went wrong. Retrying." };
  }

  private async loadSnapshot(): Promise<void> {
    if (this.stopped) return;
    this.abort?.abort();
    const abort = new AbortController();
    this.abort = abort;
    try {
      const snap = await this.deps.fetchSnapshot(this.checkId, abort.signal);
      if (this.stopped || abort.signal.aborted) return;
      this.dispatch({ type: "snapshot", snapshot: snap });
      this.open();
    } catch (e) {
      if (this.stopped || abort.signal.aborted) return;
      const { code, message } = this.describe(e);
      if (code === "not_found") {
        this.dispatch({ type: "error", error: { code, message, fatal: true } });
        return;
      }
      this.dispatch({ type: "error", error: { code, message, fatal: false } });
      this.dispatch({ type: "conn", conn: "reconnecting" });
      this.schedule(() => void this.loadSnapshot());
    }
  }

  private open(): void {
    if (this.stopped) return;
    this.closeSource();
    const src = this.deps.openSource(API_PATHS.checkStream(this.checkId, this.cursor || undefined));
    this.source = src;
    src.onopen = () => {
      if (this.source !== src) return;
      this.attempts = 0;
      if (this.state.error && !this.state.error.fatal) this.dispatch({ type: "error", error: null });
      this.dispatch({ type: "conn", conn: "live" });
    };
    src.onmessage = (ev) => {
      if (this.source !== src) return;
      const event = parseBoardEvent(ev.data);
      if (event) this.dispatch({ type: "event", event });
      // A message also proves the connection is up (some proxies delay onopen).
      if (this.state.conn !== "live") {
        this.attempts = 0;
        this.dispatch({ type: "conn", conn: "live" });
      }
    };
    src.onerror = () => {
      if (this.source !== src) return;
      // Take over from the browser's own retry so the cursor is always the newest applied id.
      this.closeSource();
      this.dispatch({ type: "conn", conn: "reconnecting" });
      const resnapshot = this.attempts + 1 >= RESNAPSHOT_AFTER;
      this.schedule(() => (resnapshot ? void this.loadSnapshot() : this.open()));
    };
  }

  private schedule(fn: () => void): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    const delay = backoffDelay(this.attempts);
    this.attempts += 1;
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (!this.stopped) fn();
    }, delay);
  }

  private closeSource(): void {
    const s = this.source;
    this.source = null;
    if (s) {
      s.onopen = null;
      s.onmessage = null;
      s.onerror = null;
      s.close();
    }
  }
}
