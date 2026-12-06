// POST /api/connect/stripe/import (PRD P1 "Invoices (Stripe)"): reads the presenter's Stripe
// TEST-mode invoices and returns per-brand aggregates. Presenter only (session cookie or admin
// header). 503 "not set up" when STRIPE_SECRET_KEY is missing or not a test key. The response
// and the stored row hold counts, average days late and dates only.
import { StripeImportRequestSchema, type StripeImportResponse } from "@/lib/api/stripe";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";
import { importStripeInvoices, STRIPE_NOT_SET_UP, stripeConfigured } from "@/lib/server/stripe-import";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    if (!stripeConfigured()) return errorResponse("unavailable", STRIPE_NOT_SET_UP);
    const body = await parseBody(req, StripeImportRequestSchema);
    if (!body.ok) return body.response;
    return json((await importStripeInvoices(db)) satisfies StripeImportResponse);
  } catch (err) {
    return handleError(err);
  }
}
