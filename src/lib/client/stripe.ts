/**
 * Stripe invoices on /connect: client helpers and wording. The key never reaches the browser;
 * these calls only see per-brand counts and an average number of days late.
 */
import { STRIPE_INVOICE_CAP, STRIPE_LIMIT_MESSAGE, STRIPE_PATHS, type StripeBrandInvoices, type StripeImportResponse, type StripeStatusResponse } from "@/lib/api/stripe";
import { USE_FIXTURE, isApiError, plainError, requestJson } from "./api";
import { requirePresenter } from "./presenter";

/** Up to 3 Stripe pages, each with its own server-side timeout. */
const STRIPE_TIMEOUT_MS = 35_000;

export async function getStripeStatus(signal?: AbortSignal): Promise<StripeStatusResponse> {
  // The fixture build has no server: the section stays hidden.
  if (USE_FIXTURE) return { configured: false, last: null };
  await requirePresenter();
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
      return STRIPE_LIMIT_MESSAGE;
    default:
      return plainError(e);
  }
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type Row = Pick<StripeBrandInvoices, "brandName" | "invoices" | "paid" | "paidLate" | "unpaid" | "lateAvgDays">;

/** One list row (the heading already says Stripe): "3 invoices to Lumen Skincare, paid 41 days late on average." */
export function brandLine(b: Row): string {
  const head = `${count(b.invoices, "invoice")} to ${b.brandName}`;
  const days = count(b.lateAvgDays ?? 0, "day");
  const parts: string[] = [];
  if (b.paid === 0) parts.push(`${b.unpaid} unpaid`);
  else {
    if (b.paidLate === 0) parts.push(b.paid === b.invoices ? "paid on time" : `${b.paid} paid on time`);
    else if (b.paidLate === b.paid) parts.push(b.paidLate === 1 ? `paid ${days} late` : `paid ${days} late on average`);
    else parts.push(`${b.paidLate} of ${b.paid} paid late, by ${days}${b.paidLate === 1 ? "" : " on average"}`);
    if (b.unpaid > 0) parts.push(`${b.unpaid} unpaid`);
  }
  return `${head}, ${parts.join(", ")}.`;
}

/** The row's chip: "1 past due", "41 days late", "On time" (only when every invoice was paid on time), or null. */
export function brandChip(
  b: Pick<StripeBrandInvoices, "invoices" | "overdue" | "paidLate" | "paid" | "lateAvgDays">,
): { label: string; tone: "warning" | "success" } | null {
  if (b.overdue > 0) return { label: `${b.overdue} past due`, tone: "warning" };
  if (b.paidLate > 0) return { label: `${count(b.lateAvgDays ?? 0, "day")} late`, tone: "warning" };
  if (b.paid > 0 && b.paid === b.invoices) return { label: "On time", tone: "success" };
  return null;
}

/** "2 brands found in your invoices" or the empty headline. */
export function stripeHeadline(r: Pick<StripeImportResponse, "brands" | "scanned">): string {
  if (r.scanned === 0) return "No invoices in this Stripe account yet";
  if (r.brands.length === 0) return "No invoice matched a brand in your network";
  return `${count(r.brands.length, "brand")} found in your invoices`;
}

/** "Read 12 invoices · 3 to other customers · 1 draft or void skipped · stopped at 300" (or "stopped early to save time" when the time/request budget ended the read); null when nothing was read. */
export function stripeSummary(r: Pick<StripeImportResponse, "scanned" | "skipped" | "unmatchedInvoices" | "capped">): string | null {
  if (r.scanned === 0) return null;
  const parts = [`Read ${count(r.scanned, "invoice")}`];
  if (r.unmatchedInvoices) parts.push(`${r.unmatchedInvoices} to other customers`);
  if (r.skipped) parts.push(`${r.skipped} draft or void skipped`);
  if (r.capped) parts.push(r.scanned >= STRIPE_INVOICE_CAP ? `stopped at ${STRIPE_INVOICE_CAP}` : "stopped early to save time");
  return parts.join(" · ");
}
