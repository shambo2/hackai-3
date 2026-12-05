"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, Icon, cn } from "@/components/ui";
import type { AiStep } from "@/lib/api/contracts";
import { AI_SOURCE_LABEL, aiStepLabel, orderedSteps, sharedSource } from "@/lib/client/ai-steps";

/**
 * "What the AI did": one compact row under the board header. Each step is a few plain words
 * ("Matched 3 invoices"); a step with details opens a small card with the model's reasons.
 * The source is honest: one label for the row when the model steps agree, else per step.
 */
export function AiStrip({ steps }: { steps: readonly AiStep[] }) {
  const ordered = useMemo(() => orderedSteps(steps), [steps]);
  const shared = sharedSource(ordered);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = ordered.find((s) => s.id === openId) ?? null;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // The row keeps its height from the first paint, so the map under it never moves.
  return (
    <section aria-labelledby="ai-h" className="relative flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
      {/* One line on a 1280 projector: the heading shows from 1536 px up, the source label always. */}
      <h2 id="ai-h" className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle max-[1535px]:sr-only">
        What the AI did
      </h2>
      {shared ? (
        <span className="order-last text-caption text-ink-subtle">
          <span className="sr-only">AI source: </span>
          all {shared}
        </span>
      ) : null}
      {ordered.length ? (
        <ol className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 text-caption" aria-live="polite">
          {ordered.map((s, i) => {
            const label = aiStepLabel(s);
            const source = !shared || s.source === "code" ? AI_SOURCE_LABEL[s.source] : null;
            return (
              <li key={s.step} className="flex items-center gap-1">
                {i > 0 ? <Icon name="arrowRight" className="shrink-0 text-ink-subtle" aria-hidden /> : null}
                {s.details.length ? (
                  <button
                    type="button"
                    aria-expanded={openId === s.id}
                    aria-controls="ai-detail"
                    onClick={() => setOpenId((id) => (id === s.id ? null : s.id))}
                    className={cn(
                      "inline-flex min-h-8 items-center rounded-sm px-1 font-semibold text-ink underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-current",
                      openId === s.id && "bg-sunken",
                    )}
                  >
                    {label}
                  </button>
                ) : (
                  <span className="inline-flex min-h-8 items-center px-1 font-semibold text-ink">{label}</span>
                )}
                {source ? <span className="text-micro text-ink-subtle">({source})</span> : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <span className="text-caption text-ink-subtle">Starting…</span>
      )}

      {open ? (
        <Card id="ai-detail" tone="raised" padding="sm" className="absolute left-0 top-full z-20 mt-2 w-[min(36rem,100%)]">
          <div className="flex items-start justify-between gap-3">
            <p className="text-caption font-semibold text-ink text-pretty">{open.summary}</p>
            <button type="button" onClick={() => setOpenId(null)} aria-label="Close" className="-m-1 inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:text-ink">
              <Icon name="x" />
            </button>
          </div>
          <ul className="mt-2 flex flex-col gap-2">
            {open.details.map((d, i) => (
              <li key={i} className="text-caption text-pretty">
                <span className={cn("text-ink", open.step === "grounding" && "line-through decoration-danger")}>{d.text}</span>
                {d.reason ? <span className="block text-ink-muted">{d.reason}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </section>
  );
}
