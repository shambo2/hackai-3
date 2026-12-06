"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/** Moves smaller than this (px) are rounding, not a phase change. */
const MIN_MOVE = 2;

/**
 * Newest-on-top columns without layout jumps. When something lands or grows above what the
 * viewer was looking at, the content would jump down (a layout shift). Instead:
 *
 * 1. In the same frame, the column's scroll offset absorbs the move, so nothing visibly moves.
 * 2. Next frame it scrolls back to the top: smoothly (the old items glide down and the new one
 *    slides in from above), or at once under prefers-reduced-motion.
 *
 * Browsers do not count scroll as layout shift, so planned phase changes (an answer arriving, the
 * brief landing, the offer check slotting in) glide and stop adding to CLS. A short spacer at the
 * end gives the column room to absorb the move when it barely overflows; it goes once the glide ends,
 * the user scrolls or taps in the column, a settle timeout passes, or the column unmounts.
 *
 * Only content at or above the visible top counts as a jump (see jumpDelta): growth further down
 * (the offer form opening) leaves the scroll alone. While an element marked data-glide-hold is in
 * the column (briefly, while it scrolls itself into view), no jump is taken and any queued or running
 * glide is cancelled.
 *
 * Applies only while the column is a scroller (overflow-y auto/scroll; the board at lg+). It always
 * ends at the top: the board's rule is that the newest news is in view. Anchors: the column's
 * direct children and every element marked data-glide-anchor (feed items).
 */
export function useScrollGlide(ref: RefObject<HTMLElement | null>): void {
  const last = useRef<WeakMap<Element, number> | null>(null);
  const spacer = useRef<HTMLElement | null>(null);
  const frame = useRef(0);
  const stopGlide = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    // Document order, so the first moved anchor is the one nearest the top.
    const anchors = Array.from(box.querySelectorAll(":scope > *, [data-glide-anchor]")).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== spacer.current && el.offsetParent !== null,
    );
    const boxTop = box.getBoundingClientRect().top;
    const tops = new WeakMap<Element, number>();
    for (const el of anchors) tops.set(el, el.getBoundingClientRect().top - boxTop + box.scrollTop);
    const prev = last.current;
    last.current = tops;
    // A part of the column is bringing itself into view (the offer form after a failed check): no jump,
    // and no glide already queued or running may pull the column back to the top under it.
    if (box.querySelector("[data-glide-hold]")) {
      cancelForHold({ frame, stopGlide, spacer }, cancelAnimationFrame);
      return;
    }
    if (!prev) return;
    const style = getComputedStyle(box);
    if (style.overflowY !== "auto" && style.overflowY !== "scroll") return;

    // How far the content jumped: the first anchor at or above the visible top that existed before and
    // moved. The first child sits below the column's top padding, so the padding counts as the top.
    const delta = jumpDelta(
      anchors.map((el) => ({ before: prev.get(el), now: tops.get(el) })),
      box.scrollTop + (parseFloat(style.paddingTop) || 0),
    );
    if (delta < MIN_MOVE) return;
    // A glide still running must not drop the spacer this new jump is about to lean on.
    stopGlide.current?.();
    stopGlide.current = null;

    // Room to absorb the jump: a temporary spacer at the very end (below everything, so nothing moves).
    // scrollHeight never reports less than the box, so a column that does not fill its box gets a
    // full box-height of slack on top of the jump; the spacer goes once the glide ends.
    const room = box.scrollHeight - box.clientHeight - box.scrollTop;
    if (room < delta) {
      const s = spacer.current ?? document.createElement("div");
      const had = s.parentNode ? s.offsetHeight : 0;
      s.setAttribute("aria-hidden", "true");
      s.style.cssText = `flex:none;pointer-events:none;height:${had + Math.ceil(delta) + box.clientHeight}px`;
      if (!s.parentNode) box.appendChild(s);
      spacer.current = s;
    }
    box.scrollTop += delta;

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // Two frames: the first paint must show the absorbed (unmoved) state, or an instant scroll back
    // under reduced motion would land before that paint and the jump would count after all.
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(() => {
        stopGlide.current?.();
        stopGlide.current = startGlide(box, Boolean(reduce), () => {
          spacer.current?.remove();
          spacer.current = null;
        });
      });
    });
  });

  // Unmount: no frame, timer or listener outlives the column, and the spacer goes with it.
  useLayoutEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      stopGlide.current?.();
      stopGlide.current = null;
      spacer.current?.remove();
      spacer.current = null;
    },
    [],
  );
}

/**
 * The jump to absorb, from anchors in document order (content coordinates, before and now). Only
 * anchors whose previous top was at or above the column's visible top (`visibleTop`: scrollTop plus
 * the column's top padding) count: content
 * landing or growing there pushes what the viewer sees. Growth at or below the visible top (a form
 * opening inside the brief, which moves the Answers section under it) is never a jump: nothing is
 * absorbed and no glide runs, so the form stays where the viewer is looking. Returns 0 for no jump.
 * Exported for tests.
 */
export function jumpDelta(anchors: ReadonlyArray<{ before: number | undefined; now: number | undefined }>, visibleTop: number): number {
  for (const { before, now } of anchors) {
    if (before === undefined || now === undefined) continue;
    if (before > visibleTop + 1) continue;
    if (Math.abs(now - before) >= MIN_MOVE) return now - before;
  }
  return 0;
}

/**
 * The hold branch: cancel the queued frame, stop a running glide and drop the temporary spacer (the
 * glide that would have removed it will not run). Exported for tests; refs and the frame canceller
 * are passed in so it runs without a DOM.
 */
export function cancelForHold(
  refs: { frame: { current: number }; stopGlide: { current: (() => void) | null }; spacer: { current: { remove(): void } | null } },
  cancelFrame: (id: number) => void,
): void {
  cancelFrame(refs.frame.current);
  refs.stopGlide.current?.();
  refs.stopGlide.current = null;
  refs.spacer.current?.remove();
  refs.spacer.current = null;
}

/** Longest a smooth glide may take before the spacer goes anyway (ms). Longer where scrollend
 * reports the real end; the timer is only a backstop there. */
export const GLIDE_SETTLE_MS = { scrollend: 1500, fallback: 800 } as const;

/**
 * Scrolls `box` back to the top and calls `finish` once: when the glide reaches the top, when the
 * user takes over (wheel, touch, pointer or key in the column), or after GLIDE_SETTLE_MS at the
 * latest (at once under reduced motion, where the scroll back is instant). Returns a stop function
 * that removes the listeners and the timer without calling `finish`. Exported for tests.
 */
export function startGlide(box: HTMLElement, reduce: boolean, finish: () => void): () => void {
  const USER = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  // Backstop timer; `end` only ever runs later (timer or event), after everything below is set up.
  const timer = setTimeout(end, reduce ? 0 : "onscrollend" in box ? GLIDE_SETTLE_MS.scrollend : GLIDE_SETTLE_MS.fallback);
  const stop = () => {
    clearTimeout(timer);
    box.removeEventListener("scrollend", onEnd);
    for (const t of USER) box.removeEventListener(t, end);
  };
  function end() {
    stop();
    finish();
  }
  // A scrollend away from the top is a step of the smooth glide or the user; wait for the next one.
  function onEnd() {
    if (box.scrollTop <= 0) end();
  }
  box.addEventListener("scrollend", onEnd);
  for (const t of USER) box.addEventListener(t, end, { passive: true });
  box.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  return stop;
}
