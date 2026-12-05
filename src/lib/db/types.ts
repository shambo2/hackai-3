// Row types mirroring the SQLite schema (docs/Witness_Build_Plan.md, Data model).
// IDs are TEXT everywhere except events.id (INTEGER AUTOINCREMENT, used as the
// SSE `id:` / Last-Event-ID cursor). See docs/DECISIONS.md.

export const BRAND_KINDS = ["brand", "agency"] as const;
export type BrandKind = (typeof BRAND_KINDS)[number];

export const EVIDENCE_TYPES = ["email", "invoice", "post", "answer"] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const TIE_TYPES = ["shared_buyers", "email", "community", "contact", "met"] as const;
export type TieType = (typeof TIE_TYPES)[number];

export const CHECK_STATUSES = ["running", "complete", "failed"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const ROUTE_STATUSES = ["pending", "forwarded", "answered", "stalled", "rerouted"] as const;
export type RouteStatus = (typeof ROUTE_STATUSES)[number];

export const AGAIN_VALUES = ["yes", "no", "unsure"] as const;
export type AgainValue = (typeof AGAIN_VALUES)[number];

export const BRIEF_KINDS = ["ask_for", "avoid", "contact", "opener", "red_flag"] as const;
export type BriefKind = (typeof BRIEF_KINDS)[number];

export const NICHES = ["beauty", "fitness", "food", "tech"] as const;
export type Niche = (typeof NICHES)[number];

/** SQLite has no boolean; 0 | 1. */
export type SqlBool = 0 | 1;

export interface CreatorRow {
  id: string;
  name: string;
  handle: string;
  niche: Niche;
  followers: number;
  city: string;
  is_judge: SqlBool;
  /** Random URL-safe token (>=128 bits); null for creators that never get a link. */
  token: string | null;
}

export interface BrandRow {
  id: string;
  name: string;
  domain: string;
  kind: BrandKind;
  parent_brand_id: string | null;
}

export interface EvidenceRow {
  id: string;
  creator_id: string;
  brand_id: string;
  type: EvidenceType;
  detail: string;
  first_at: string;
  last_at: string;
  amount_usd: number | null;
  days_to_pay: number | null;
  weight: number;
}

export interface TieRow {
  id: string;
  /** Undirected: stored with a_id < b_id. */
  a_id: string;
  b_id: string;
  type: TieType;
  weight: number;
  detail: string;
}

export interface CheckRow {
  id: string;
  requester_id: string;
  brand_id: string;
  goal: string;
  offer_text: string | null;
  status: CheckStatus;
  created_at: string;
}

export interface RouteRow {
  id: string;
  check_id: string;
  insider_id: string;
  /** JSON array of creator IDs, requester first, insider last. */
  path_json: string;
  score: number;
  status: RouteStatus;
  token_mutual: string;
  token_insider: string;
  deadline_at: string | null;
}

export interface AnswerRow {
  id: string;
  route_id: string;
  rate_range: string | null;
  /** Parsed day count (parseDaysToPayOption) or an exact number. */
  days_to_pay: number | null;
  contact: string | null;
  again: AgainValue;
  red_flags: string | null;
  note: string | null;
  created_at: string;
  /** The one-tap label as shown to the insider, e.g. "46-75 days (net-60)" (migration 2). */
  days_to_pay_label: string | null;
}

export interface BriefItemRow {
  id: string;
  check_id: string;
  kind: BriefKind;
  text: string;
  /** JSON array of answer/evidence IDs. */
  citations_json: string;
}

export interface EventRow {
  id: number;
  check_id: string | null;
  ts: string;
  type: string;
  payload_json: string;
}
