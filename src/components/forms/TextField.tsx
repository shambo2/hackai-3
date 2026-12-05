import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";
import { cn, Icon } from "@/components/ui";

/*
 * Text inputs composed from design tokens only (sunken well, line-strong border, rounded-md,
 * focus ring from globals). src/components/ui has no input primitive yet: reported to
 * ui-designer; swap these for the primitive once it exists.
 */

const control =
  "block w-full min-w-0 rounded-md border border-line-strong bg-sunken px-4 text-body text-ink " +
  "placeholder:text-ink-subtle transition-[border-color] duration-150 hover:border-ink-subtle " +
  "aria-invalid:border-danger disabled:cursor-not-allowed";

interface FieldShellProps {
  id: string;
  label: ReactNode;
  labelClassName?: string;
  hint?: ReactNode;
  error?: ReactNode;
  counter?: ReactNode;
  children: ReactNode;
  className?: string;
}

function FieldShell({ id, label, labelClassName, hint, error, counter, children, className }: FieldShellProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <label htmlFor={id} className={cn("font-semibold text-ink", labelClassName ?? "text-caption")}>
        {label}
      </label>
      {children}
      {error || hint || counter ? (
        <div className="flex items-start justify-between gap-3 text-caption">
          {error ? (
            <p id={`${id}-error`} role="alert" className="flex items-center gap-1.5 font-medium text-danger">
              <Icon name="alert" className="shrink-0" /> {error}
            </p>
          ) : hint ? (
            <p id={`${id}-hint`} className="text-ink-muted">
              {hint}
            </p>
          ) : (
            <span />
          )}
          {counter ? <span className="tabular shrink-0 text-ink-subtle">{counter}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  id: string;
  label: ReactNode;
  labelClassName?: string;
  hint?: ReactNode;
  error?: ReactNode;
  size?: "md" | "lg";
  wrapperClassName?: string;
}

export function TextField({ id, label, labelClassName, hint, error, size = "md", wrapperClassName, className, ...rest }: TextFieldProps) {
  return (
    <FieldShell id={id} label={label} labelClassName={labelClassName} hint={hint} error={error} className={wrapperClassName}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(control, size === "lg" ? "h-14 text-lead" : "h-12", className)}
        {...rest}
      />
    </FieldShell>
  );
}

export interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  id: string;
  label: ReactNode;
  labelClassName?: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** Show "n / max" when maxLength is set. */
  showCount?: boolean;
  wrapperClassName?: string;
}

export function TextAreaField({ id, label, labelClassName, hint, error, showCount, wrapperClassName, className, maxLength, value, ...rest }: TextAreaFieldProps) {
  const len = typeof value === "string" ? value.length : 0;
  return (
    <FieldShell
      id={id}
      label={label}
      labelClassName={labelClassName}
      hint={hint}
      error={error}
      counter={showCount && maxLength ? `${len} / ${maxLength}` : undefined}
      className={wrapperClassName}
    >
      <textarea
        id={id}
        maxLength={maxLength}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(control, "min-h-28 resize-y py-3 leading-snug", className)}
        {...rest}
      />
    </FieldShell>
  );
}
