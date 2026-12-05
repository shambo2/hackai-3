import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";

export type CardTone = "default" | "raised" | "sunken" | "focus";

const tones: Record<CardTone, string> = {
  default: "bg-surface border border-line shadow-1",
  raised: "bg-raised border border-line shadow-2",
  sunken: "bg-sunken border border-line",
  // The single focal card on a screen: warm hairline, no glow.
  focus: "bg-surface border border-[color-mix(in_oklab,var(--accent)_55%,var(--line))] shadow-2",
};

export interface CardProps extends HTMLAttributes<HTMLElement> {
  tone?: CardTone;
  padding?: "none" | "sm" | "md" | "lg";
  as?: "div" | "section" | "article" | "li" | "aside";
  ref?: Ref<HTMLElement>;
}

const pads = { none: "", sm: "p-3", md: "p-4 sm:p-5", lg: "p-6 sm:p-8" };

export function Card({ tone = "default", padding = "md", as: Tag = "div", className, ref, ...rest }: CardProps) {
  return (
    <Tag
      // One ref type for every tag the card can render as.
      ref={ref as Ref<never>}
      className={cn("rounded-lg", tones[tone], pads[padding], className)}
      {...rest}
    />
  );
}

export interface SectionHeaderProps {
  title: ReactNode;
  /** Small uppercase label above the title. */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Right-aligned slot: count, live indicator, action. */
  aside?: ReactNode;
  level?: 1 | 2 | 3;
  size?: "sm" | "md" | "lg";
  className?: string;
  id?: string;
}

const titleSizes = { sm: "text-lead font-semibold", md: "text-title font-semibold", lg: "text-display font-semibold" };

export function SectionHeader({ title, eyebrow, description, aside, level = 2, size = "sm", className, id }: SectionHeaderProps) {
  const H = `h${level}` as "h1" | "h2" | "h3";
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-4 gap-y-2", className)}>
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1 text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle">{eyebrow}</p>
        ) : null}
        <H id={id} className={cn(titleSizes[size], "text-ink text-balance")}>
          {title}
        </H>
        {description ? <p className="mt-1 text-caption text-ink-muted text-pretty">{description}</p> : null}
      </div>
      {aside ? <div className="flex shrink-0 items-center gap-2">{aside}</div> : null}
    </header>
  );
}

export interface PanelProps extends Omit<CardProps, "title"> {
  title: ReactNode;
  eyebrow?: ReactNode;
  aside?: ReactNode;
  headingId?: string;
  children?: ReactNode;
}

/** Board panel: a card with a section header and a body. */
export function Panel({ title, eyebrow, aside, headingId, children, className, ...rest }: PanelProps) {
  return (
    <Card as="section" aria-labelledby={headingId} className={cn("flex min-h-0 min-w-0 flex-col gap-4", className)} {...rest}>
      <SectionHeader title={title} eyebrow={eyebrow} aside={aside} id={headingId} />
      <div className="min-h-0 flex-1">{children}</div>
    </Card>
  );
}
