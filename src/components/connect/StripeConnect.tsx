"use client";

// Stripe invoices on /connect (PRD P1 "Invoices (Stripe)"). Hidden unless the server has a
// Stripe TEST key and the presenter session is unlocked. Shows per-brand counts and the
// average number of days late only.
import { useEffect, useState } from "react";
import type { StripeImportResponse } from "@/lib/api/stripe";
import { Button, Card, Chip, ErrorState, LiveRegion } from "@/components/ui";
import { SourceCard, SourceNextLink, type NextStep } from "./SourceCard";
import { useRevealOnResult } from "@/lib/client/reveal";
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

/** onResult: an import finished in this visit (not the last one loaded with the page). */
export function StripeConnect({ onResult, next }: { onResult?: () => void; next?: NextStep } = {}) {
  const { ref: resultRef, reveal } = useRevealOnResult();
  // false until the server says Stripe is set up (and the session is unlocked): render nothing.
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<StripeImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // An import finished in this visit (not the last one loaded with the page).
  const [fresh, setFresh] = useState(false);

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
      setFresh(true);
      onResult?.();
      reveal();
    } catch (e) {
      setError(stripeErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SourceCard
      id="stripe-title"
      title="Invoices from Stripe"
      chip="test mode"
      description="See which brands paid you, and how late."
      data-testid="stripe-connect"
    >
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
        <Card as="div" ref={resultRef} tone="raised" padding="md" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h4 className="text-body font-semibold text-ink text-pretty">{stripeHeadline(result)}</h4>
            {summary ? <p className="tabular text-caption text-ink-muted">{summary}</p> : null}
          </div>
          {result.brands.length ? (
            <ul className="flex flex-col gap-1" aria-label="Brands in your Stripe invoices">
              {result.brands.map((b) => {
                const chip = brandChip(b);
                return (
                  // Two columns on every row, so a chip always sits in the same place (or the slot stays empty).
                  <li key={b.id} className="grid grid-cols-1 items-start justify-items-start gap-x-4 gap-y-2 py-2 sm:grid-cols-[minmax(0,1fr)_auto]">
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
          {/* Only after an import in this visit: an old import shown at load is not a step forward. */}
          {next && fresh ? <SourceNextLink next={next} /> : null}
        </Card>
      ) : null}
    </SourceCard>
  );
}
