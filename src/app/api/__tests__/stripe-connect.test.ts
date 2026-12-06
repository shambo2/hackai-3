// Route-level tests for Stripe invoices on /connect: POST /api/connect/stripe/import and
// GET /api/connect/stripe/status. Stripe is never called: global fetch is mocked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiError } from "@/lib/api/contracts";
import { StripeImportResponseSchema, StripeStatusResponseSchema, type StripeImportResponse } from "@/lib/api/stripe";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { createCheck } from "@/lib/server/create-check";
import { listRoutesForCheck } from "@/lib/db";
import { lastStripeImport, resetStripeImportLimitsForTests, STRIPE_STATE_KEY } from "@/lib/server/stripe-import";
import { insiderContext } from "@/lib/server/views";
import { POST as stripeImport } from "../connect/stripe/import/route";
import { GET as stripeStatus } from "../connect/stripe/status/route";
import { POST as adminReset } from "../admin/reset/route";
import { adminHeaders, body, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const TEST_KEY = "sk_" + "test_" + "routeTestKeyNotReal000";
const DAY = 86_400;
const T0 = 1_760_000_000; // 2025-10-09
const DUE = T0 + 30 * DAY;

let env: TestEnv;
let savedKey: string | undefined;

function setKey(v: string | undefined) {
  if (v === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = v;
}

beforeEach(() => {
  savedKey = process.env.STRIPE_SECRET_KEY;
  env = setupApiTest();
  resetStripeImportLimitsForTests();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  setKey(savedKey);
  await env.restore();
});

/** One page of Stripe-shaped invoices (extra fields included, as Stripe sends them). */
const INVOICES = [
  // Lumen by domain: 40, 45, 37 days late -> 41 on average.
  { id: "in_a1", status: "paid", customer_email: "billing@lumenskincare.example", customer_name: "Lumen AP", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 40 * DAY + 3 * 3600 }, amount_paid: 250000, customer_address: { line1: "1 Test St" } },
  { id: "in_a2", status: "paid", customer_email: "billing@lumenskincare.example", customer_name: "Lumen AP", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 45 * DAY }, amount_paid: 180000 },
  { id: "in_a3", status: "paid", customer_email: "billing@lumenskincare.example", customer_name: "Lumen AP", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 38 * DAY - 13 * 3600 }, amount_paid: 90000 },
  // Saltbloom by exact name (gmail-style address at another domain): 12 days late.
  { id: "in_b1", status: "paid", customer_email: "saltbloom.owner@mail.test", customer_name: "Saltbloom Pantry", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 12 * DAY } },
  // Unmatched private customer: only a count may survive.
  { id: "in_c1", status: "paid", customer_email: "jane.private@person.test", customer_name: "Jane Private", created: T0, due_date: DUE, status_transitions: { paid_at: DUE } },
  // Draft: skipped.
  { id: "in_d1", status: "draft", customer_email: "billing@lumenskincare.example", customer_name: "Lumen AP", created: T0, due_date: null, status_transitions: { paid_at: null } },
];

