"use client";

import { useMemo, useRef, useState } from "react";
import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  safePolygon,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
} from "@floating-ui/react";
import { Icon, cn } from "@/components/ui";
import type { AiStep } from "@/lib/api/contracts";
import { AI_SOURCE_DETAIL, aiStepLabel, isDemoOnly, orderedSteps, showsStepDemoTag } from "@/lib/client/ai-steps";

/**
 * "What the AI did": one compact row under the board header, in pipeline order. Each step is a
 * few plain words ("Matched 3 invoices"); its card holds the model's reasons and, honestly, where
 * the output came from (live, cached, demo or plain code).
 *
 * The card is a real popover (Floating UI, same model as CitationMark): tap or click toggles it,
 * keyboard focus opens it, mouse hover previews it, Escape or a tap outside closes it. It is
 * portalled to <body>, so the strip keeps its one-line height and the map under it never moves.
 * Only one card is open at a time. Opened from the keyboard, Escape (or the close button) puts
 * focus back on its step; opened by a pointer, Escape leaves no focus ring behind.
 */
export function AiStrip({ steps }: { steps: readonly AiStep[] }) {
  const ordered = useMemo(() => orderedSteps(steps), [steps]);
  const demoOnly = isDemoOnly(ordered);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    // Never wraps from 640 px up: below 1400 px the labels shorten; anything still too long is clipped
    // on the board (lg+) and swipes sideways on a tablet. On a phone (< 640 px) whole steps wrap onto
    // more lines, so no label is cut ("Matched 6 r…").
    <section aria-labelledby="ai-h" className="glass relative flex min-h-11 w-fit max-w-full shrink-0 flex-nowrap items-center gap-2 rounded-full pr-2 pl-4 max-[1399px]:gap-1.5 max-[1399px]:pl-3 max-sm:flex-wrap max-sm:rounded-lg max-sm:py-1">
      {/* Honesty: when every step is a demo template, the label itself says so ("AI (demo):"). Cached and live stay in the cards. */}
      <h2 id="ai-h" className="shrink-0 whitespace-nowrap text-caption font-semibold text-ink-subtle">
        AI{demoOnly ? " (demo)" : ""}<span aria-hidden>:</span>
        <span className="sr-only"> what it did</span>
      </h2>
      {ordered.length ? (
        <ol className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden text-caption max-[1399px]:gap-0.5 max-lg:overflow-x-auto max-lg:[scrollbar-width:none] max-sm:flex-wrap max-sm:overflow-visible" aria-live="polite">
          {ordered.map((s, i) => (
            <li key={s.step} className="flex shrink-0 items-center gap-1 whitespace-nowrap max-[1399px]:gap-0.5">
              {i > 0 ? <Icon name="arrowRight" className="shrink-0 text-ink-subtle" aria-hidden /> : null}
              <AiStepButton step={s} open={openId === s.id} onOpenChange={(next) => setOpenId((id) => (next ? s.id : id === s.id ? null : id))} />
              {showsStepDemoTag(s, ordered) ? <span className="text-caption text-ink-subtle">(demo)</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <span className="text-caption text-ink-subtle">Starting…</span>
      )}
    </section>
  );
}

/**
 * Was the card opened by a pointer (hover, mouse click, tap) rather than the keyboard? Tab focus
 * opens with reason "focus"; Enter or Space on the step fires a click with detail 0 (no pointer).
 * Exported for tests.
 */
export function openedByPointer(event: Event | undefined, reason: string | undefined): boolean {
  if (reason === "focus") return false;
  if (reason === "click" && event && "detail" in event && (event as UIEvent).detail === 0) return false;
  return true;
}

function AiStepButton({ step, open, onOpenChange }: { step: AiStep; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [theme, setTheme] = useState<string | undefined>(undefined);
  // Elements held in state (not refs) so nothing ref-like is read in render.
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [card, setCard] = useState<HTMLDivElement | null>(null);
  // Opened by a pointer (tap, click, hover)? Then closing it with Escape must not leave a keyboard
  // focus ring on the step: Chrome turns :focus-visible on at the first key press.
  const [byPointer, setByPointer] = useState(false);
  // True only while we hand focus back to the step ourselves: that focus must not reopen the card.
  const refocusing = useRef(false);
  // Next frame, once the card has closed (and Floating UI has seen the Escape).
  const focusStep = () =>
    requestAnimationFrame(() => {
      refocusing.current = true;
      anchor?.focus();
      refocusing.current = false;
    });

  const { floatingStyles, context } = useFloating({
    open,
    elements: { reference: anchor, floating: card },
    onOpenChange(next, event, reason) {
      if (next && reason === "focus" && refocusing.current) return;
      if (next) setByPointer(openedByPointer(event, reason));
      else if (reason === "escape-key") {
        // Opened by a pointer: drop focus so no keyboard ring stays on the step.
        if (byPointer) anchor?.blur();
        // Opened from the keyboard: focus goes back to the step (not to <body>).
        else focusStep();
      }
      if (next) {
        // The card is portalled: copy the strip's theme (board, admin) so tokens resolve.
        const el = event?.target instanceof Element ? event.target : anchor;
        setTheme(el?.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined);
      }
      onOpenChange(next);
    },
    placement: "bottom-start",
    strategy: "fixed",
    middleware: [offset(8), flip({ padding: 12, fallbackPlacements: ["top-start"] }), shift({ padding: 12 })],
    whileElementsMounted: autoUpdate,
  });

  const hover = useHover(context, { mouseOnly: true, delay: { open: 120, close: 100 }, handleClose: safePolygon() });
  const focus = useFocus(context, { visibleOnly: true });
  // A second explicit tap closes; a click after a hover-open keeps it open.
  const click = useClick(context, { toggle: true, stickIfOpen: true });
  const dismiss = useDismiss(context, { outsidePressEvent: "pointerdown", escapeKey: true });
  // Non-modal dialog: Floating UI wires aria-haspopup, aria-expanded and aria-controls to the real card.
  const role = useRole(context, { role: "dialog" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, click, dismiss, role]);

  const full = aiStepLabel(step);
  // 1280 x 720 keeps a short form for long labels, but "Drafted 4 lines" fits (about 40 px spare), so it stays whole.
  const short = step.step === "synthesizeBrief" ? full : aiStepLabel(step, true);

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        data-state={open ? "open" : "closed"}
        className={cn(
          "inline-flex min-h-8 items-center rounded-full px-1.5 font-semibold text-ink underline decoration-[color-mix(in_oklab,var(--ink)_30%,transparent)] decoration-dotted underline-offset-4 transition-colors hover:bg-[color-mix(in_oklab,var(--ink)_8%,transparent)] hover:decoration-current max-[1399px]:px-1",
          "data-[state=open]:bg-[color-mix(in_oklab,var(--ink)_10%,transparent)] data-[state=open]:decoration-current",
        )}
        {...getReferenceProps()}
      >
        {short === full ? (
          full
        ) : (
          <>
            <span className="max-[1399px]:hidden">{full}</span>
            <span className="hidden max-[1399px]:inline">{short}</span>
          </>
        )}
      </button>
      {open ? (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} initialFocus={-1} returnFocus={false}>
            <div
              ref={setCard}
              style={floatingStyles}
              data-theme={theme}
              aria-label={full}
              className="z-[1000] w-[min(36rem,calc(100vw-24px))] bg-transparent font-sans"
              {...getFloatingProps()}
            >
              {/* Floating UI owns the outer id (aria-controls points at it); #ai-detail names the card for tests. */}
              <div id="ai-detail" className="glass motion-toast rounded-lg p-4 text-left text-ink">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-caption font-semibold text-ink text-pretty">{step.summary}</p>
                  <button
                    type="button"
                    onClick={(e) => {
                      onOpenChange(false);
                      // Pressed from the keyboard (a click with no pointer detail): back to the step.
                      if (e.detail === 0) focusStep();
                    }}
                    aria-label="Close"
                    className="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-[color-mix(in_oklab,var(--ink)_8%,transparent)] hover:text-ink"
                  >
                    <Icon name="x" />
                  </button>
                </div>
                <p className="mt-1 text-micro text-ink-subtle">{AI_SOURCE_DETAIL[step.source]}</p>
                {step.details.length ? (
                  <ul className="mt-2 flex flex-col gap-2">
                    {step.details.map((d, i) => (
                      <li key={i} className="text-caption text-pretty">
                        <span className={cn("text-ink", step.step === "grounding" && "line-through decoration-danger")}>{d.text}</span>
                        {d.reason ? <span className="block text-ink-muted">{d.reason}</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      ) : null}
    </>
  );
}
