// Stripe invoices on /connect (PRD P1 source "Invoices (Stripe)", docs/DECISIONS.md).
// Shared by the server route, the client helpers and tests. Client-safe: no key, no fetch.
//
// POST /api/connect/stripe/import (presenter session or admin header; 401 otherwise)
//   -> StripeImportResponse. 503 `unavailable` when STRIPE_SECRET_KEY is missing or not a
//   test key ("not set up"), or when Stripe does not answer.
// GET /api/connect/stripe/status (presenter) -> StripeStatusResponse: whether the feature is
//   set up, plus the last import so a reload still shows it.
//
// Only per-brand aggregates leave the server or reach the DB: counts, an average number of
// days late, first/last dates. Never a customer email, an unmatched customer's name, or an amount.
import { z } from "zod";

export const STRIPE_PATHS = {
  import: "/api/connect/stripe/import",
  status: "/api/connect/stripe/status",
} as const;

/** Imports one server process accepts (defence in depth behind the presenter gate). Resets only on restart. */
export const STRIPE_IMPORTS_PER_PROCESS = 30;

/** Shown when the per-process import limit is reached. The counter only resets on a restart. */
export const STRIPE_LIMIT_MESSAGE = `Import limit reached for this server run (${STRIPE_IMPORTS_PER_PROCESS}). Restart the server to read again.`;

/** Most invoices one import reads (3 pages of 100). */
export const STRIPE_INVOICE_CAP = 300;

export const StripeImportRequestSchema = z.object({}).strict();

export const StripeBrandInvoicesSchema = z.object({
  /** Evidence-style id, stable per brand: `stripe_inv_<brandId>`. */
  id: z.string().min(1).max(80),
  type: z.literal("invoice"),
  source: z.literal("stripe"),
  brandId: z.string().min(1).max(40),
  brandName: z.string().min(1).max(80),
  /** How the brand was matched: the customer's email domain or the exact customer name. */
  matchedBy: z.enum(["domain", "name"]),
  /** "Invoice evidence: 3 invoices to Lumen Skincare, paid on average 41 days after due (from Stripe)" */
  detail: z.string().min(1).max(200),
  /** Invoices counted (open, paid, uncollectible; drafts and voided ones are skipped). */
  invoices: z.number().int().nonnegative(),
  paid: z.number().int().nonnegative(),
  /** Paid after the due date (at least one day late). */
  paidLate: z.number().int().nonnegative(),
  /** Not paid (open or uncollectible). */
  unpaid: z.number().int().nonnegative(),
  /** Not paid and past its due_date at import time (an invoice without a due_date is never overdue). */
  overdue: z.number().int().nonnegative(),
  /** Mean whole days between due date and payment over paid invoices (early = 0). null when none paid. */
  avgDaysLate: z.number().int().nonnegative().nullable(),
  /** Mean whole days late over the invoices paid late only. null when none was late. */
  lateAvgDays: z.number().int().positive().nullable(),
  /** Earliest invoice date (ISO). */
  firstAt: z.string(),
  /** Latest invoice or payment date (ISO). */
  lastAt: z.string(),
});
export type StripeBrandInvoices = z.infer<typeof StripeBrandInvoicesSchema>;

export const StripeImportResponseSchema = z.object({
  importedAt: z.string(),
  /** Invoices read from Stripe (at most STRIPE_INVOICE_CAP). */
  scanned: z.number().int().nonnegative(),
  /** True when Stripe had more invoices than the cap. */
  capped: z.boolean(),
  /** Drafts and voided invoices: not counted. */
  skipped: z.number().int().nonnegative(),
  /** One entry per matched brand, most invoices first. */
  brands: z.array(StripeBrandInvoicesSchema).max(50),
  /** Counted invoices whose customer matched no brand. A number only. */
  unmatchedInvoices: z.number().int().nonnegative(),
});
export type StripeImportResponse = z.infer<typeof StripeImportResponseSchema>;

export const StripeStatusResponseSchema = z.object({
  configured: z.boolean(),
  last: StripeImportResponseSchema.nullable(),
});
export type StripeStatusResponse = z.infer<typeof StripeStatusResponseSchema>;
