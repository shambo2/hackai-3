import { useId, type ReactNode } from "react";
import { BRAND } from "@/config/brand";
import { cn } from "./cn";

/**
 * The Bridge mark: you (left) and the brand (right, glowing) joined by one arc; the warm
 * half is already walked. Track and "you" node use currentColor, so it follows the theme.
 * Same geometry as public/brand/mark-*.svg.
 */
export function BrandMark({ className }: { className?: string }) {
  const id = useId();
  const ember = `${id}-ember`;
  const halo = `${id}-halo`;
  return (
    <svg viewBox="4 24 120 76" aria-hidden="true" className={cn("h-[1.15em] w-auto shrink-0", className)}>
      <defs>
        <linearGradient id={ember} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffc08f" />
          <stop offset=".45" stopColor="#ff8f45" />
          <stop offset="1" stopColor="#d8561c" />
        </linearGradient>
        <radialGradient id={halo}>
          <stop offset="0" stopColor="#ff8f45" stopOpacity=".55" />
          <stop offset="1" stopColor="#ff8f45" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M20 76C20 34 100 34 100 76" fill="none" stroke="currentColor" strokeOpacity=".5" strokeWidth="9" strokeLinecap="round" />
      <path d="M20 76C20 55 40 44.5 60 44.5" fill="none" stroke={`url(#${ember})`} strokeWidth="9" strokeLinecap="round" />
      <circle cx="20" cy="76" r="10" fill="currentColor" />
      <circle cx="60" cy="44.5" r="7.5" fill={`url(#${ember})`} />
      <circle cx="100" cy="76" r="22" fill={`url(#${halo})`} />
      <circle cx="100" cy="76" r="12.5" fill={`url(#${ember})`} />
    </svg>
  );
}

/** Mark + wordmark, for page eyebrows. `suffix` adds muted text after it ("Brief"). `size="lead"` on the start and connect pages. */
export function BrandLockup({ suffix, size = "body", className }: { suffix?: ReactNode; size?: "body" | "lead"; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight text-ink", size === "lead" ? "text-lead" : "text-body", className)}>
      <BrandMark />
      <span className="lowercase">{BRAND.name}</span>
      {suffix ? <span className="font-medium text-caption text-ink-subtle">· {suffix}</span> : null}
    </span>
  );
}
