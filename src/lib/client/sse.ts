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
 * Watchdog: if neither an event nor onopen arrives for WATCHDOG_MS (heartbeats are SSE
 * comments, invisible to EventSource, so a quiet stream also trips it), the controller
 * also polls GET /api/checks/[id] every POLL_MS and folds newer snapshots in. The stream
 * stays open; the first stream message stops the polling and re-arms the watchdog. This
 * covers proxies and tunnels that buffer SSE. Polling failures show "reconnecting".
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
  /** Silence (ms) before polling starts; 0 disables the watchdog. Default WATCHDOG_MS. */
  watchdogMs?: number;
  /** Poll interval while the stream is silent. Default POLL_MS. */
  pollMs?: number;
}

export const WATCHDOG_MS = 20_000;
export const POLL_MS = 2_000;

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
  private watchdog: unknown = null;
  private pollTimer: unknown = null;
  private polling = false;
  private readonly watchdogMs: number;
  private readonly pollMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(
    readonly checkId: string,
    private readonly deps: BoardStreamDeps,
  ) {
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.watchdogMs = deps.watchdogMs ?? WATCHDOG_MS;
    this.pollMs = deps.pollMs ?? POLL_MS;
  }

  /** Visible for tests: true while the silent-stream fallback is polling. */
  get isPolling(): boolean {
    return this.polling;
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
    this.stopPolling();
    this.disarmWatchdog();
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
    this.armWatchdog();
    src.onopen = () => {
      if (this.source !== src) return;
      this.armWatchdog();
      this.attempts = 0;
      if (this.state.error && !this.state.error.fatal) this.dispatch({ type: "error", error: null });
      this.dispatch({ type: "conn", conn: "live" });
    };
    src.onmessage = (ev) => {
      if (this.source !== src) return;
      // The stream is delivering again: polling is no longer needed.
      this.stopPolling();
      this.armWatchdog();
      const event = parseBoardEvent(ev.data);
      if (event) this.dispatch({ type: "event", event, receivedAt: Date.now() });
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

  private armWatchdog(): void {
    this.disarmWatchdog();
    if (this.watchdogMs <= 0 || this.stopped) return;
    const handle = this.setTimer(() => {
      if (this.watchdog !== handle) return;
      this.watchdog = null;
      if (!this.stopped) this.startPolling();
    }, this.watchdogMs);
    this.watchdog = handle;
  }

  private disarmWatchdog(): void {
    if (this.watchdog !== null) this.clearTimer(this.watchdog);
    this.watchdog = null;
  }

  private startPolling(): void {
    if (this.polling || this.stopped) return;
    this.polling = true;
    void this.poll();
  }

  private stopPolling(): void {
    this.polling = false;
    if (this.pollTimer !== null) this.clearTimer(this.pollTimer);
    this.pollTimer = null;
  }

  private async poll(): Promise<void> {
    if (!this.polling || this.stopped) return;
    try {
      const snap = await this.deps.fetchSnapshot(this.checkId);
      if (!this.polling || this.stopped) return;
      this.dispatch({ type: "snapshot", snapshot: snap });
      this.dispatch({ type: "conn", conn: "live" });
    } catch (e) {
      if (!this.polling || this.stopped) return;
      const { code, message } = this.describe(e);
      if (code === "not_found") {
        this.stopPolling();
        this.closeSource();
        this.dispatch({ type: "error", error: { code, message, fatal: true } });
        return;
      }
      this.dispatch({ type: "conn", conn: "reconnecting" });
    }
    if (!this.polling || this.stopped) return;
    const handle = this.setTimer(() => {
      if (this.pollTimer !== handle) return;
      this.pollTimer = null;
      void this.poll();
    }, this.pollMs);
    this.pollTimer = handle;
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
