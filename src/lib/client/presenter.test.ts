import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presenterUnlocked, requirePresenter, resetPresenterCache } from "./presenter";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

describe("presenter gate on the client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetPresenterCache();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("asks once per page load and throws the same unauthorized error a 401 would", async () => {
    fetchMock.mockResolvedValue(json({ unlocked: false }));
    await expect(requirePresenter()).rejects.toMatchObject({ code: "unauthorized", status: 401 });
    await expect(requirePresenter()).rejects.toMatchObject({ code: "unauthorized" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/admin/session");
  });

  it("lets the call through when unlocked", async () => {
    fetchMock.mockResolvedValue(json({ unlocked: true }));
    await expect(requirePresenter()).resolves.toBeUndefined();
  });

  it("falls back to letting the real call decide when the status request fails", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(presenterUnlocked()).resolves.toBe(true);
  });
});

describe("presenter gate: only an explicit false blocks", () => {
  beforeEach(() => resetPresenterCache());
  afterEach(() => vi.unstubAllGlobals());
  it("treats an unexpected body as unknown and lets the call through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ something: "else" })));
    await expect(presenterUnlocked()).resolves.toBe(true);
  });
});
