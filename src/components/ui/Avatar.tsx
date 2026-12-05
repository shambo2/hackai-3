import type { HTMLAttributes } from "react";
import { cn } from "./cn";

const hues = ["blue", "jade", "pink", "lilac", "sand", "cyan"] as const;

/** Stable 32-bit FNV-1a hash, so a name always gets the same colour. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function avatarHue(seed: string): (typeof hues)[number] {
  return hues[hashString(seed) % hues.length];
}

/** Letters and digits only, by code point, so emoji never split into half surrogates. */
const glyphs = (part: string) => Array.from(part).filter((c) => /[\p{L}\p{N}]/u.test(c));

export function initials(name: string): string {
  const parts = name
    .trim()
    .replace(/^@/, "")
    .split(/[\s._-]+/)
    .map(glyphs)
    .filter((g) => g.length > 0);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).join("").toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export type AvatarSize = "sm" | "md" | "lg" | "xl";
const sizes: Record<AvatarSize, string> = {
  sm: "size-7 text-[0.75rem]",
  md: "size-9 text-[0.875rem]",
  lg: "size-12 text-[1.125rem]",
  xl: "size-16 text-[1.5rem]",
};

export interface AvatarProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  name: string;
  /** Seed for the colour; defaults to name. Use the creator id for stability. */
  seed?: string;
  size?: AvatarSize;
  /** Warm ring: this person is on the live path. */
  ring?: "none" | "live" | "you";
  /** Hide from assistive tech when the name is already printed next to it. */
  decorative?: boolean;
}

/** Initials avatar with a deterministic categorical colour. */
export function Avatar({ name, seed, size = "md", ring = "none", decorative, className, style, ...rest }: AvatarProps) {
  const hue = avatarHue(seed ?? name);
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold tracking-tight",
        sizes[size],
        ring === "live" && "outline-2 outline-offset-2 outline-accent outline-solid",
        ring === "you" && "outline-2 outline-offset-2 outline-ink outline-solid",
        className,
      )}
      style={{
        // Initials in ink (>= 7:1 for the projector); the hue lives in the fill and hairline.
        color: "var(--ink)",
        background: `color-mix(in srgb, var(--cat-${hue}) 24%, var(--raised))`,
        boxShadow: `inset 0 0 0 1px color-mix(in oklab, var(--cat-${hue}) 40%, transparent)`,
        ...style,
      }}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
      {...rest}
    >
      {initials(name)}
    </span>
  );
}
