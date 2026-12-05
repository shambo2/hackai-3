"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { WAITING_POLL_MS } from "@/lib/api/contracts";
import { ApiRequestError, USE_FIXTURE, getCheck, plainError } from "./api";
import { loadWithRetry } from "./retry";
import { initialBoardState, type BoardState } from "./board-state";
import { FixtureSource } from "./fixture-source";
import { BoardStream, type StreamSource } from "./sse";

function openSource(url: string): StreamSource {
  if (USE_FIXTURE) return new FixtureSource(url);
  return new EventSource(url) as unknown as StreamSource;
}

function describeError(e: unknown) {
  return { code: e instanceof ApiRequestError ? e.code : "internal", message: plainError(e) };
}

const serverState = () => initialBoardState;

/** Live board for /check/[id]: snapshot, then the SSE stream with reconnect. */
export function useBoardStream(checkId: string): BoardState {
  const [stream] = useState(() => new BoardStream(checkId, { fetchSnapshot: getCheck, openSource, describeError }));
  useEffect(() => {
    stream.start();
    return () => stream.stop();
  }, [stream]);
  return useSyncExternalStore(stream.subscribe, stream.getState, serverState);
}

export interface Loadable<T> {
  data: T | null;
  error: ApiRequestError | null;
  loading: boolean;
  reload: () => void;
  setData: (d: T) => void;
}

/**
 * Load once (retrying the first load twice with backoff before showing an error), then
 * optionally poll while `pollWhile(data)` is true (waiting rooms).
 * Network hiccups during polling keep the last good data and retry quietly.
 */
export function useLoad<T>(load: () => Promise<T>, opts: { pollWhile?: (d: T) => boolean; pollMs?: number } = {}): Loadable<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiRequestError | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  const pollRef = useRef(opts.pollWhile);
  useEffect(() => {
    loadRef.current = load;
    pollRef.current = opts.pollWhile;
  });
  const pollMs = opts.pollMs ?? WAITING_POLL_MS;

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hadData = false;
    const run = async () => {
      try {
        // The first load retries quietly (a hung or dropped request must never leave a skeleton forever).
        const d = hadData ? await loadRef.current() : await loadWithRetry(() => loadRef.current(), { alive: () => alive });
        if (!alive) return;
        hadData = true;
        setData(d);
        setError(null);
        setLoading(false);
        if (pollRef.current?.(d)) timer = setTimeout(run, pollMs);
      } catch (e) {
        if (!alive) return;
        const err = e instanceof ApiRequestError ? e : new ApiRequestError("internal", plainError(e), 0);
        // While polling, a dropped request is not an error worth showing; try again.
        if (hadData && err.code !== "not_found") {
          timer = setTimeout(run, pollMs * 2);
          return;
        }
        setError(err);
        setLoading(false);
      }
    };
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [nonce, pollMs]);

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    setNonce((n) => n + 1);
  }, []);
  return { data, error, loading, reload, setData };
}

/** A clock that ticks every `ms` (countdowns, relative times). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
