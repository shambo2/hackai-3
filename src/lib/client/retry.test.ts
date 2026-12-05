import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, REQUEST_TIMEOUT_MS, requestJson } from "./api";
import { FIRST_LOAD_RETRY_MS, loadWithRetry } from "./retry";

const err = (code: ConstructorParameters<typeof ApiRequestError>[0]) => new ApiRequestError(code, "plain", 0);

describe("loadWithRetry", () => {
  it("retries a failed first load twice with backoff, then succeeds", async () => {
    const waits: number[] = [];
    const load = vi.fn().mockRejectedValueOnce(err("network")).mockRejectedValueOnce(err("unavailable")).mockResolvedValue("ok");
    await expect(loadWithRetry(load, { wait: async (ms) => void waits.push(ms) })).resolves.toBe("ok");
    expect(load).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([...FIRST_LOAD_RETRY_MS]);
  });

  it("gives up after the retries with the last error", async () => {
    const load = vi.fn().mockRejectedValue(err("network"));
    await expect(loadWithRetry(load, { wait: async () => {} })).rejects.toMatchObject({ code: "network" });
    expect(load).toHaveBeenCalledTimes(FIRST_LOAD_RETRY_MS.length + 1);
  });

  it("does not retry not_found or once the page is gone", async () => {
    const nf = vi.fn().mockRejectedValue(err("not_found"));
    await expect(loadWithRetry(nf, { wait: async () => {} })).rejects.toMatchObject({ code: "not_found" });
    expect(nf).toHaveBeenCalledTimes(1);
    const gone = vi.fn().mockRejectedValue(err("network"));
    await expect(loadWithRetry(gone, { wait: async () => {}, alive: () => false })).rejects.toMatchObject({ code: "network" });
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe("requestJson timeout", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** A fetch that never answers until aborted. */
  function hangingFetch() {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_: string, init: RequestInit) =>
          new Promise((_r, reject) => init.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))),
      ),
    );
  }

  it("turns a hung request into a plain network error after the timeout", async () => {
    vi.useFakeTimers();
    hangingFetch();
    const p = requestJson("/api/brief/x");
    const settled = expect(p).rejects.toMatchObject({ code: "network" });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await settled;
  });

  it("a caller abort still surfaces as AbortError, not a network error", async () => {
    hangingFetch();
    const ctrl = new AbortController();
    const p = requestJson("/api/brief/x", { signal: ctrl.signal, timeoutMs: 60_000 });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });
});
