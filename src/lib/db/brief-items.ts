// F9 write path: the only way the API should store brief items. Runs the deterministic
// grounding check from src/lib/graph against this check's citable ids and inserts only
// the kept items, in order, in one transaction. Dropped items are returned, never stored.
//
// There is deliberately no way to pass a wider citable set: the only valid citation
// targets are listCitableIdsForCheck(db, checkId) (merge-reviewer, Block 2).
import { groundBrief, type DroppedItem } from "@/lib/graph";
import type { Db } from "./open";
import { insertBriefItem, listBriefItems, listCitableIdsForCheck } from "./queries";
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

/** Ground `items` against listCitableIdsForCheck(db, checkId) and insert only the grounded ones. */
export function insertGroundedBriefItems<T extends BriefItemCandidate>(
  db: Db,
  checkId: string,
  items: readonly T[],
): GroundedInsertResult<T> {
  const citable = listCitableIdsForCheck(db, checkId);
  const { kept, dropped } = groundBrief(items, citable);
  const rows = db.transaction(() =>
    kept.map((item) => insertBriefItem(db, { checkId, kind: item.kind, text: item.text, citations: item.citations }, citable)),
  )();
  return { kept: rows, dropped };
}

/** A stored brief row with its parsed citation ids. */
export interface GroundedBriefItem {
  row: BriefItemRow;
  citations: string[];
}

function parseCitations(json: string): string[] | null {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? v.map(String) : null;
  } catch {
    return null;
  }
}

/**
 * Read path: a check's stored brief rows, minus any that fail grounding today (legacy rows
 * written before migration 3 with empty or malformed citations, or citing ids that no
 * longer exist). Order is preserved.
 */
export function listGroundedBriefItems(db: Db, checkId: string): GroundedBriefItem[] {
  const citable = listCitableIdsForCheck(db, checkId);
  const candidates = listBriefItems(db, checkId).map((row) => ({ row, citations: parseCitations(row.citations_json) ?? [] }));
  return groundBrief(candidates, citable).kept;
}
