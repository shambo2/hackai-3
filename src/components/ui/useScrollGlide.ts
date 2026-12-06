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
 * Applies only while the column is a scroller (overflow-y auto/scroll; the board at lg+). It always
 * ends at the top: the board's rule is that the newest news is in view. Anchors: the column's
 * direct children and every element marked data-glide-anchor (feed items).
 *
 * One exception: while someone is typing in a field inside the column (the offer box), the jump is
 * absorbed but the glide back waits until focus leaves the column (or the next jump). A field and
 * its buttons must never slide out from under the presenter's pointer between two clicks.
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
    if (!prev) return;
    const overflow = getComputedStyle(box).overflowY;
    if (overflow !== "auto" && overflow !== "scroll") return;

    // How far the content jumped: the first anchor (from the top) that existed before and moved.
    let delta = 0;
    for (const el of anchors) {
      const before = prev.get(el);
      const now = tops.get(el);
      if (before === undefined || now === undefined) continue;
      if (Math.abs(now - before) >= MIN_MOVE) {
        delta = now - before;
        break;
      }
    }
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
    cancelAnimationFrame(frame.current);
    const glide = () => {
      stopGlide.current?.();
      stopGlide.current = startGlide(box, Boolean(reduce), () => {
        spacer.current?.remove();
        spacer.current = null;
      });
    };
    const field = typingField(box, document.activeElement);
    if (field) {
      // Focus moving to a button in the same column (Check this offer) must not start a scroll
      // between that button's press and its click: the glide then waits for the next jump.
      const onOut = (e: FocusEvent) => {
        stopGlide.current = null;
        const next = e.relatedTarget;
        if (next instanceof Node && box.contains(next)) return;
        glide();
      };
      field.addEventListener("focusout", onOut, { once: true });
      stopGlide.current = () => field.removeEventListener("focusout", onOut);
      return;
    }
    // Two frames: the first paint must show the absorbed (unmoved) state, or an instant scroll back
    // under reduced motion would land before that paint and the jump would count after all.
    frame.current = requestAnimationFrame(() => {
      frame.current = requestAnimationFrame(glide);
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

/** Text inputs that take typing (not buttons, radios, checkboxes, ranges or colour pickers). */
const NON_TEXT_INPUTS = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

/**
 * The focused element when it is an enabled, visible text field inside `box` (someone is typing
 * there), else null. Exported for tests; takes the focused element so it runs without a DOM.
 */
export function typingField(box: { contains(node: Node | null): boolean }, active: Element | null): HTMLElement | null {
  if (!active || !box.contains(active)) return null;
  const el = active as HTMLElement & { disabled?: boolean; type?: string };
  const tag = el.tagName;
  const isText = tag === "TEXTAREA" || (tag === "INPUT" && !NON_TEXT_INPUTS.has((el.type ?? "text").toLowerCase())) || el.isContentEditable === true;
  if (!isText || el.disabled || el.offsetParent === null) return null;
  return el;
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
