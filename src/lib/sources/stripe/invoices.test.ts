import { describe, expect, it, vi } from "vitest";
import { STRIPE_INVOICE_CAP } from "@/lib/api/stripe";
import {
  daysLate,
  detailLine,
  fetchStripeInvoices,
  matchBrand,
  StripeFetchError,
  summarizeInvoices,
  type FetchLike,
  type StripeInvoice,
} from "./invoices";
import { isStripeTestKey, stripeTestKey } from "./key";

const DAY = 86_400;
const T0 = 1_700_000_000; // 2023-11-14T22:13:20Z
const NOW = new Date((T0 + 200 * DAY) * 1000);

const BRANDS = [
  { id: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example" },
  { id: "br_glow", name: "Glow Agency", domain: "glowagency.example" },
  { id: "br_kettle", name: "Kettle & Crumb", domain: "kettleandcrumb.example" },
];

function inv(p: Partial<StripeInvoice> & { id: string }): StripeInvoice {
  return { status: "paid", customer_email: null, customer_name: null, created: T0, due_date: null, status_transitions: { paid_at: null }, ...p };
}

describe("STRIPE_SECRET_KEY", () => {
  it("accepts only test keys (sk_test_ or restricted rk_test_)", () => {
    expect(isStripeTestKey("sk_test_abcDEF123456")).toBe(true);
    expect(isStripeTestKey("rk_test_abcDEF123456")).toBe(true);
    expect(isStripeTestKey("sk_live_abcDEF123456")).toBe(false);
    expect(isStripeTestKey("rk_live_abcDEF123456")).toBe(false);
    expect(isStripeTestKey("pk_test_abcDEF123456")).toBe(false);
    expect(isStripeTestKey("sk_test_")).toBe(false);
    expect(isStripeTestKey("")).toBe(false);
    expect(isStripeTestKey(undefined)).toBe(false);
  });

  it("stripeTestKey returns null for a live or missing key", () => {
    expect(stripeTestKey({ STRIPE_SECRET_KEY: "sk_live_abcDEF123456" })).toBeNull();
    expect(stripeTestKey({})).toBeNull();
    expect(stripeTestKey({ STRIPE_SECRET_KEY: " sk_test_abcDEF123456 " })).toBe("sk_test_abcDEF123456");
  });
});

describe("daysLate", () => {
  it("rounds to whole days and never goes below 0", () => {
    expect(daysLate(T0, T0 + 40 * DAY + 3 * 3600)).toBe(40); // 40.125
    expect(daysLate(T0, T0 + 38 * DAY - 13 * 3600)).toBe(37); // 37.458
    expect(daysLate(T0, T0 + 12 * 3600)).toBe(1); // 0.5 rounds up
    expect(daysLate(T0, T0 + 11 * 3600)).toBe(0);
    expect(daysLate(T0, T0 - 5 * DAY)).toBe(0); // paid early
  });
});

describe("matchBrand", () => {
  it("matches by email domain, case-insensitive, subdomains included", () => {
    expect(matchBrand({ customer_email: "Billing@LumenSkincare.EXAMPLE" }, BRANDS)).toMatchObject({ brand: { id: "br_lumen" }, by: "domain" });
    expect(matchBrand({ customer_email: "ap@billing.lumenskincare.example" }, BRANDS)).toMatchObject({ brand: { id: "br_lumen" }, by: "domain" });
    // Not a subdomain: a different domain that only ends with the same letters.
    expect(matchBrand({ customer_email: "x@notlumenskincare.example" }, BRANDS)).toBeNull();
  });

  it("falls back to the exact brand name (trimmed, case-insensitive)", () => {
    expect(matchBrand({ customer_email: "pay@mail.test", customer_name: "  glow agency " }, BRANDS)).toMatchObject({ brand: { id: "br_glow" }, by: "name" });
    expect(matchBrand({ customer_name: "Glow" }, BRANDS)).toBeNull();
    expect(matchBrand({ customer_email: "not-an-email", customer_name: null }, BRANDS)).toBeNull();
  });
});

describe("summarizeInvoices (hand-computed)", () => {
  const due = T0 + 30 * DAY;
  const invoices: StripeInvoice[] = [
    // Lumen: 40, 45 and 37 days late -> (40 + 45 + 37) / 3 = 40.67 -> 41.
    inv({ id: "in_1", customer_email: "billing@lumenskincare.example", created: T0, due_date: due, status_transitions: { paid_at: due + 40 * DAY + 3 * 3600 } }),
    inv({ id: "in_2", customer_email: "billing@lumenskincare.example", created: T0 + DAY, due_date: due, status_transitions: { paid_at: due + 45 * DAY } }),
    inv({ id: "in_3", customer_email: "ap@billing.lumenskincare.example", created: T0 + 2 * DAY, due_date: due, status_transitions: { paid_at: due + 38 * DAY - 13 * 3600 } }),
    // Glow by name, paid 3 days early -> 0 days late. No due_date: due = created.
    inv({ id: "in_4", customer_email: "pay@mail.test", customer_name: "Glow Agency", created: T0 + 10 * DAY, status_transitions: { paid_at: T0 + 7 * DAY } }),
    // Kettle: one open past due, one open not due yet.
    inv({ id: "in_5", status: "open", customer_email: "hi@kettleandcrumb.example", created: T0, due_date: T0 + 30 * DAY }),
    inv({ id: "in_6", status: "open", customer_email: "hi@kettleandcrumb.example", created: T0, due_date: T0 + 400 * DAY }),
    // Skipped: draft and void.
    inv({ id: "in_7", status: "draft", customer_email: "billing@lumenskincare.example" }),
    inv({ id: "in_8", status: "void", customer_email: "billing@lumenskincare.example" }),
    // Unmatched.
    inv({ id: "in_9", customer_email: "someone@othershop.test", customer_name: "Other Shop" }),
  ];

  it("aggregates per brand", () => {
    const s = summarizeInvoices(invoices, BRANDS, NOW);
    expect(s.skipped).toBe(2);
    expect(s.unmatchedInvoices).toBe(1);
    expect(s.brands.map((b) => b.brandId)).toEqual(["br_lumen", "br_kettle", "br_glow"]);
    const [lumen, kettle, glow] = s.brands;
    expect(lumen).toEqual({
      id: "stripe_inv_br_lumen",
      type: "invoice",
      source: "stripe",
      brandId: "br_lumen",
      brandName: "Lumen Skincare",
      matchedBy: "domain",
      detail: "Invoice evidence: 3 invoices to Lumen Skincare, paid on average 41 days after due (from Stripe)",
      invoices: 3,
      paid: 3,
      paidLate: 3,
      unpaid: 0,
      overdue: 0,
      avgDaysLate: 41,
      firstAt: new Date(T0 * 1000).toISOString(),
      lastAt: new Date((due + 45 * DAY) * 1000).toISOString(),
    });
    expect(glow).toMatchObject({ matchedBy: "name", invoices: 1, paid: 1, paidLate: 0, avgDaysLate: 0 });
    expect(glow.detail).toBe("Invoice evidence: 1 invoice to Glow Agency, paid on time (from Stripe)");
    expect(kettle).toMatchObject({ invoices: 2, paid: 0, unpaid: 2, overdue: 1, avgDaysLate: null });
    expect(kettle.detail).toBe("Invoice evidence: 2 invoices to Kettle & Crumb, none paid yet, 1 past due (from Stripe)");
  });

  it("keeps no email, customer name or invoice id in the output", () => {
    const text = JSON.stringify(summarizeInvoices(invoices, BRANDS, NOW));
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/Other Shop|othershop|in_\d/);
  });

  it("detailLine covers singular day and some-paid wording", () => {
    expect(detailLine({ brandName: "X", invoices: 2, paid: 1, overdue: 1, avgDaysLate: 1 })).toBe(
      "Invoice evidence: 2 invoices to X, paid on average 1 day after due, 1 past due (from Stripe)",
    );
    expect(detailLine({ brandName: "X", invoices: 3, paid: 2, overdue: 0, avgDaysLate: 0 })).toBe("Invoice evidence: 3 invoices to X, 2 paid on time (from Stripe)");
  });
});

