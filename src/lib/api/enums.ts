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

export const EVIDENCE_TYPES = ["email", "invoice", "post", "answer"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const TIE_TYPES = ["shared_buyers", "email", "community", "contact", "met"] as const;
export type TieType = (typeof TIE_TYPES)[number];

/** Offer-check claim status (F12). */
export const CLAIM_STATUSES = ["consistent", "contradicted", "unverified"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
