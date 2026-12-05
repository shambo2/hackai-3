import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, needsPresenterUnlock, requestJson } from "./api";

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("requestJson", () => {
  it("sends every POST as JSON, even with no body", async () => {
    const fn = mockFetch(200, { ok: true });
    await requestJson("/api/admin/session", { method: "POST", adminSecret: "s" });
    const init = (fn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["content-type"]).toBe("application/json");
    expect(init.body).toBe("{}");
    expect((init.headers as Record<string, string>)["x-admin-secret"]).toBe("s");
  });

  it("GETs carry no body or content-type", async () => {
    const fn = mockFetch(200, {});
    await requestJson("/api/checks/x");
    const init = (fn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)["content-type"]).toBeUndefined();
  });

  it("maps 401 to unauthorized (presenter must unlock /admin)", async () => {
    mockFetch(401, { error: { code: "unauthorized", message: "Admin session required." } });
    const err = await requestJson("/api/checks", { body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(needsPresenterUnlock(err)).toBe(true);
  });

  it("maps 429 to a plain rate-limit message, even without a JSON body", async () => {
    mockFetch(429, "Too Many Requests");
    const err = (await requestJson("/api/checks/x/offer", { body: { offerText: "x" } }).catch((e) => e)) as ApiRequestError;
    expect(err.code).toBe("rate_limited");
    expect(err.message).toMatch(/Wait a few seconds/);
  });

  it("keeps the server's plain conflict message and never shows a stack", async () => {
    mockFetch(409, { error: { code: "conflict", message: "That seat is taken." } });
    const e1 = (await requestJson("/api/join", { body: {} }).catch((e) => e)) as ApiRequestError;
    expect(e1.code).toBe("conflict");
    expect(e1.message).toBe("That seat is taken.");
    mockFetch(500, { error: { code: "internal", message: "TypeError: x is undefined\n    at foo" } });
    const e2 = (await requestJson("/api/x").catch((e) => e)) as ApiRequestError;
    expect(e2.message).not.toMatch(/TypeError|at foo/);
  });

  it("a dropped connection is a plain network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const err = (await requestJson("/api/x").catch((e) => e)) as ApiRequestError;
    expect(err.code).toBe("network");
    expect(err.message).toMatch(/Can't reach the server/);
  });
});
