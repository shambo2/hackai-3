import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export type ThemeName = "board" | "light" | "dark" | "auto";

export interface ThemeProps extends HTMLAttributes<HTMLDivElement> {
  /** board: dark projector board. auto: light, follows the OS to dark. */
  theme: ThemeName;
  /** Page root: fills the viewport and paints the page background (the ambient field behind the glass). */
  root?: boolean;
}

/** Scopes design tokens to a subtree. Wrap each page in one root Theme. */
export function Theme({ theme, root = false, className, ...rest }: ThemeProps) {
  return (
    <div
      data-theme={theme}
      data-theme-root={root || undefined}
      className={cn("text-ink", root ? "field min-h-dvh" : "bg-bg", className)}
      {...rest}
    />
  );
}
