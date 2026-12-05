// Mappers from SQLite rows to the plain shapes the pure graph functions take
// (types owned by src/lib/graph/types.ts). No scoring/path logic in this file.

import type { BrandInput, EvidenceInput, TieInput } from "../graph/types";
import type { Db } from "./connection";
import { getBrandFamilyIds, listAllEvidence, listBrands, listEvidenceForBrands, listTies } from "./queries";
import type { BrandRow, EvidenceRow, TieRow } from "./types";

export type { BrandInput, EvidenceInput, TieInput };

export function toEvidenceInput(r: EvidenceRow): EvidenceInput {
  return {
    id: r.id,
    creatorId: r.creator_id,
    brandId: r.brand_id,
    type: r.type,
    lastAt: r.last_at,
    weight: r.weight,
    amountUsd: r.amount_usd,
    daysToPay: r.days_to_pay,
  };
}

export function toTieInput(r: TieRow): TieInput {
  return { id: r.id, aId: r.a_id, bId: r.b_id, type: r.type, weight: r.weight, detail: r.detail };
}

export function toBrandInput(r: BrandRow): BrandInput {
  return { id: r.id, kind: r.kind, parentBrandId: r.parent_brand_id };
}

/** All undirected ties in the network. */
export function loadTieInputs(db: Db): TieInput[] {
  return listTies(db).map(toTieInput);
}

/** All evidence rows (any brand). insiderScores filters by target brand IDs itself. */
export function loadAllEvidenceInputs(db: Db): EvidenceInput[] {
  return listAllEvidence(db).map(toEvidenceInput);
}

/** All brands, for expandBrandIds. */
export function loadBrandInputs(db: Db): BrandInput[] {
  return listBrands(db).map(toBrandInput);
}

/**
 * Evidence that counts for a target brand: the brand plus its agencies (or, given an
 * agency, its parent brand and sibling agencies). Lumen and Glow Agency both resolve.
 */
export function loadTargetEvidenceInputs(db: Db, brandId: string): EvidenceInput[] {
  return listEvidenceForBrands(db, getBrandFamilyIds(db, brandId)).map(toEvidenceInput);
}

/** Brand IDs treated as "the target" for brandId (same result as graph expandBrandIds). */
export function loadTargetBrandIds(db: Db, brandId: string): string[] {
  return getBrandFamilyIds(db, brandId);
}
