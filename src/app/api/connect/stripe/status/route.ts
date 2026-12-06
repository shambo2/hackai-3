// GET /api/connect/stripe/status: whether Stripe (test mode) is set up, plus the last import.
// Presenter only. Never returns the key or any part of it.
import { connection } from "next/server";
import type { StripeStatusResponse } from "@/lib/api/stripe";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";
import { lastStripeImport, stripeConfigured } from "@/lib/server/stripe-import";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    const configured = stripeConfigured();
    return json({ configured, last: configured ? lastStripeImport(db) : null } satisfies StripeStatusResponse);
  } catch (err) {
    return handleError(err);
  }
}
