/**
 * Shared types for the deterministic graph layer (F3 insider finder, F4 path
 * finder, F7 rerouting, F9 grounding). Shapes mirror the Build Plan data model
 * (camelCase). Backend loaders map DB rows into these shapes; nothing in
 * `src/lib/graph/**` performs I/O.
 */

// Shared enums: single source of truth in src/lib/api/enums.ts (import-free, no
// runtime deps), re-exported here under the same names so graph consumers are unchanged.
import type {
  AnswerAgain,
  BriefItemKind,
  EvidenceType,
  RouteStatus,
  TieType,
} from "@/lib/api/enums";

export type { AnswerAgain, BriefItemKind, EvidenceType, RouteStatus, TieType };

/** One row of `evidence` (creator X has worked with brand Y). */
export interface EvidenceInput {
  id: string;
  creatorId: string;
  brandId: string;
  type: EvidenceType;
  /** ISO timestamp of the most recent interaction; recency decay is measured from here. */
  lastAt: string;
  /** Strength of this evidence item, typically 0..1. Negative values are treated as 0. */
  weight: number;
  amountUsd?: number | null;
  daysToPay?: number | null;
}

/** One row of `ties`. Undirected: (aId, bId) and (bId, aId) are the same tie. */
export interface TieInput {
  id: string;
  aId: string;
  bId: string;
  type: TieType;
  /** 0..1. Edges with weight <= 0 are ignored; weights > 1 are clamped to 1. */
  weight: number;
  detail: string;
}

/** Minimal brand row needed to expand a brand to itself + its agencies. */
export interface BrandInput {
  id: string;
  kind?: "brand" | "agency" | "manager";
  parentBrandId?: string | null;
}

/** A brief line produced by the LLM synthesis step, before grounding (F9). */
export interface BriefItemInput {
  id?: string;
  kind: BriefItemKind;
  text: string;
  /** Answer or evidence IDs this line is based on. */
  citations: string[];
}
