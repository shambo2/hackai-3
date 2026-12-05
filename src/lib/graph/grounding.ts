/**
 * F9 — Grounding check.
 *
 * A brief item is kept iff `citations` is a non-empty array and every citation
 * is a known answer/evidence ID. Everything else is dropped with a reason.
 * Order of kept items is preserved.
 */
import type { BriefItemInput } from "./types";

export type DropReason = "no_citations" | "unknown_citation";

export interface DroppedItem<T> {
  item: T;
  reason: DropReason;
  /** Citations that matched no known ID (empty for 'no_citations'). */
  unknownIds: string[];
}

export interface GroundResult<T> {
  kept: T[];
  dropped: DroppedItem<T>[];
}

/**
 * groundBrief(items, answerIds, evidenceIds, ...) — pass one or more ID
 * collections; their union is the set of valid citation targets.
 */
export function groundBrief<T extends Pick<BriefItemInput, "citations">>(
  items: readonly T[],
  ...validIdSets: Iterable<string>[]
): GroundResult<T> {
  const valid = new Set<string>();
  for (const ids of validIdSets) for (const id of ids) valid.add(id);

  const kept: T[] = [];
  const dropped: DroppedItem<T>[] = [];
  for (const item of items) {
    // citations may come from parsed JSON; guard against non-arrays at runtime.
    const citations: unknown = item.citations;
    if (!Array.isArray(citations) || citations.length === 0) {
      dropped.push({ item, reason: "no_citations", unknownIds: [] });
      continue;
    }
    const unknownIds = citations
      .map((c) => (typeof c === "string" ? c : String(c)))
      .filter((c) => !valid.has(c));
    if (unknownIds.length > 0) dropped.push({ item, reason: "unknown_citation", unknownIds });
    else kept.push(item);
  }
  return { kept, dropped };
}
