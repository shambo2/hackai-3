// Stripe invoices on /connect (PRD P1 "Invoices (Stripe)", docs/DECISIONS.md 2026-12-06).
// Reads the presenter's test-mode invoices, matches customers to seeded brands and stores
// per-brand aggregates in app_state (key STRIPE_STATE_KEY). Nothing here touches evidence,
// ties, checks or the LLM inputs, so insider scoring and the Lumen board cannot change.
// app_state is wiped by `npm run seed` and /admin reset, so a reset clears the import too.
import { StripeImportResponseSchema, type StripeImportResponse } from "@/lib/api/stripe";
import type { Db } from "@/lib/db/open";
import { getAppState, listBrands, setAppState } from "@/lib/db/queries";
import { fetchStripeInvoices, StripeFetchError, summarizeInvoices, type FetchLike } from "@/lib/sources/stripe/invoices";
import { stripeTestKey } from "@/lib/sources/stripe/key";
import { ApiFailure } from "./errors";

export const STRIPE_STATE_KEY = "stripe_invoices";

/** Imports one server process accepts (defence in depth behind the presenter gate). */
export const STRIPE_IMPORTS_PER_PROCESS = 30;

const g = globalThis as unknown as { __stripeImport?: { busy: boolean; count: number } };
const state = () => (g.__stripeImport ??= { busy: false, count: 0 });

export function resetStripeImportLimitsForTests(): void {
  g.__stripeImport = { busy: false, count: 0 };
}

/** True when STRIPE_SECRET_KEY holds a test-mode key. A live key counts as not set up. */
export function stripeConfigured(): boolean {
  return stripeTestKey() !== null;
}

export const STRIPE_NOT_SET_UP = "Stripe is not set up on this server.";

export async function importStripeInvoices(db: Db, opts: { fetch?: FetchLike; now?: Date } = {}): Promise<StripeImportResponse> {
  const key = stripeTestKey();
  if (!key) throw new ApiFailure("unavailable", STRIPE_NOT_SET_UP);
  const s = state();
  if (s.busy) throw new ApiFailure("conflict", "A Stripe import is already running.");
  if (s.count >= STRIPE_IMPORTS_PER_PROCESS) throw new ApiFailure("rate_limited", "Too many Stripe imports. Restart the server to continue.");
  s.busy = true;
  s.count += 1;
  try {
    let fetched;
    try {
      fetched = await fetchStripeInvoices(key, { fetch: opts.fetch });
    } catch (err) {
      if (err instanceof StripeFetchError) {
        // Status only: never the key, the URL or Stripe's response body.
        console.error(`[stripe] import failed: ${err.status === 0 ? "no answer" : `status ${err.status}`}`);
        throw new ApiFailure("unavailable", err.status === 401 ? "Stripe did not accept the test key." : "Stripe did not answer. Try again in a moment.");
      }
      throw err;
    }
    const now = opts.now ?? new Date();
    const brands = listBrands(db)
      .filter((b) => b.kind !== "manager")
      .map((b) => ({ id: b.id, name: b.name, domain: b.domain }));
    const summary = summarizeInvoices(fetched.invoices, brands, now);
    const result: StripeImportResponse = StripeImportResponseSchema.parse({
      importedAt: now.toISOString(),
      scanned: fetched.invoices.length,
      capped: fetched.capped,
      skipped: summary.skipped,
      brands: summary.brands,
      unmatchedInvoices: summary.unmatchedInvoices,
    });
    // A new import replaces the last one.
    setAppState(db, STRIPE_STATE_KEY, JSON.stringify(result));
    return result;
  } finally {
    s.busy = false;
  }
}

/** The last stored import, or null (none yet, or unreadable). */
export function lastStripeImport(db: Db): StripeImportResponse | null {
  const raw = getAppState(db, STRIPE_STATE_KEY);
  if (!raw) return null;
  try {
    const parsed = StripeImportResponseSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
