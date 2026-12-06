"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Scroll a result into view once, right after an action in this visit produced it. A result that
 * was already there when the page loaded never scrolls: only `reveal()` arms the next scroll.
 * `block: "nearest"` moves the page as little as possible; reduced motion jumps instead of gliding.
 */
export function useRevealOnResult<T extends HTMLElement = HTMLElement>() {
  const ref = useRef<T>(null);
  const pending = useRef(false);
  const reveal = useCallback(() => {
    pending.current = true;
  }, []);

  // No deps: runs after every render, but only acts once the armed result has mounted.
  useEffect(() => {
    if (!pending.current || !ref.current) return;
    pending.current = false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ref.current.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  });

  return { ref, reveal };
}
