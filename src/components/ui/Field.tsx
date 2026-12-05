import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";

/*
 * Form fields: TextField, TextArea, Select. Server-component safe (no state); pass `value`
 * for a live counter. Every control is >= 48px tall (WCAG 2.5.8 asks 24, HIG 44), sits in a
 * sunken well with a line-strong border (inputs keep a visible edge: WCAG 1.4.11), and wires label/hint/error/counter with ids:
 *   `${id}-hint`, `${id}-error` (role="alert"), `${id}-count`.
 * Error is never colour-only: alert icon + text, and aria-invalid on the control.
 */

const control =
  "block w-full min-w-0 rounded-md border border-line-strong bg-sunken px-4 text-body text-ink " +
  "placeholder:text-ink-subtle transition-[border-color] duration-150 hover:border-ink-subtle " +
  "aria-invalid:border-danger aria-invalid:shadow-[inset_0_0_0_1px_var(--danger)] " +
  "disabled:cursor-not-allowed disabled:opacity-45";

export type FieldSize = "md" | "lg";
const heights: Record<FieldSize, string> = { md: "h-12", lg: "h-14 text-lead" };

/** "near" shows the counter once 80 % of maxLength is used. */
export type CounterMode = boolean | "near";

interface FieldBaseProps {
  id: string;
  label: ReactNode;
  /** Override label styling (e.g. a serif question as the page focal point). */
  labelClassName?: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Appends "(optional)" to the label. Required fields stay unmarked: most fields are required. */
  optional?: boolean;
  wrapperClassName?: string;
}

function describedBy(id: string, hint: ReactNode, error: ReactNode, counter: boolean): string | undefined {
  const ids = [error ? `${id}-error` : hint ? `${id}-hint` : null, counter ? `${id}-count` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

function lengthOf(value: unknown, defaultValue: unknown): number {
  const v = value ?? defaultValue;
  return typeof v === "string" ? v.length : 0;
}

function counterVisible(mode: CounterMode | undefined, len: number, max: number | undefined): max is number {
  if (!mode || !max) return false;
  return mode === "near" ? len >= max * 0.8 : true;
}

interface FieldShellProps extends Omit<FieldBaseProps, "wrapperClassName"> {
  count?: { len: number; max: number };
  className?: string;
  children: ReactNode;
}

function FieldShell({ id, label, labelClassName, hint, error, optional, count, className, children }: FieldShellProps) {
  const atLimit = count ? count.len >= count.max : false;
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <label htmlFor={id} className={cn("font-semibold text-ink", labelClassName ?? "text-caption")}>
        {label}
        {optional ? <span className="font-normal text-ink-muted"> (optional)</span> : null}
      </label>
      {children}
      {error || hint || count ? (
        <div className="flex items-start justify-between gap-3 text-caption">
          {error ? (
            <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 font-medium text-danger">
              <Icon name="alert" className="mt-[0.2em] shrink-0" />
              <span>{error}</span>
            </p>
          ) : hint ? (
            <p id={`${id}-hint`} className="text-ink-muted">
              {hint}
            </p>
          ) : (
            <span />
          )}
          {count ? (
            <span id={`${id}-count`} className={cn("tabular shrink-0", atLimit ? "font-semibold text-ink" : "text-ink-subtle")}>
              {count.len} / {count.max}
              <span className="sr-only"> characters{atLimit ? ", limit reached" : ""}</span>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ---------- TextField ---------- */

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size" | "id">, FieldBaseProps {
  /** md = 48px, lg = 56px one-tap. */
  size?: FieldSize;
  /** Show "n / maxLength". Counts `value` (controlled) or `defaultValue`. */
  showCount?: CounterMode;
}

export function TextField({
  id,
  label,
  labelClassName,
  hint,
  error,
  optional,
  size = "md",
  showCount,
  wrapperClassName,
  className,
  maxLength,
  value,
  defaultValue,
  ...rest
}: TextFieldProps) {
  const len = lengthOf(value, defaultValue);
  const counted = counterVisible(showCount, len, maxLength);
  return (
    <FieldShell
      id={id}
      label={label}
      labelClassName={labelClassName}
      hint={hint}
      error={error}
      optional={optional}
      count={counted ? { len, max: maxLength! } : undefined}
      className={wrapperClassName}
    >
      <input
        id={id}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error, counted)}
        className={cn(control, heights[size], className)}
        {...rest}
      />
    </FieldShell>
  );
}

/* ---------- TextArea ---------- */

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">, FieldBaseProps {
  /** Show "n / maxLength". Counts `value` (controlled) or `defaultValue`. */
  showCount?: CounterMode;
}

export function TextArea({
  id,
  label,
  labelClassName,
  hint,
  error,
  optional,
  showCount,
  wrapperClassName,
  className,
  maxLength,
  value,
  defaultValue,
  rows = 4,
  ...rest
}: TextAreaProps) {
  const len = lengthOf(value, defaultValue);
  const counted = counterVisible(showCount, len, maxLength);
  return (
    <FieldShell
      id={id}
      label={label}
      labelClassName={labelClassName}
      hint={hint}
      error={error}
      optional={optional}
      count={counted ? { len, max: maxLength! } : undefined}
      className={wrapperClassName}
    >
      <textarea
        id={id}
        rows={rows}
        maxLength={maxLength}
        value={value}
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error, counted)}
        className={cn(control, "min-h-28 resize-y py-3 leading-snug", className)}
        {...rest}
      />
    </FieldShell>
  );
}

/* ---------- Select ---------- */

export interface SelectOption {
  value: string | number;
  label: ReactNode;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "size" | "id">, FieldBaseProps {
  size?: FieldSize;
  /** Shorthand for <option> children. */
  options?: readonly SelectOption[];
  /** Adds a first, empty, disabled option (e.g. "Pick one"). */
  placeholder?: string;
}

/** Native <select> (keyboard, screen readers and mobile pickers for free), restyled with a chevron. */
export function Select({
  id,
  label,
  labelClassName,
  hint,
  error,
  optional,
  size = "md",
  options,
  placeholder,
  wrapperClassName,
  className,
  children,
  ...rest
}: SelectProps) {
  return (
    <FieldShell id={id} label={label} labelClassName={labelClassName} hint={hint} error={error} optional={optional} className={wrapperClassName}>
      <div className="relative">
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, hint, error, false)}
          className={cn(control, heights[size], "cursor-pointer appearance-none pr-12", className)}
          {...rest}
        >
          {placeholder ? (
            <option value="" disabled>
              {placeholder}
            </option>
          ) : null}
          {options?.map((o) => (
            <option key={String(o.value)} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
          {children}
        </select>
        <Icon
          name="chevronDown"
          size={20}
          className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 text-ink-muted"
        />
      </div>
    </FieldShell>
  );
}
