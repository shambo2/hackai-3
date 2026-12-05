import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";
import { Icon } from "./Icon";

export interface QuestionOptionProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "size"> {
  name: string;
  value: string;
  label: ReactNode;
  /** Secondary line, e.g. "Most creators your size". */
  hint?: ReactNode;
  /** Radio (one answer) or checkbox (several). */
  multiple?: boolean;
}

/**
 * One-tap answer: a full-width 56px label wrapping a native radio, so it
 * works without JS and with the keyboard (arrow keys move within a group).
 */
export function QuestionOption({ name, value, label, hint, multiple, className, disabled, ...rest }: QuestionOptionProps) {
  return (
    <label
      className={cn(
        "group relative flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3",
        "transition-[border-color,background-color,box-shadow] duration-150",
        "hover:border-line-strong",
        "has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:shadow-[inset_0_0_0_1px_var(--accent)]",
        "has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:outline-offset-[var(--focus-offset)] has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid",
        "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
        className,
      )}
    >
      <input
        type={multiple ? "checkbox" : "radio"}
        name={name}
        value={value}
        disabled={disabled}
        className="peer sr-only"
        {...rest}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-ink">{label}</span>
        {hint ? <span className="block text-caption text-ink-muted">{hint}</span> : null}
      </span>
      <span
        aria-hidden
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center border-2 border-line-strong text-transparent",
          multiple ? "rounded-sm" : "rounded-full",
          "peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-ink",
        )}
      >
        <Icon name="check" size={16} strokeWidth={3} />
      </span>
    </label>
  );
}

export interface QuestionGroupProps {
  legend: ReactNode;
  /** e.g. "Question 2 of 5" */
  step?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  error?: ReactNode;
  className?: string;
}

/** Fieldset for one question; stack QuestionOptions inside. */
export function QuestionGroup({ legend, step, description, children, error, className }: QuestionGroupProps) {
  return (
    <fieldset className={cn("flex flex-col gap-2.5", className)} aria-invalid={error ? true : undefined}>
      <legend className="contents">
        {step ? (
          <span className="tabular block text-micro font-semibold uppercase tracking-[0.1em] text-ink-subtle">{step}</span>
        ) : null}
        <span className="block text-title font-semibold text-ink text-balance">{legend}</span>
      </legend>
      {description ? <p className="-mt-1 text-caption text-ink-muted">{description}</p> : null}
      <div className="mt-1 flex flex-col gap-2">{children}</div>
      {error ? (
        <p role="alert" className="flex items-center gap-1.5 text-caption font-medium text-danger">
          <Icon name="alert" /> {error}
        </p>
      ) : null}
    </fieldset>
  );
}
