import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "tap";

const base =
  "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold " +
  "transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-standard " +
  "active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 aria-busy:cursor-progress";
// Disabled dims; loading stays full strength so the label stays readable.
const dimWhenDisabled = "disabled:opacity-45";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-accent-ink shadow-1 hover:bg-[color-mix(in_oklab,var(--accent)_88%,white)] " +
    "active:bg-[color-mix(in_oklab,var(--accent)_90%,black)]",
  secondary:
    "bg-raised text-ink border border-line-strong/60 shadow-1 hover:border-line-strong hover:bg-[color-mix(in_oklab,var(--raised)_92%,var(--ink))]",
  ghost: "text-ink-muted hover:text-ink hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)]",
  danger:
    "text-danger border border-[color-mix(in_oklab,var(--danger)_55%,transparent)] hover:bg-[color-mix(in_oklab,var(--danger)_12%,transparent)]",
};

// sm keeps a 32px box but an at-least-44px hit area via a centred ::after.
// On mobile pages prefer md (44px box) for anything a thumb must hit.
const sizes: Record<ButtonSize, string> = {
  sm:
    "h-8 rounded-sm px-3 text-micro after:absolute after:left-1/2 after:top-1/2 after:h-11 " +
    "after:w-[max(44px,100%)] after:-translate-x-1/2 after:-translate-y-1/2 after:content-['']",
  md: "h-11 rounded-md px-4 text-caption",
  lg: "h-12 rounded-md px-5 text-body",
  tap: "min-h-14 rounded-lg px-6 text-lead w-full",
};

export interface ButtonClassOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  className?: string;
}

/** Button styling for non-button elements (e.g. next/link). */
export function buttonClasses({ variant = "primary", size = "md", fullWidth, loading, className }: ButtonClassOptions = {}) {
  return cn(base, !loading && dimWhenDisabled, variants[variant], sizes[size], fullWidth && "w-full", className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** "tap" is the 56px one-tap target for mobile pages (full width). */
  size?: ButtonSize;
  fullWidth?: boolean;
  loading?: boolean;
  /** Text announced while loading; defaults to the children. */
  loadingLabel?: string;
  iconStart?: IconName;
  iconEnd?: IconName;
  children?: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  fullWidth,
  loading = false,
  loadingLabel,
  iconStart,
  iconEnd,
  className,
  disabled,
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses({ variant, size, fullWidth, loading, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <Icon name="spinner" className="motion-spin shrink-0" />
      ) : iconStart ? (
        <Icon name={iconStart} className="shrink-0" />
      ) : null}
      <span>{loading && loadingLabel ? loadingLabel : children}</span>
      {!loading && iconEnd ? <Icon name={iconEnd} className="shrink-0" /> : null}
    </button>
  );
}
