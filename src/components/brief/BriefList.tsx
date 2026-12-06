"use client";

import { BriefItem, BriefItemSkeleton, FlagRow, Icon, cn, sortClaims, evidenceLabel, type CitationSource as UiCitation } from "@/components/ui";
import { type Brief, type CitationSource, type OfferFlag } from "@/lib/api/contracts";
import { indexSources, numbersFor, sortByNumber, type SourceIndex } from "@/lib/client/citations";

/** Contract citation -> CitationMark source; links to the cited answer when it is on this page. */
export function toUiCitation(c: CitationSource, anchors?: ReadonlySet<string>): UiCitation {
  // Never show a raw id: a source without a label reads as its kind ("Answer", "Invoice").
  return { ...c, label: c.label ?? evidenceLabel[c.kind], href: anchors?.has(c.id) ? `#${c.id}` : undefined };
}

function nonEmpty<T>(xs: T[]): xs is [T, ...T[]] {
  return xs.length > 0;
}

export interface BriefListProps {
  brief: Brief;
  /** DOM ids present on the page (answers), so citations can jump to them. */
  anchors?: ReadonlySet<string>;
  /** Skeleton lines while the brief is being written. */
  pendingLines?: number;
  animate?: boolean;
  /** Page-wide source numbering (brief + offer flags); defaults to this brief alone. */
  sources?: SourceIndex;
  /** "compact": one line per talking point (board close, next to the offer check); removed lines are not repeated. */
  density?: "full" | "compact";
  /**
   * Full density only: how the model's uncited lines show. "list": struck through under the
   * points. "fold": one line ("Dropped 1 line with no source") that opens to the struck lines (the
   * share page). "hidden": another part of the page shows them (the board's AI strip).
   */
  removed?: "list" | "fold" | "hidden";
}

/** The one label for every removed line, whatever the grounding check's reason. */
export const REMOVED_LINE_LABEL = "removed: no source";

/** "Dropped 1 line with no source" / "Dropped 2 lines with no source": the same words as the board's AI strip step. */
export function droppedSummary(n: number): string {
  return `Dropped ${n} ${n === 1 ? "line" : "lines"} with no source`;
}

/** The model's uncited lines, struck through: proof that code checked what the AI wrote. */
export function RemovedLines({ lines }: { lines: readonly { text: string }[] }) {
  return (
    <ul className="flex flex-col gap-2" aria-label="Lines removed because they had no source">
      {lines.map((d, i) => (
        <li key={i} className="relative flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-caption">
          <s className="text-ink-subtle decoration-danger text-pretty">
            <span className="sr-only">Removed line: </span>
            {d.text}
          </s>
          <span className="inline-flex items-center gap-1 font-semibold text-danger">
            <Icon name="shield" className="shrink-0" />
            {REMOVED_LINE_LABEL}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The grounded talking points. Uncited lines never render (F9); the dropped count is said out loud. */
export function BriefList({ brief, anchors, pendingLines = 3, animate = true, sources, density = "full", removed = "list" }: BriefListProps) {
  const compact = density === "compact";
  const idx = sources ?? indexSources(brief.items);
  const skeletons = brief.ready ? 0 : Math.max(1, pendingLines - brief.items.length);
  // Older recorded runs carry only the count; show the lines we have, count the rest.
  const dropped = brief.dropped ?? [];
  const hiddenDrops = Math.max(0, brief.droppedCount - dropped.length);
  const showDrops = brief.ready && !compact && removed !== "hidden";
  return (
    <div className={cn("flex flex-col", compact ? "gap-0.5" : "gap-4")}>
      <ul className={cn("flex flex-col", compact ? "gap-0.5" : "gap-2")} aria-busy={!brief.ready || undefined} aria-label="Talking points">
        {brief.items.map((item, i) => {
          // Marks in ascending number within the line (display order only).
          const ordered = sortByNumber(item.citations, idx);
          const cites = ordered.map((c) => toUiCitation(c, anchors));
          if (!nonEmpty(cites)) return null;
          return (
            // wrap-anywhere: a long email or link breaks inside its card instead of running out of it.
            <BriefItem key={item.id} kind={item.kind} citations={cites} citationNumbers={numbersFor(ordered, idx)} index={i} animate={animate} density={density} className="wrap-anywhere">
              {item.text}
            </BriefItem>
          );
        })}
        {Array.from({ length: skeletons }, (_, i) => (
          // Keyed by slot: a landing line replaces its own skeleton, so the skeletons below stay put.
          <BriefItemSkeleton key={`sk${brief.items.length + i}`} />
        ))}
      </ul>
      {showDrops && dropped.length && removed === "list" ? <RemovedLines lines={dropped} /> : null}
      {showDrops && dropped.length && removed === "fold" ? (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full text-caption font-semibold text-danger [&::-webkit-details-marker]:hidden">
            <Icon name="shield" className="shrink-0" />
            {droppedSummary(dropped.length)}
            <Icon name="chevronRight" className="shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
          </summary>
          <div className="pt-1">
            <RemovedLines lines={dropped} />
          </div>
        </details>
      ) : null}
      {showDrops && hiddenDrops > 0 ? (
        <p className="flex items-center gap-2 text-caption text-ink-muted">
          <Icon name="shield" className="shrink-0" />
          {hiddenDrops === 1
            ? `${dropped.length ? "1 more line" : "1 line"} was left out because it had no source.`
            : `${hiddenDrops} ${dropped.length ? "more lines" : "lines"} were left out because they had no source.`}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The compact FlagRow (ui primitive) cuts its line: the quoted claim to one line, a contradicted
 * row's reason to two ("...or had to pa…"). On the board every claim row shows its text whole and
 * wraps instead. Targets only the line inside the row's summary.
 */
export const COMPACT_CLAIM_WRAPS = "[&_summary>span]:whitespace-normal [&_summary>span]:line-clamp-none";

/** Offer claims, worst first (contradicted, unverified, consistent). `compact` = one line each (short projector). */
export function FlagList({
  flags,
  anchors,
  animate = true,
  sources,
  density = "full",
  className,
}: {
  flags: readonly OfferFlag[];
  anchors?: ReadonlySet<string>;
  animate?: boolean;
  sources?: SourceIndex;
  density?: "full" | "compact";
  className?: string;
}) {
  const idx = sources ?? indexSources([], flags);
  return (
    <ul className={cn("flex flex-col", density === "compact" ? "gap-0.5" : "gap-2", className)} aria-label="Claims in the offer">
      {sortClaims(flags).map((f, i) => {
        const ordered = sortByNumber(f.citations, idx);
        return (
          <FlagRow
            key={f.id}
            claim={f.claim}
            status={f.status}
            reason={f.reason}
            citations={ordered.map((c) => toUiCitation(c, anchors))}
            citationNumbers={numbersFor(ordered, idx)}
            index={i}
            animate={animate}
            density={density}
            // Compact rows: the whole line wraps instead of being cut ("had to pay o…").
            className={density === "compact" ? COMPACT_CLAIM_WRAPS : undefined}
          />
        );
      })}
    </ul>
  );
}
