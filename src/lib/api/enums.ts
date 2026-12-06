/**
 * The ONE source of truth for the shared domain enums. Import-free and client-safe.
 *
 * src/lib/db/types.ts re-exports these. The other copies (src/lib/graph/types.ts,
 * src/lib/llm/schemas.ts, src/components/ui/tokens.ts, src/components/ui/Feed.tsx) are
 * owned by other agents and should migrate to import from here; until then
 * src/lib/api/enums.test.ts fails the build (type-level) if any copy drifts.
 */

export const ROUTE_STATUSES = ["pending", "forwarded", "answered", "stalled", "rerouted"] as const;
export type RouteStatus = (typeof ROUTE_STATUSES)[number];

/** answers.again: would the insider work with this brand again? */
export const ANSWER_AGAIN_VALUES = ["yes", "no", "unsure"] as const;
export type AnswerAgain = (typeof ANSWER_AGAIN_VALUES)[number];

export const BRIEF_ITEM_KINDS = ["ask_for", "avoid", "contact", "opener", "red_flag"] as const;
export type BriefItemKind = (typeof BRIEF_ITEM_KINDS)[number];

/** "contract" (migration 7): a signed management agreement (managers feature). */
export const EVIDENCE_TYPES = ["email", "invoice", "post", "answer", "contract"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const TIE_TYPES = ["shared_buyers", "email", "community", "contact", "met"] as const;
export type TieType = (typeof TIE_TYPES)[number];

/** brands.kind. "manager" (migration 7) = a talent management company (managers feature). */
export const BRAND_KINDS = ["brand", "agency", "manager"] as const;
export type BrandKind = (typeof BRAND_KINDS)[number];

/** What POST /api/checks targets. Absent = "brand" (the default; the Lumen demo). */
export const CHECK_TARGET_KINDS = ["brand", "manager"] as const;
export type CheckTargetKind = (typeof CHECK_TARGET_KINDS)[number];

/**
 * creators.network (migration 7). "brands" = the original demo network (every pre-existing
 * row); "managers" = the manager-world subgraph. A brand board never shows "managers" nodes.
 */
export const CREATOR_NETWORKS = ["brands", "managers"] as const;
export type CreatorNetwork = (typeof CREATOR_NETWORKS)[number];

/** answers.deals_came_in (migration 7): did the manager actually bring deals? */
export const DEALS_CAME_IN_VALUES = ["yes", "no", "unsure"] as const;
export type DealsCameIn = (typeof DEALS_CAME_IN_VALUES)[number];

/** Offer-check claim status (F12). */
export const CLAIM_STATUSES = ["consistent", "contradicted", "unverified"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
