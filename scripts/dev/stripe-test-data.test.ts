import { describe, expect, it, vi } from "vitest";
import { assertTestKey, createTestData, makeClient, readStripeKey, TEST_DATA_PLAN } from "./stripe-test-data";

const DAY = 86_400;
// Built at runtime so no key-shaped literal sits in the repo (secret scanners).
const k = (prefix: "sk" | "rk" | "pk", mode: "test" | "live", rest: string) => `${prefix}_${mode}_${rest}`;
const MOCK_KEY = k("sk", "test", "mockedkey0000");

describe("stripe:testdata key guard", () => {
  it("refuses anything but a test key, without echoing it", () => {
    expect(() => assertTestKey(undefined)).toThrow(/not set/);
    for (const bad of [k("sk", "live", "abcdefgh12345"), k("rk", "live", "abcdefgh12345"), k("pk", "test", "abcdefgh12345"), "whatever"]) {
      let msg = "";
      try {
        assertTestKey(bad);
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg).toMatch(/Refusing to run/);
      expect(msg).not.toContain(bad);
    }
    expect(() => assertTestKey(k("sk", "test", "abcdefgh12345"))).not.toThrow();
    expect(() => assertTestKey(k("rk", "test", "abcdefgh12345"))).not.toThrow();
  });

  it("reads the shell env first, then .env.local (quotes, export, inline comments)", () => {
    const shell = k("sk", "test", "fromshell000");
    const file = k("sk", "test", "fromfile0000");
    expect(readStripeKey({ STRIPE_SECRET_KEY: shell }, `STRIPE_SECRET_KEY=${file}`)).toBe(shell);
    expect(readStripeKey({}, `A=1\r\nSTRIPE_SECRET_KEY="${file}"\r\n`)).toBe(file);
    expect(readStripeKey({}, `STRIPE_SECRET_KEY=${file} # test mode key`)).toBe(file);
    expect(readStripeKey({}, `STRIPE_SECRET_KEY=${file}\t# tab comment`)).toBe(file);
    expect(readStripeKey({}, `STRIPE_SECRET_KEY="${file}" # quoted, then a comment`)).toBe(file);
    expect(readStripeKey({}, `STRIPE_SECRET_KEY='${file}'`)).toBe(file);
    expect(readStripeKey({}, `export STRIPE_SECRET_KEY=${file}`)).toBe(file);
    expect(readStripeKey({}, "STRIPE_SECRET_KEY= # not set yet")).toBeUndefined();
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
      expect((init?.headers as Record<string, string>).authorization).toBe(`Bearer ${MOCK_KEY}`);
      if (u.includes("/v1/customers?") || u.endsWith("/v1/test_helpers/test_clocks?limit=100")) return Response.json({ data: [] });
      if (/test_clocks\/clock_\d+$/.test(u)) return Response.json({ status: "ready" });
      const prefix = u.includes("test_clocks") ? "clock" : u.includes("/v1/customers") ? "cus" : u.includes("/v1/invoices") ? "in" : "ii";
      return Response.json({ id: `${prefix}_${++seq}`, status: "ready" });
    });
    const r = await createTestData(makeClient(MOCK_KEY, fetchMock as unknown as typeof fetch), { now, log: () => {}, sleep: async () => {} });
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

  it("skips customers that already exist, including ones on test clocks", async () => {
    // The plain email search finds Lumen; Kettle and Pixelpine only sit on test clocks; Corner Print is new.
    const posts: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(url));
      if (init?.method === "POST") {
        posts.push(u.pathname);
        return Response.json({ id: `obj_${posts.length}`, status: "ready" });
      }
      if (u.pathname === "/v1/customers" && u.searchParams.get("email") === "billing@lumenskincare.example") return Response.json({ data: [{ id: "cus_1", email: "billing@lumenskincare.example" }] });
      if (u.pathname === "/v1/test_helpers/test_clocks") return Response.json({ data: [{ id: "clock_1" }, { id: "clock_2" }] });
      if (u.pathname === "/v1/customers" && u.searchParams.get("test_clock") === "clock_1") return Response.json({ data: [{ id: "cus_2", email: "Accounts@KettleAndCrumb.example" }] });
      if (u.pathname === "/v1/customers" && u.searchParams.get("test_clock") === "clock_2") return Response.json({ data: [{ id: "cus_3", email: "ap@pixelpine.example" }] });
      if (u.pathname.startsWith("/v1/test_helpers/test_clocks/")) return Response.json({ status: "ready" });
      return Response.json({ data: [] });
    });
    const r = await createTestData(makeClient(MOCK_KEY, fetchMock as unknown as typeof fetch), { log: () => {}, sleep: async () => {} });
    expect(r).toEqual({ created: 1, skipped: 3 });
    // Only Corner Print Studio was created: one clock, one customer.
    expect(posts.filter((p) => p === "/v1/customers")).toHaveLength(1);
    expect(posts.filter((p) => p === "/v1/test_helpers/test_clocks")).toHaveLength(1);
  });
});
