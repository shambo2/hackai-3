import { describe, expect, it, vi } from "vitest";
import { assertTestKey, createTestData, makeClient, readStripeKey, TEST_DATA_PLAN } from "./stripe-test-data";

const DAY = 86_400;

describe("stripe:testdata key guard", () => {
  it("refuses anything but a test key, without echoing it", () => {
    expect(() => assertTestKey(undefined)).toThrow(/not set/);
    for (const k of ["sk_live_abcdefgh12345", "rk_live_abcdefgh12345", "pk_test_abcdefgh12345", "whatever"]) {
      let msg = "";
      try {
        assertTestKey(k);
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg).toMatch(/Refusing to run/);
      expect(msg).not.toContain(k);
    }
    expect(() => assertTestKey("sk_test_abcdefgh12345")).not.toThrow();
    expect(() => assertTestKey("rk_test_abcdefgh12345")).not.toThrow();
  });

  it("reads the shell env first, then .env.local", () => {
    expect(readStripeKey({ STRIPE_SECRET_KEY: "sk_test_fromshell000" }, "STRIPE_SECRET_KEY=sk_test_fromfile0000")).toBe("sk_test_fromshell000");
    expect(readStripeKey({}, "A=1\r\nSTRIPE_SECRET_KEY=\"sk_test_fromfile0000\"\r\n")).toBe("sk_test_fromfile0000");
    expect(readStripeKey({}, "STRIPE_SECRET_KEY=\n")).toBeUndefined();
    expect(readStripeKey({}, null)).toBeUndefined();
  });
});

describe("stripe:testdata plan", () => {
  it("uses invented .example/.test domains; Lumen averages 41 days late", () => {
    for (const c of TEST_DATA_PLAN) expect(c.email).toMatch(/@[a-z]+\.(example|test)$/);
    const lumen = TEST_DATA_PLAN.find((c) => c.name === "Lumen Skincare")!;
    const late = lumen.invoices.map((i) => i.lateDays ?? 0);
    expect(Math.round(late.reduce((a, b) => a + b, 0) / late.length)).toBe(41);
  });

  it("advances each clock to the payment days and marks invoices paid out of band (mocked Stripe)", async () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const start = Math.floor(now.getTime() / 1000) - 100 * DAY;
    const calls: { method: string; url: string; body: string }[] = [];
    let seq = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ method: init?.method ?? "GET", url: u, body: String(init?.body ?? "") });
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer sk_test_mockedkey0000");
      if (u.includes("/v1/customers?")) return Response.json({ data: [] });
      if (/test_clocks\/clock_\d+$/.test(u)) return Response.json({ status: "ready" });
      const prefix = u.includes("test_clocks") ? "clock" : u.includes("/v1/customers") ? "cus" : u.includes("/v1/invoices") ? "in" : "ii";
      return Response.json({ id: `${prefix}_${++seq}`, status: "ready" });
    });
    const r = await createTestData(makeClient("sk_test_mockedkey0000", fetchMock as unknown as typeof fetch), { now, log: () => {}, sleep: async () => {} });
    expect(r).toEqual({ created: 4, skipped: 0 });
    expect(calls.every((c) => c.url.startsWith("https://api.stripe.com/"))).toBe(true);
    // Lumen's clock: frozen 100 days ago, then advanced to due + 38, + 40, + 45 days.
    const firstClock = calls.find((c) => c.url.endsWith("/v1/test_helpers/test_clocks"))!;
    expect(new URLSearchParams(firstClock.body).get("frozen_time")).toBe(String(start));
    const advances = calls.filter((c) => c.url.endsWith("/advance")).map((c) => Number(new URLSearchParams(c.body).get("frozen_time")));
    const due = start + 30 * DAY;
    expect(advances.slice(0, 3)).toEqual([due + 38 * DAY, due + 40 * DAY, due + 45 * DAY]);
    // Kettle: on time = a day before due, then 3 days late.
    expect(advances.slice(3, 5)).toEqual([due - DAY, due + 3 * DAY]);
    // Pixelpine stays unpaid: 7 invoices in the plan, 6 paid.
    expect(calls.filter((c) => c.url.endsWith("/pay"))).toHaveLength(6);
    expect(calls.filter((c) => c.url.endsWith("/pay")).every((c) => c.body === "paid_out_of_band=true")).toBe(true);
  });

  it("skips customers that already exist", async () => {
    const fetchMock = vi.fn(async () => Response.json({ data: [{ id: "cus_1" }] }));
    const r = await createTestData(makeClient("sk_test_mockedkey0000", fetchMock as unknown as typeof fetch), { log: () => {}, sleep: async () => {} });
    expect(r).toEqual({ created: 0, skipped: 4 });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
