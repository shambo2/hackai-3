"use client";

import { useSyncExternalStore } from "react";

/**
 * True while the media query matches. Server render and first hydration pass use `fallback`
 * (default false), then the real value, so there is no hydration mismatch.
 */
export function useMediaQuery(query: string, fallback = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : fallback),
    () => fallback,
  );
}

/** Board on a projector-height screen (1280 x 720, 1440 x 900): desktop layout, under 1000 px tall. */
export const SHORT_BOARD_QUERY = "(min-width: 1024px) and (max-height: 999px)";
