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
import { RemovedLines } from "@/components/brief/BriefList";
import { AI_SOURCE_DETAIL, aiStepLabel, isDemoOnly, orderedSteps, showsStepDemoTag } from "@/lib/client/ai-steps";

/**
 * "What the AI did": one line of plain small text under the board's title, in pipeline order.
 * Each step is a few plain words ("Matched 3 invoices"); its card holds the model's reasons and,
 * honestly, where the output came from (live, cached, demo or plain code). The grounding step
 * ("Dropped 1 line with no source") is the one red item: its card shows the struck-through lines,
 * labelled "removed: no source", so the brief itself stays clean and the check stays in view.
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
    <section aria-labelledby="ai-h" className="relative flex min-h-9 w-fit max-w-full shrink-0 flex-nowrap items-center gap-2 max-[1399px]:gap-1.5 max-sm:flex-wrap">
      {/* Honesty: when every step is a demo template, the label itself says so ("AI (demo):"). Cached and live stay in the cards. */}
      <h2 id="ai-h" className="shrink-0 whitespace-nowrap text-caption font-semibold text-ink-subtle">
        AI{demoOnly ? " (demo)" : ""}<span aria-hidden>:</span>
        <span className="sr-only"> what it did</span>
      </h2>
      {ordered.length ? (
        <ol className="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden text-caption max-[1399px]:gap-0.5 max-lg:overflow-x-auto max-lg:[scrollbar-width:none] max-sm:flex-wrap max-sm:overflow-visible" aria-live="polite">
          {ordered.map((s, i) => (
            <li key={s.step} className="flex shrink-0 items-center gap-1 whitespace-nowrap max-[1399px]:gap-0.5">
              {i > 0 ? (
                <span className="px-0.5 text-ink-subtle" aria-hidden>
                  ·
                </span>
              ) : null}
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
  const dropped = step.step === "grounding" && step.details.length > 0;
  // 1280 x 720 keeps a short form for long labels, but "Drafted 4 lines" fits (about 40 px spare), so it stays whole.
  const short = step.step === "synthesizeBrief" ? full : aiStepLabel(step, true);

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        data-state={open ? "open" : "closed"}
        className={cn(
          // Plain small text, not a link row: underline only on hover and while open.
          "relative inline-flex min-h-8 items-center gap-1.5 rounded-full px-1.5 decoration-current underline-offset-4 transition-colors hover:underline max-[1399px]:px-1 data-[state=open]:underline",
          // One colour class only (both would let the cascade pick). The dropped step reads in full-strength
          // ink with a red shield: it stands out from the muted steps without taking Share brief's orange.
          dropped ? "font-semibold text-ink" : "font-medium text-ink-muted hover:text-ink data-[state=open]:text-ink",
          // Hit area: at least 44 px tall on touch.
          "after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2 after:content-['']",
        )}
        {...getReferenceProps()}
      >
        {dropped ? <Icon name="shield" className="shrink-0 text-danger" /> : null}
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
                {dropped ? (
                  <div className="mt-3">
                    <RemovedLines lines={step.details} />
                  </div>
                ) : step.details.length ? (
                  <ul className="mt-2 flex flex-col gap-2">
                    {step.details.map((d, i) => (
                      <li key={i} className="text-caption text-pretty">
                        <span className="text-ink">{d.text}</span>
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
