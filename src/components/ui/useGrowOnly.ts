"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Reserve the slot: the element may grow but never shrinks back while `phase` stays the same.
 * For a card pinned under a flexible neighbour (the board's warm-paths card under the map):
 * when a caption gets shorter ("passed it on. Waiting for…" becomes "answered"), the card keeps
 * its height, so the card does not drop and the map does not jump (no layout shift).
 * A new `phase` releases the reservation.
 */
export function useGrowOnly(ref: RefObject<HTMLElement | null>, phase: unknown = null): void {
  const max = useRef({ phase, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (max.current.phase !== phase) {
      max.current = { phase, height: 0 };
      el.style.minHeight = "";
    }
    const h = el.getBoundingClientRect().height;
    if (h > max.current.height) max.current.height = h;
    if (h < max.current.height) el.style.minHeight = `${max.current.height}px`;
  });
}
