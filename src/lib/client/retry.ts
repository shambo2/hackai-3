/** First-load retry for pages judges open from a link (/brief, /f, /a). Pure; unit-tested. */
import { ApiRequestError } from "./api";

/** Waits before retry 1 and 2. With the 10 s request timeout, the worst case is ~34 s, then a plain error. */
export const FIRST_LOAD_RETRY_MS = [1000, 3000] as const;

/** Errors worth another try: the network, a timeout, or a busy server. Not 404s or bad input. */
const RETRYABLE = new Set(["network", "internal", "unavailable", "rate_limited", "llm_unavailable"]);

export function isRetryable(e: unknown): boolean {
  if (e instanceof ApiRequestError) return RETRYABLE.has(e.code);
  return (e as { name?: string })?.name !== "AbortError";
}

export interface RetryOptions {
  delays?: readonly number[];
  wait?: (ms: number) => Promise<void>;
  /** Stop retrying once the page is gone. */
  alive?: () => boolean;
}

export async function loadWithRetry<T>(load: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const delays = opts.delays ?? FIRST_LOAD_RETRY_MS;
  const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (e) {
      if (attempt >= delays.length || !isRetryable(e) || opts.alive?.() === false) throw e;
      await wait(delays[attempt]);
      if (opts.alive?.() === false) throw e;
    }
  }
}
