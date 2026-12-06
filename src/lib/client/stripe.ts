/**
 * Stripe invoices on /connect: client helpers and wording. The key never reaches the browser;
 * these calls only see per-brand counts and an average number of days late.
 */
import { STRIPE_INVOICE_CAP, STRIPE_PATHS, type StripeBrandInvoices, type StripeImportResponse, type StripeStatusResponse } from "@/lib/api/stripe";
import { USE_FIXTURE, isApiError, plainError, requestJson } from "./api";

/** Up to 3 Stripe pages, each with its own server-side timeout. */
const STRIPE_TIMEOUT_MS = 35_000;

export function getStripeStatus(signal?: AbortSignal): Promise<StripeStatusResponse> {
  // The fixture build has no server: the section stays hidden.
  if (USE_FIXTURE) return Promise.resolve({ configured: false, last: null });
  return requestJson(STRIPE_PATHS.status, { signal });
}

export function importStripeInvoices(): Promise<StripeImportResponse> {
  return requestJson(STRIPE_PATHS.import, { body: {}, timeoutMs: STRIPE_TIMEOUT_MS });
}

/** Plain words for every way an import can fail. */
export function stripeErrorMessage(e: unknown): string {
  if (!isApiError(e)) return plainError(e);
  switch (e.code) {
    case "unauthorized":
      return "Unlock in /admin first.";
    case "unavailable":
      return "Stripe didn't answer. Check the test key and try again.";
    case "conflict":
      return "An import is already running. Wait a moment.";
    case "rate_limited":
      return "Too many imports. Restart the server to continue.";
    default:
      return plainError(e);
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "From Stripe: 3 invoices to Lumen Skincare, paid 41 days late on average." */
export function brandLine(b: Pick<StripeBrandInvoices, "brandName" | "invoices" | "paid" | "avgDaysLate">): string {
  const head = `From Stripe: ${count(b.invoices, "invoice")} to ${b.brandName}`;
  if (b.avgDaysLate === null) return b.paid > 0 ? `${head}, ${b.paid} paid.` : `${head}, none paid yet.`;
  if (b.avgDaysLate === 0) return b.paid === b.invoices ? `${head}, paid on time.` : `${head}, ${b.paid} paid on time.`;
  return `${head}, paid ${count(b.avgDaysLate, "day")} late on average.`;
}

/** Short status for the chip: "1 past due", "Paid late", "On time", or null. */
export function brandChip(b: Pick<StripeBrandInvoices, "overdue" | "paidLate" | "paid">): { label: string; tone: "warning" | "success" } | null {
  if (b.overdue > 0) return { label: `${b.overdue} past due`, tone: "warning" };
  if (b.paidLate > 0) return { label: "Paid late", tone: "warning" };
  if (b.paid > 0) return { label: "On time", tone: "success" };
  return null;
}

/** "2 brands found in 12 invoices" or the empty headline. */
export function stripeHeadline(r: Pick<StripeImportResponse, "brands" | "scanned">): string {
  if (r.scanned === 0) return "No invoices in this Stripe account yet";
  if (r.brands.length === 0) return "No invoice matched a brand in your network";
  return `${count(r.brands.length, "brand")} found in your invoices`;
}

/** "Read 12 invoices · 3 to other customers · 1 draft skipped · stopped at 300". */
export function stripeSummary(r: Pick<StripeImportResponse, "scanned" | "skipped" | "unmatchedInvoices" | "capped">): string {
  const parts = [`Read ${count(r.scanned, "invoice")}`];
  if (r.unmatchedInvoices) parts.push(`${r.unmatchedInvoices} to other customers`);
  if (r.skipped) parts.push(`${r.skipped} draft or void skipped`);
  if (r.capped) parts.push(`stopped at ${STRIPE_INVOICE_CAP}`);
  return parts.join(" · ");
}
