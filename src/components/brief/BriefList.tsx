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
   * Compact only, when the screen has room (1920 x 1080): one more line, the first removed line
   * struck through ("REMOVED ~~…~~ no source"), so the grounding check stays visible at the close.
   */
  showRemoved?: boolean;
}

/** The one label for every removed line, whatever the grounding check's reason. */
export const REMOVED_LINE_LABEL = "removed: no source";

/** The grounded talking points. Uncited lines never render (F9); the dropped count is said out loud. */
export function BriefList({ brief, anchors, pendingLines = 3, animate = true, sources, density = "full", showRemoved = false }: BriefListProps) {
  const compact = density === "compact";
  const idx = sources ?? indexSources(brief.items);
  const skeletons = brief.ready ? 0 : Math.max(1, pendingLines - brief.items.length);
  // Older recorded runs carry only the count; show the lines we have, count the rest.
  const dropped = brief.dropped ?? [];
  const hiddenDrops = Math.max(0, brief.droppedCount - dropped.length);
  return (
    <div className={cn("flex flex-col", compact ? "gap-0.5" : "gap-2")}>
      <ul className={cn("flex flex-col", compact ? "gap-0.5" : "gap-1")} aria-busy={!brief.ready || undefined} aria-label="Talking points">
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
      {brief.ready && dropped.length && !compact ? (
        // The model's uncited lines, struck through: proof that code checked what the AI wrote.
        <ul className="flex flex-col gap-1" aria-label="Lines removed because they had no source">
          {dropped.map((d, i) => (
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
      ) : null}
      {brief.ready && dropped.length && compact && showRemoved ? (
        <ul className="flex flex-col" aria-label="Removed line">
          <li className="flex min-h-9 items-center gap-2">
            <span className="flex w-34 shrink-0 items-center gap-2 text-danger">
              <Icon name="shield" className="shrink-0" />
              <span className="text-caption font-semibold">Removed</span>
            </span>
            <s className="min-w-0 flex-1 truncate text-body text-ink-subtle decoration-danger" title={dropped[0].text}>
              <span className="sr-only">Removed line: </span>
              {dropped[0].text}
            </s>
            <span className="shrink-0 text-caption font-semibold text-danger">no source</span>
          </li>
        </ul>
      ) : null}
      {brief.ready && hiddenDrops > 0 && !compact ? (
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
 * The compact FlagRow (ui primitive) sets its quoted claim on one truncated line. On the board the
 * claim may wrap to two lines, so a row like "Exclusivity" is never cut mid-word. Targets only the
 * claim span (the contradicted rows already clamp their reason to two lines).
 */
export const COMPACT_CLAIM_WRAPS = "[&_summary>span.truncate]:whitespace-normal [&_summary>span.truncate]:line-clamp-2";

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
            // Compact rows: a long claim wraps onto a second line instead of being cut ("had to pay o…").
            className={cn("wrap-anywhere", density === "compact" && COMPACT_CLAIM_WRAPS)}
          />
        );
      })}
    </ul>
  );
}
