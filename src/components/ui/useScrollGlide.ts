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
 * end gives the column room to absorb the move when it barely overflows; it goes once the glide ends.
 *
 * Applies only while the column is a scroller (overflow-y auto/scroll; the board at lg+). It always
 * ends at the top: the board's rule is that the newest news is in view. Anchors: the column's
 * direct children and every element marked data-glide-anchor (feed items).
 */
export function useScrollGlide(ref: RefObject<HTMLElement | null>): void {
  const last = useRef<WeakMap<Element, number> | null>(null);
  const spacer = useRef<HTMLElement | null>(null);
  const frame = useRef(0);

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
        const done = () => {
          if (box.scrollTop > 0) return;
          spacer.current?.remove();
          spacer.current = null;
        };
        if (!reduce && "onscrollend" in box) box.addEventListener("scrollend", done, { once: true });
        box.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        if (reduce || !("onscrollend" in box)) setTimeout(done, reduce ? 0 : 800);
      });
    });
  });

  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), []);
}
