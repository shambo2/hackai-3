"use client";

import { useEffect, useMemo, useState } from "react";
import { Card, Icon, cn } from "@/components/ui";
import type { AiStep } from "@/lib/api/contracts";
import { AI_SOURCE_DETAIL, aiStepLabel, isDemoOnly, orderedSteps, showsStepDemoTag } from "@/lib/client/ai-steps";

/**
 * "What the AI did": one compact row under the board header. Each step is a few plain words
 * ("Matched 3 invoices"); tapping a step opens a small card with the model's reasons and,
 * honestly, where the output came from (live, cached, demo or plain code).
 */
export function AiStrip({ steps }: { steps: readonly AiStep[] }) {
  const ordered = useMemo(() => orderedSteps(steps), [steps]);
  const demoOnly = isDemoOnly(ordered);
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
  // The source (live, cached, demo, code) is honest but lives in each step's card, not in the headline row.
  return (
    // Never wraps: below 1400 px the labels shorten; anything still too long is clipped, not wrapped.
    <section aria-labelledby="ai-h" className="relative flex min-h-8 shrink-0 flex-nowrap items-center gap-2 max-[1399px]:gap-1.5">
      {/* Honesty: when every step is a demo template the label says so ("AI (demo):"). Cached and live stay in the cards. */}
      <h2 id="ai-h" className="shrink-0 whitespace-nowrap text-caption font-semibold text-ink-subtle">
        AI{demoOnly ? " (demo)" : ""}<span aria-hidden>:</span>
        <span className="sr-only"> what it did</span>
      </h2>
      {ordered.length ? (
        <ol className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden text-caption max-[1399px]:gap-0.5" aria-live="polite">
          {ordered.map((s, i) => (
            <li key={s.step} className="flex shrink-0 items-center gap-1 whitespace-nowrap max-[1399px]:gap-0.5">
              {i > 0 ? <Icon name="arrowRight" className="shrink-0 text-ink-subtle" aria-hidden /> : null}
              <button
                type="button"
                aria-expanded={openId === s.id}
                aria-controls="ai-detail"
                title={AI_SOURCE_DETAIL[s.source]}
                onClick={() => setOpenId((id) => (id === s.id ? null : s.id))}
                className={cn(
                  "inline-flex min-h-8 items-center rounded-sm px-1 font-semibold text-ink underline decoration-line-strong decoration-dotted underline-offset-4 hover:decoration-current",
                  openId === s.id && "bg-sunken",
                )}
              >
                <span className="max-[1399px]:hidden">{aiStepLabel(s)}</span>
                <span className="hidden max-[1399px]:inline">{aiStepLabel(s, true)}</span>
              </button>
              {showsStepDemoTag(s, ordered) ? <span className="text-caption text-ink-subtle">(demo)</span> : null}
            </li>
          ))}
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
          <p className="mt-1 text-micro text-ink-subtle">{AI_SOURCE_DETAIL[open.source]}</p>
          {open.details.length ? (
          <ul className="mt-2 flex flex-col gap-2">
            {open.details.map((d, i) => (
              <li key={i} className="text-caption text-pretty">
                <span className={cn("text-ink", open.step === "grounding" && "line-through decoration-danger")}>{d.text}</span>
                {d.reason ? <span className="block text-ink-muted">{d.reason}</span> : null}
              </li>
            ))}
          </ul>
          ) : null}
        </Card>
      ) : null}
    </section>
  );
}
