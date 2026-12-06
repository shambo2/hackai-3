/**
 * One numbering for every citation on a page: sources are numbered by first use (brief
 * lines top to bottom, then offer flags), and every mark shows that global number, so
 * "2" on any line is "2." in the Sources list. Pure; unit-tested.
 */
import type { BriefItem, CitationSource, OfferFlag } from "@/lib/api/contracts";

export interface SourceIndex {
  /** Distinct sources in first-cited order (the Sources list). */
  sources: CitationSource[];
  /** Source id -> 1-based global number. */
  numberOf: ReadonlyMap<string, number>;
}

export function indexSources(items: readonly Pick<BriefItem, "citations">[], flags: readonly Pick<OfferFlag, "citations">[] = []): SourceIndex {
  const seen = new Map<string, CitationSource>();
  for (const group of [items, flags]) for (const x of group) for (const c of x.citations) if (!seen.has(c.id)) seen.set(c.id, c);
  const sources = [...seen.values()];
  return { sources, numberOf: new Map(sources.map((s, i) => [s.id, i + 1])) };
}

/** Global numbers for one line's citations, in the line's own order. */
export function numbersFor(citations: readonly CitationSource[], index: SourceIndex): number[] {
  return citations.map((c) => index.numberOf.get(c.id) ?? 0);
}

/**
 * One line's citations in ascending global number ("1 2 3 4", never "4 2 3 1"). Display order
 * only: the numbers and the Sources list stay as indexSources made them. Unknown ids go last.
 */
export function sortByNumber<T extends Pick<CitationSource, "id">>(citations: readonly T[], index: SourceIndex): T[] {
  const n = (c: T) => index.numberOf.get(c.id) ?? Number.POSITIVE_INFINITY;
  return [...citations].sort((a, b) => n(a) - n(b));
}
