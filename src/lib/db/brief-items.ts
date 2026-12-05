// F9 write path: the only way the API should store brief items. Runs the deterministic
// grounding check from src/lib/graph against this check's citable ids and inserts only
// the kept items, in order, in one transaction. Dropped items are returned, never stored.
import { groundBrief, type DroppedItem } from "@/lib/graph";
import type { Db } from "./open";
import { insertBriefItem, listCitableIdsForCheck } from "./queries";
import type { BriefItemRow, BriefKind } from "./types";

export interface BriefItemCandidate {
  kind: BriefKind;
  text: string;
  citations: string[];
}

export interface GroundedInsertResult<T extends BriefItemCandidate> {
  /** Rows written, in input order. */
  kept: BriefItemRow[];
  dropped: DroppedItem<T>[];
}

/**
 * Ground `items` against `citable` (default listCitableIdsForCheck(db, checkId)) and
 * insert only the grounded ones.
 */
export function insertGroundedBriefItems<T extends BriefItemCandidate>(
  db: Db,
  checkId: string,
  items: readonly T[],
  citable: ReadonlySet<string> = listCitableIdsForCheck(db, checkId),
): GroundedInsertResult<T> {
  const { kept, dropped } = groundBrief(items, citable);
  const rows = db.transaction(() =>
    kept.map((item) => insertBriefItem(db, { checkId, kind: item.kind, text: item.text, citations: item.citations }, citable)),
  )();
  return { kept: rows, dropped };
}
