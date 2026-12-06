import { describe, expect, it } from "vitest";
import { ApiRequestError } from "./api";
import { brandChip, brandLine, stripeErrorMessage, stripeHeadline, stripeSummary } from "./stripe";

describe("Stripe wording on /connect", () => {
  const row = (p: Partial<Parameters<typeof brandLine>[0]>) => ({ brandName: "X", invoices: 2, paid: 2, paidLate: 0, unpaid: 0, lateAvgDays: null, ...p });

  it("brandLine: no prefix, never 'on time' when one was late, unpaid counted", () => {
    expect(brandLine(row({ brandName: "Lumen Skincare", invoices: 3, paid: 3, paidLate: 3, lateAvgDays: 41 }))).toBe(
      "3 invoices to Lumen Skincare, paid 41 days late on average.",
    );
    expect(brandLine(row({ invoices: 1, paid: 1, paidLate: 1, lateAvgDays: 3 }))).toBe("1 invoice to X, paid 3 days late.");
    expect(brandLine(row({ invoices: 1, paid: 1 }))).toBe("1 invoice to X, paid on time.");
    expect(brandLine(row({ paid: 2, paidLate: 1, lateAvgDays: 3 }))).toBe("2 invoices to X, 1 of 2 paid late, by 3 days.");
    expect(brandLine(row({ invoices: 4, paid: 3, paidLate: 2, lateAvgDays: 10, unpaid: 1 }))).toBe(
      "4 invoices to X, 2 of 3 paid late, by 10 days on average, 1 unpaid.",
    );
    expect(brandLine(row({ invoices: 3, paid: 2, unpaid: 1 }))).toBe("3 invoices to X, 2 paid on time, 1 unpaid.");
    expect(brandLine(row({ invoices: 1, paid: 0, unpaid: 1 }))).toBe("1 invoice to X, 1 unpaid.");
    expect(brandLine(row({ paid: 2, paidLate: 1, lateAvgDays: 3 }))).not.toMatch(/on time/);
  });

  it("brandChip: days in the late chip, On time only when every invoice was on time", () => {
    const c = (p: Partial<Parameters<typeof brandChip>[0]>) => brandChip({ invoices: 2, overdue: 0, paidLate: 0, paid: 2, lateAvgDays: null, ...p });
    expect(c({ overdue: 2, paidLate: 1, lateAvgDays: 5 })).toEqual({ label: "2 past due", tone: "warning" });
    expect(c({ paidLate: 3, lateAvgDays: 41 })).toEqual({ label: "41 days late", tone: "warning" });
    expect(c({ paidLate: 1, lateAvgDays: 1 })).toEqual({ label: "1 day late", tone: "warning" });
    expect(c({})).toEqual({ label: "On time", tone: "success" });
    expect(c({ invoices: 3 })).toBeNull(); // one still unpaid (not yet due)
    expect(c({ paid: 0 })).toBeNull();
  });

  it("headline and summary, including empty states", () => {
    expect(stripeHeadline({ scanned: 0, brands: [] })).toBe("No invoices in this Stripe account yet");
    expect(stripeHeadline({ scanned: 4, brands: [] })).toBe("No invoice matched a brand in your network");
    expect(stripeSummary({ scanned: 12, skipped: 1, unmatchedInvoices: 3, capped: false })).toBe("Read 12 invoices · 3 to other customers · 1 draft or void skipped");
    expect(stripeSummary({ scanned: 300, skipped: 0, unmatchedInvoices: 0, capped: true })).toBe("Read 300 invoices · stopped at 300");
    expect(stripeSummary({ scanned: 0, skipped: 0, unmatchedInvoices: 0, capped: false })).toBeNull();
    // Budget (time or requests) ended the read below the cap: not "stopped at 300".
    expect(stripeSummary({ scanned: 120, skipped: 0, unmatchedInvoices: 0, capped: true })).toBe("Read 120 invoices · stopped early to save time");
    expect(stripeSummary({ scanned: 299, skipped: 0, unmatchedInvoices: 0, capped: true })).not.toContain("stopped at");
  });

  it("errors in plain words, no em dashes", () => {
    expect(stripeErrorMessage(new ApiRequestError("unauthorized", "x", 401))).toBe("Unlock in /admin first.");
    expect(stripeErrorMessage(new ApiRequestError("unavailable", "x", 503))).toBe("Stripe didn't answer. Check the test key and try again.");
    expect(stripeErrorMessage(new ApiRequestError("rate_limited", "x", 429))).toBe("Import limit reached for this server run (30). Restart the server to read again.");
    for (const code of ["conflict", "rate_limited"] as const) expect(stripeErrorMessage(new ApiRequestError(code, "x", 409))).not.toMatch(/—/);
  });
});
