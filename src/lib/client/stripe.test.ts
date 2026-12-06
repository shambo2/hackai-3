import { describe, expect, it } from "vitest";
import { ApiRequestError } from "./api";
import { brandChip, brandLine, stripeErrorMessage, stripeHeadline, stripeSummary } from "./stripe";

describe("Stripe wording on /connect", () => {
  it("brandLine", () => {
    expect(brandLine({ brandName: "Lumen Skincare", invoices: 3, paid: 3, avgDaysLate: 41 })).toBe(
      "From Stripe: 3 invoices to Lumen Skincare, paid 41 days late on average.",
    );
    expect(brandLine({ brandName: "Glow Agency", invoices: 1, paid: 1, avgDaysLate: 0 })).toBe("From Stripe: 1 invoice to Glow Agency, paid on time.");
    expect(brandLine({ brandName: "X", invoices: 3, paid: 2, avgDaysLate: 0 })).toBe("From Stripe: 3 invoices to X, 2 paid on time.");
    expect(brandLine({ brandName: "X", invoices: 2, paid: 1, avgDaysLate: 1 })).toBe("From Stripe: 2 invoices to X, paid 1 day late on average.");
    expect(brandLine({ brandName: "X", invoices: 2, paid: 0, avgDaysLate: null })).toBe("From Stripe: 2 invoices to X, none paid yet.");
  });

  it("brandChip", () => {
    expect(brandChip({ overdue: 2, paidLate: 1, paid: 1 })).toEqual({ label: "2 past due", tone: "warning" });
    expect(brandChip({ overdue: 0, paidLate: 1, paid: 1 })).toEqual({ label: "Paid late", tone: "warning" });
    expect(brandChip({ overdue: 0, paidLate: 0, paid: 1 })).toEqual({ label: "On time", tone: "success" });
    expect(brandChip({ overdue: 0, paidLate: 0, paid: 0 })).toBeNull();
  });

  it("headline and summary, including empty states", () => {
    expect(stripeHeadline({ scanned: 0, brands: [] })).toBe("No invoices in this Stripe account yet");
    expect(stripeHeadline({ scanned: 4, brands: [] })).toBe("No invoice matched a brand in your network");
    expect(stripeSummary({ scanned: 12, skipped: 1, unmatchedInvoices: 3, capped: false })).toBe("Read 12 invoices · 3 to other customers · 1 draft or void skipped");
    expect(stripeSummary({ scanned: 300, skipped: 0, unmatchedInvoices: 0, capped: true })).toBe("Read 300 invoices · stopped at 300");
  });

  it("errors in plain words, no em dashes", () => {
    expect(stripeErrorMessage(new ApiRequestError("unauthorized", "x", 401))).toBe("Unlock in /admin first.");
    expect(stripeErrorMessage(new ApiRequestError("unavailable", "x", 503))).toBe("Stripe didn't answer. Check the test key and try again.");
    for (const code of ["conflict", "rate_limited"] as const) expect(stripeErrorMessage(new ApiRequestError(code, "x", 409))).not.toMatch(/—/);
  });
});
