"use client";

import { BriefItem, BriefItemSkeleton, FlagRow, Icon, evidenceLabel, type CitationSource as UiCitation } from "@/components/ui";
import type { Brief, CitationSource, OfferFlag } from "@/lib/api/contracts";
import { indexSources, numbersFor, type SourceIndex } from "@/lib/client/citations";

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
}

/** The grounded talking points. Uncited lines never render (F9); the dropped count is said out loud. */
export function BriefList({ brief, anchors, pendingLines = 3, animate = true, sources }: BriefListProps) {
  const idx = sources ?? indexSources(brief.items);
  const skeletons = brief.ready ? 0 : Math.max(1, pendingLines - brief.items.length);
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-line" aria-busy={!brief.ready || undefined} aria-label="Talking points">
        {brief.items.map((item, i) => {
          const cites = item.citations.map((c) => toUiCitation(c, anchors));
          if (!nonEmpty(cites)) return null;
          return (
            <BriefItem key={item.id} kind={item.kind} citations={cites} citationNumbers={numbersFor(item.citations, idx)} index={i} animate={animate}>
              {item.text}
            </BriefItem>
          );
        })}
        {Array.from({ length: skeletons }, (_, i) => (
          <BriefItemSkeleton key={`sk${i}`} />
        ))}
      </ul>
      {brief.ready && brief.droppedCount > 0 ? (
        <p className="flex items-center gap-2 text-caption text-ink-muted">
          <Icon name="shield" className="shrink-0" />
          {brief.droppedCount === 1
            ? "1 line was left out because it had no source."
            : `${brief.droppedCount} lines were left out because they had no source.`}
        </p>
      ) : null}
    </div>
  );
}

export function FlagList({ flags, anchors, animate = true, sources }: { flags: readonly OfferFlag[]; anchors?: ReadonlySet<string>; animate?: boolean; sources?: SourceIndex }) {
  const idx = sources ?? indexSources([], flags);
  return (
    <ul className="flex flex-col gap-2" aria-label="Claims in the offer">
      {flags.map((f, i) => (
        <FlagRow
          key={f.id}
          claim={f.claim}
          status={f.status}
          reason={f.reason}
          citations={f.citations.map((c) => toUiCitation(c, anchors))}
          citationNumbers={numbersFor(f.citations, idx)}
          index={i}
          animate={animate}
        />
      ))}
    </ul>
  );
}
