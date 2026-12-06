"use client";

// Stripe invoices on /connect (PRD P1 "Invoices (Stripe)"). Hidden unless the server has a
// Stripe TEST key and the presenter session is unlocked. Shows per-brand counts and the
// average number of days late only.
import { useEffect, useState } from "react";
import type { StripeImportResponse } from "@/lib/api/stripe";
import { Button, Card, Chip, ErrorState, LiveRegion } from "@/components/ui";
import {
  brandChip,
  brandLine,
  getStripeStatus,
  importStripeInvoices,
  stripeErrorMessage,
  stripeHeadline,
  stripeSummary,
} from "@/lib/client/stripe";

const CHIP_COLOR = { warning: "var(--danger)", success: "var(--success)" } as const;
const CHIP_ICON = { warning: "clock", success: "check" } as const;

export function StripeConnect() {
  // false until the server says Stripe is set up (and the session is unlocked): render nothing.
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StripeImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    getStripeStatus(ctrl.signal)
      .then((s) => {
        setReady(s.configured);
        if (s.last) setResult(s.last);
      })
      .catch(() => {
        // Locked, offline or not set up: keep the section hidden.
      });
    return () => ctrl.abort();
  }, []);

  if (!ready) return null;
  const summary = result ? stripeSummary(result) : null;

  async function onImport() {
    setBusy(true);
    setError(null);
    try {
      setResult(await importStripeInvoices());
    } catch (e) {
      setError(stripeErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" tone="glass" padding="lg" aria-labelledby="stripe-title" className="flex flex-col gap-5" data-testid="stripe-connect">
      <div className="flex flex-col gap-1">
        <h2 id="stripe-title" className="text-title font-semibold text-ink">
          Invoices from Stripe
        </h2>
        <p className="text-caption text-ink-muted text-pretty">Test mode. See which brands paid you, and how late.</p>
      </div>

      <Button
        type="button"
        variant="secondary"
        size="lg"
        fullWidth
        iconStart="invoice"
        loading={busy}
        loadingLabel="Reading invoices…"
        disabled={busy}
        onClick={() => void onImport()}
      >
        {result ? "Read invoices again" : "Connect Stripe (test mode)"}
      </Button>

      {error ? <ErrorState layout="inline" icon="alert" title="Couldn't read Stripe invoices" description={error} /> : null}

      <LiveRegion message={result ? [stripeHeadline(result), stripeSummary(result)].filter(Boolean).join(". ") + "." : ""} />

      {result ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h3 className="text-lead font-semibold text-ink">{stripeHeadline(result)}</h3>
            {summary ? <p className="tabular text-caption text-ink-muted">{summary}</p> : null}
          </div>
          {result.brands.length ? (
            <ul className="flex flex-col gap-1" aria-label="Brands in your Stripe invoices">
              {result.brands.map((b) => {
                const chip = brandChip(b);
                return (
                  <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
                    <p className="min-w-0 text-body text-ink text-pretty [overflow-wrap:anywhere]">{brandLine(b)}</p>
                    {chip ? (
                      <Chip fit color={CHIP_COLOR[chip.tone]} icon={CHIP_ICON[chip.tone]}>
                        {chip.label}
                      </Chip>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : result.scanned > 0 ? (
            <p className="text-body text-ink-muted text-pretty">
              Invoices are matched by the customer&apos;s email domain or exact brand name.
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
