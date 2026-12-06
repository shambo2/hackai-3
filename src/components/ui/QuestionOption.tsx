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
 * One-tap answer: a full-width 56px row wrapping a native radio, so it works without JS and with
 * the keyboard (arrow keys move within a group). Rows sit in one grouped card (QuestionGroup),
 * split by inset hairlines, like an iOS grouped list. Tap feedback is a highlight, not a bounce;
 * the picked row takes the ember wash and a check filled in the primary ink. Long unbroken labels
 * (an email address) wrap anywhere, so the card never grows past a 375px screen.
 */
export function QuestionOption({ name, value, label, hint, multiple, className, disabled, ...rest }: QuestionOptionProps) {
  return (
    <label
      className={cn(
        "group relative flex min-h-14 cursor-pointer items-center gap-3 px-4 py-3",
        // Inset hairline above every row but the first (starts at the text, runs to the edge).
        "not-first:before:pointer-events-none not-first:before:absolute not-first:before:top-0 not-first:before:right-0 not-first:before:left-4 not-first:before:h-px not-first:before:bg-divider not-first:before:content-['']",
        "transition-[background-color] duration-200 ease-standard",
        "hover:bg-[color-mix(in_oklab,var(--ink)_4%,transparent)] active:bg-[color-mix(in_oklab,var(--ink)_9%,transparent)] active:duration-75",
        "has-[:checked]:bg-accent-soft",
        "has-[:focus-visible]:outline-[length:var(--focus-width)] has-[:focus-visible]:-outline-offset-[var(--focus-width)] has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid",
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
        <span className="block text-body font-semibold text-ink [overflow-wrap:anywhere]">{label}</span>
        {hint ? <span className="block text-caption text-ink-muted [overflow-wrap:anywhere]">{hint}</span> : null}
      </span>
      <span
        aria-hidden
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center border-2 border-line-strong text-transparent",
          "transition-[background-color,border-color,transform] duration-200 ease-spring",
          multiple ? "rounded-sm" : "rounded-full",
          // Picked: filled in the primary ink (light #b83c0a, 5.9:1 on white; dark #ffa86b), check in the solid fill.
          "peer-checked:scale-105 peer-checked:border-[var(--primary-ink)] peer-checked:bg-[var(--primary-ink)] peer-checked:text-[var(--primary-solid)]",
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

/** Fieldset for one question: the question as a title, then its options in one grouped card. */
export function QuestionGroup({ legend, step, description, children, error, className }: QuestionGroupProps) {
  return (
    <fieldset className={cn("flex min-w-0 flex-col gap-2.5", className)} aria-invalid={error ? true : undefined}>
      <legend className="contents">
        {step ? (
          <span className="tabular block text-caption font-medium text-ink-subtle">{step}</span>
        ) : null}
        <span className="block text-title font-semibold text-ink text-balance">{legend}</span>
      </legend>
      {description ? <p className="-mt-1 text-caption text-ink-muted">{description}</p> : null}
      <div className="plate-strong mt-1 flex flex-col overflow-hidden rounded-xl">{children}</div>
      {error ? (
        <p role="alert" className="flex items-center gap-1.5 text-caption font-medium text-danger">
          <Icon name="alert" /> {error}
        </p>
      ) : null}
    </fieldset>
  );
}