function page(ids: string[], hasMore: boolean): Response {
  return Response.json({ object: "list", has_more: hasMore, data: ids.map((id) => ({ id, status: "paid", created: T0, amount_paid: 5000, lines: { data: [] } })) });
}

describe("fetchStripeInvoices", () => {
  it("paginates with starting_after and stops at the cap", async () => {
    let n = 0;
    const calls: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      calls.push(url);
      expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk_test_unit123456");
      const ids = Array.from({ length: 100 }, () => `in_${++n}`);
      return page(ids, true); // Stripe always says there is more
    });
    const r = await fetchStripeInvoices("sk_test_unit123456", { fetch: fetchMock });
    expect(r.invoices).toHaveLength(STRIPE_INVOICE_CAP);
    expect(r.capped).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(calls[0]).toBe("https://api.stripe.com/v1/invoices?limit=100");
    expect(calls[1]).toBe("https://api.stripe.com/v1/invoices?limit=100&starting_after=in_100");
    expect(calls[2]).toBe("https://api.stripe.com/v1/invoices?limit=100&starting_after=in_200");
    // Fields we do not read are stripped.
    expect(Object.keys(r.invoices[0]).sort()).toEqual(["created", "id", "status"]);
  });

  it("stops when has_more is false", async () => {
    const fetchMock = vi.fn<FetchLike>(async () => page(["in_a", "in_b"], false));
    const r = await fetchStripeInvoices("sk_test_unit123456", { fetch: fetchMock });
    expect(r).toMatchObject({ capped: false });
    expect(r.invoices.map((i) => i.id)).toEqual(["in_a", "in_b"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks only for what is left under a small cap", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      urls.push(url);
      return page(urls.length === 1 ? Array.from({ length: 100 }, (_, i) => `in_${i}`) : ["in_x", "in_y"], true);
    });
    const r = await fetchStripeInvoices("sk_test_unit123456", { fetch: fetchMock, cap: 102 });
    expect(r.invoices).toHaveLength(102);
    expect(r.capped).toBe(true);
    expect(urls[1]).toContain("limit=2");
  });

  it("throws StripeFetchError with the status only", async () => {
    await expect(fetchStripeInvoices("sk_test_unit123456", { fetch: async () => Response.json({ error: { message: "Invalid API Key provided: sk_test_***" } }, { status: 401 }) })).rejects.toMatchObject({
      name: "StripeFetchError",
      status: 401,
      message: "Stripe did not accept the key.",
    });
    await expect(
      fetchStripeInvoices("sk_test_unit123456", {
        fetch: async () => {
          throw new Error("ECONNREFUSED");
        },
      }),
    ).rejects.toBeInstanceOf(StripeFetchError);
    await expect(fetchStripeInvoices("sk_test_unit123456", { fetch: async () => Response.json({ nope: true }) })).rejects.toMatchObject({ status: 502 });
  });
});
