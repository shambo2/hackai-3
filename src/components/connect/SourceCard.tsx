import Link from "next/link";
import type { ReactNode } from "react";
import { Card, Chip, Disclosure, Icon, cn } from "@/components/ui";

export interface SourceCardProps {
  /** Heading id; the card is a region named by its title. */
  id: string;
  title: string;
  /** Honesty label next to the title ("test mode", "sample file", "demo data"). */
  chip?: string;
  description: ReactNode;
  /** A small "how to" note, folded away so the card stays short. */
  howTo?: { summary: string; body: ReactNode };
  className?: string;
  children?: ReactNode;
  "data-testid"?: string;
}

/**
 * One "More sources" card on /connect. Every card has the same parts in the same order:
 * title + honesty chip, one-line description, its action, its result, then an optional how-to.
 */
export function SourceCard({ id, title, chip, description, howTo, className, children, ...rest }: SourceCardProps) {
  return (
    <Card
      as="section"
      tone="default"
      padding="md"
      aria-labelledby={id}
      className={cn("flex min-w-0 flex-col gap-4 rounded-xl", className)}
      data-testid={rest["data-testid"]}
    >
      {/* Header band: title, honesty chip and one line, set off by a full-bleed hairline. */}
      <div className="-mx-4 flex flex-col gap-1 border-b border-divider px-4 pb-4 sm:-mx-5 sm:px-5">
        {/* Same row height with or without a chip, so the descriptions line up across a row. */}
        <div className="flex min-h-8 items-center gap-x-3">
          <h3 id={id} className="min-w-0 text-lead font-semibold text-ink text-balance">
            {title}
          </h3>
          {chip ? (
            <Chip fit color="var(--cat-sand)" icon="info" className="shrink-0">
              {chip}
            </Chip>
          ) : null}
        </div>
        <p className="text-caption text-ink-muted text-pretty">{description}</p>
      </div>
      {children}
      {howTo ? (
        <Disclosure summary={howTo.summary} className="mt-auto">
          <p className="text-caption text-ink-muted text-pretty">{howTo.body}</p>
        </Disclosure>
      ) : null}
    </Card>
  );
}

/** Where to go after a result: the same target and words as the page's primary next step. */
export interface NextStep {
  href: string;
  label: string;
}

/** The small next-step link at the bottom of a source's result, so it is in view with the result. */
export function SourceNextLink({ next }: { next: NextStep }) {
  return (
    <Link
      href={next.href}
      data-testid="source-next"
      className="inline-flex min-h-11 items-center gap-1.5 self-start text-caption font-semibold text-ink underline underline-offset-4 hover:text-ink-muted"
    >
      {next.label}
      <Icon name="arrowRight" size={16} />
    </Link>
  );
}
