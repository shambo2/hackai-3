import type { HTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "./cn";

/**
 * Surfaces (docs/DESIGN.md "Materials"). Edges are layered light: an inner rim and top highlight plus a low-alpha outer hairline.
 * - glass:   the one frosted sheet a screen reads from (backdrop blur over the field). Few, large, static.
 * - default: a plate: translucent fill and a specular edge, no blur. Sits on glass or on the field.
 * - raised:  a brighter plate, for something that sits on another plate.
 * - sunken:  a recessed well (a quoted draft, a code block).
 * - focus:   the single focal plate on a screen: a warm rim of light.
 * - plain:   no box at all; spacing does the grouping.
 */
export type CardTone = "glass" | "default" | "raised" | "sunken" | "focus" | "plain";

const tones: Record<CardTone, string> = {
  glass: "glass",
  default: "plate",
  raised: "plate-strong",
  sunken: "well",
  focus: "plate-focus",
  plain: "",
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
      className={cn(tone === "glass" ? "rounded-xl" : "rounded-lg", tones[tone], pads[padding], className)}
      {...rest}
    />
  );
}

export interface SectionHeaderProps {
  title: ReactNode;
  /** Small context line above the title (sentence case, never shouted). */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Right-aligned slot: count, live indicator, action. */
  aside?: ReactNode;
  level?: 1 | 2 | 3;
  /** xs: a quiet label for a group inside a sheet. sm/md/lg: titles. */
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
  id?: string;
}

const titleSizes = {
  xs: "text-caption font-semibold text-ink-muted",
  sm: "text-lead font-semibold tracking-tight text-ink",
  md: "text-title font-semibold text-ink",
  lg: "text-display font-semibold text-ink",
};

export function SectionHeader({ title, eyebrow, description, aside, level = 2, size = "sm", className, id }: SectionHeaderProps) {
  const H = `h${level}` as "h1" | "h2" | "h3";
  return (
    <header className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1 text-caption font-medium text-ink-subtle">{eyebrow}</p> : null}
        <H id={id} className={cn(titleSizes[size], "text-balance")}>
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
  /** Heading size; "xs" is the quiet in-sheet label. */
  titleSize?: SectionHeaderProps["size"];
  /** A hairline under the header (Linear/Vercel panel style). Default: on for titles, off for the quiet "xs" label. */
  divided?: boolean;
  children?: ReactNode;
}

/**
 * A titled group. On a plate by default; `tone="plain"` drops the box so a group inside a glass
 * sheet is set apart by space and its heading alone (no box inside a box).
 */
export function Panel({ title, eyebrow, aside, headingId, titleSize = "sm", divided, tone, padding, children, className, ...rest }: PanelProps) {
  const pad = padding ?? (tone === "plain" ? "none" : "md");
  const rule = divided ?? titleSize !== "xs";
  return (
    <Card
      as="section"
      aria-labelledby={headingId}
      tone={tone}
      padding={pad}
      className={cn("flex min-h-0 min-w-0 flex-col", titleSize === "xs" ? "gap-2" : "gap-4", className)}
      {...rest}
    >
      <SectionHeader
        title={title}
        eyebrow={eyebrow}
        aside={aside}
        id={headingId}
        size={titleSize}
        className={cn(
          rule && "border-b border-divider pb-3",
          // On a boxed panel the hairline runs edge to edge.
          rule && pad === "md" && "-mx-4 px-4 sm:-mx-5 sm:px-5",
        )}
      />
      <div className="min-h-0 flex-1">{children}</div>
    </Card>
  );
}