function mockStripe(pages: unknown[][] = [INVOICES]) {
  let i = 0;
  const fetchMock = vi.fn(async (url: string) => {
    // No test clocks in these tests (stripe/invoices.test.ts covers them).
    if (url.startsWith("https://api.stripe.com/v1/test_helpers/test_clocks?")) return Response.json({ object: "list", data: [], has_more: false });
    expect(url.startsWith("https://api.stripe.com/v1/invoices?")).toBe(true);
    const data = pages[Math.min(i, pages.length - 1)];
    const hasMore = i < pages.length - 1;
    i += 1;
    return Response.json({ object: "list", data, has_more: hasMore });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function expectError(res: Response, status: number, code: string): Promise<ApiError> {
  expect(res.status).toBe(status);
  const b = await body<ApiError>(res);
  expect(b.error.code).toBe(code);
  return b;
}

const storedRow = () => env.db.prepare("SELECT value FROM app_state WHERE key = ?").get(STRIPE_STATE_KEY) as { value: string } | undefined;

describe("gates", () => {
  it("401 for a non-presenter, before Stripe is called", async () => {
    setKey(TEST_KEY);
    const f = mockStripe();
    await expectError(await stripeImport(postReq("/api/connect/stripe/import", {})), 401, "unauthorized");
    await expectError(await stripeImport(postReq("/api/connect/stripe/import", {}, { "x-admin-secret": "wrong" })), 401, "unauthorized");
    await expectError(await stripeStatus(getReq("/api/connect/stripe/status")), 401, "unauthorized");
    expect(f).not.toHaveBeenCalled();
  });

  it("a live key is refused: not set up, Stripe never called", async () => {
    setKey("sk_" + "live_" + "thisIsNotARealKey000");
    const f = mockStripe();
    const err = await expectError(await stripeImport(postReq("/api/connect/stripe/import", {}, presenter)), 503, "unavailable");
    expect(err.error.message).toBe("Stripe is not set up on this server.");
    expect(JSON.stringify(err)).not.toContain("sk_live");
    const status = StripeStatusResponseSchema.parse(await body(await stripeStatus(getReq("/api/connect/stripe/status", presenter))));
    expect(status).toEqual({ configured: false, last: null });
    expect(f).not.toHaveBeenCalled();
  });

  it("a missing or restricted-live key is not set up either", async () => {
    mockStripe();
    for (const k of [undefined, "", "rk_" + "live_" + "thisIsNotARealKey000", "pk_" + "test_" + "publishableKey0000"]) {
      setKey(k);
      await expectError(await stripeImport(postReq("/api/connect/stripe/import", {}, presenter)), 503, "unavailable");
    }
  });

  it("400 on a non-empty body with unknown fields", async () => {
    setKey(TEST_KEY);
    mockStripe();
    await expectError(await stripeImport(postReq("/api/connect/stripe/import", { key: "x" }, presenter)), 400, "invalid_input");
  });
});

describe("import", () => {
  beforeEach(() => setKey(TEST_KEY));

  it("matches by domain and by name and returns aggregates only", async () => {
    const f = mockStripe();
    const res = await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    expect(res.status).toBe(200);
    const text = await res.text();
    const r = StripeImportResponseSchema.parse(JSON.parse(text));
    expect(f).toHaveBeenCalledTimes(2); // invoices, then the (empty) test clock list
    expect(r).toMatchObject({ scanned: 6, capped: false, skipped: 1, unmatchedInvoices: 1 });
    expect(r.brands).toHaveLength(2);
    expect(r.brands[0]).toMatchObject({
      id: "stripe_inv_br_lumen",
      brandId: SEED_IDS.lumen,
      brandName: "Lumen Skincare",
      matchedBy: "domain",
      type: "invoice",
      source: "stripe",
      invoices: 3,
      paid: 3,
      paidLate: 3,
      avgDaysLate: 41,
      detail: "Invoice evidence: 3 invoices to Lumen Skincare, paid on average 41 days after due (from Stripe)",
    });
    expect(r.brands[1]).toMatchObject({ brandId: "br_saltbloom", matchedBy: "name", invoices: 1, avgDaysLate: 12 });
    // No email, unmatched name, customer name, invoice id, amount or address in the response.
    for (const s of ["@", "Jane", "person.test", "Lumen AP", "in_a1", "250000", "1 Test St", TEST_KEY]) expect(text).not.toContain(s);
  });

  it("persists only the aggregates (one app_state row), never evidence, ties or names", async () => {
    mockStripe();
    const evidenceBefore = env.db.prepare("SELECT * FROM evidence ORDER BY id").all();
    const tiesBefore = env.db.prepare("SELECT * FROM ties ORDER BY id").all();
    await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));

    expect(env.db.prepare("SELECT * FROM evidence ORDER BY id").all()).toEqual(evidenceBefore);
    expect(env.db.prepare("SELECT * FROM ties ORDER BY id").all()).toEqual(tiesBefore);

    const row = storedRow();
    expect(row).toBeDefined();
    const stored = StripeImportResponseSchema.parse(JSON.parse(row!.value));
    expect(stored.brands.map((b) => [b.brandId, b.invoices, b.avgDaysLate])).toEqual([
      [SEED_IDS.lumen, 3, 41],
      ["br_saltbloom", 1, 12],
    ]);
    // Whole DB: no email, no customer name, no amount, no key.
    const tables = (env.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    const dump = tables.map((t) => JSON.stringify(env.db.prepare(`SELECT * FROM "${t}"`).all())).join("\n");
    for (const s of ["jane.private", "Jane Private", "person.test", "billing@lumenskincare", "saltbloom.owner", "Lumen AP", "250000", TEST_KEY]) {
      expect(dump).not.toContain(s);
    }
  });

  it("status returns the last import; a new import replaces it; admin reset clears it", async () => {
    mockStripe();
    await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    let s = StripeStatusResponseSchema.parse(await body(await stripeStatus(getReq("/api/connect/stripe/status", presenter))));
    expect(s.configured).toBe(true);
    expect(s.last?.brands).toHaveLength(2);

    mockStripe([[INVOICES[3]]]);
    await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    s = StripeStatusResponseSchema.parse(await body(await stripeStatus(getReq("/api/connect/stripe/status", presenter))));
    expect(s.last?.brands.map((b) => b.brandId)).toEqual(["br_saltbloom"]);

    expect((await adminReset(postReq("/api/admin/reset", {}, adminHeaders))).status).toBe(200);
    s = StripeStatusResponseSchema.parse(await body(await stripeStatus(getReq("/api/connect/stripe/status", presenter))));
    expect(s.last).toBeNull();
  });

  it("a stored row in the old shape (no lateAvgDays) reads as no import", async () => {
    mockStripe();
    await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    const current = JSON.parse(storedRow()!.value) as StripeImportResponse;
    expect(lastStripeImport(env.db)).not.toBeNull();
    const oldShape = {
      ...current,
      brands: current.brands.map((b) => {
        const rest: Partial<typeof b> = { ...b };
        delete rest.lateAvgDays;
        return rest;
      }),
    };
    env.db.prepare("UPDATE app_state SET value = ? WHERE key = ?").run(JSON.stringify(oldShape), STRIPE_STATE_KEY);
    expect(lastStripeImport(env.db)).toBeNull();
    const s = StripeStatusResponseSchema.parse(await body(await stripeStatus(getReq("/api/connect/stripe/status", presenter))));
    expect(s).toEqual({ configured: true, last: null });
    // Unreadable JSON is also no import, not a crash.
    env.db.prepare("UPDATE app_state SET value = ? WHERE key = ?").run("{not json", STRIPE_STATE_KEY);
    expect(lastStripeImport(env.db)).toBeNull();
  });

  it("follows pages and stops at 300 invoices", async () => {
    let n = 0;
    const filler = () => Array.from({ length: 100 }, () => ({ id: `in_p${++n}`, status: "paid", customer_email: "billing@lumenskincare.example", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 2 * DAY } }));
    const f = mockStripe([filler(), filler(), filler(), filler()]);
    const r = await body<StripeImportResponse>(await stripeImport(postReq("/api/connect/stripe/import", {}, presenter)));
    expect(f).toHaveBeenCalledTimes(3);
    expect(r).toMatchObject({ scanned: 300, capped: true });
    expect(r.brands[0]).toMatchObject({ invoices: 300, avgDaysLate: 2 });
    expect(f.mock.calls[1][0]).toContain("starting_after=in_p100");
  });

  it("Stripe refusing the key is a plain 503 without Stripe's text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: { message: "Invalid API Key provided: (redacted)" } }, { status: 401 })),
    );
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    const err = await expectError(res, 503, "unavailable");
    expect(err.error.message).toBe("Stripe did not accept the test key.");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("sk_test");
    expect(storedRow()).toBeUndefined();
    spy.mockRestore();
  });

  it("never changes the Lumen insiders or routes", async () => {
    const now = new Date(DEMO_NOW);
    const before = insiderContext(env.db, SEED_IDS.lumen, now).scores;
    const checkA = await createCheck(env.db, { brand: "Lumen Skincare", goal: "paid reel deal" }, now);
    const routesA = listRoutesForCheck(env.db, checkA).map((r) => [r.insider_id, r.path_json, r.score, r.status]);

    mockStripe();
    expect((await stripeImport(postReq("/api/connect/stripe/import", {}, presenter))).status).toBe(200);

    expect(insiderContext(env.db, SEED_IDS.lumen, now).scores).toEqual(before);
    const checkB = await createCheck(env.db, { brand: "Lumen Skincare", goal: "paid reel deal" }, now);
    expect(listRoutesForCheck(env.db, checkB).map((r) => [r.insider_id, r.path_json, r.score, r.status])).toEqual(routesA);
  });
});
