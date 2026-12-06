// Row types mirroring the SQLite schema (docs/Witness_Build_Plan.md, Data model).
// IDs are TEXT everywhere except events.id (INTEGER AUTOINCREMENT, used as the
// SSE `id:` / Last-Event-ID cursor). See docs/DECISIONS.md.

export { BRAND_KINDS, CREATOR_NETWORKS, DEALS_CAME_IN_VALUES, type BrandKind, type CreatorNetwork, type DealsCameIn } from "@/lib/api/enums";
import type { BrandKind, CreatorNetwork, DealsCameIn } from "@/lib/api/enums";

// Shared enums: single source in src/lib/api/enums.ts (re-exported here, old names kept).
import { ANSWER_AGAIN_VALUES, BRIEF_ITEM_KINDS, type AnswerAgain, type BriefItemKind } from "@/lib/api/enums";
export {
  ANSWER_AGAIN_VALUES,
  BRIEF_ITEM_KINDS,
  EVIDENCE_TYPES,
  ROUTE_STATUSES,
  TIE_TYPES,
  type AnswerAgain,
  type BriefItemKind,
  type EvidenceType,
  type RouteStatus,
  type TieType,
} from "@/lib/api/enums";
import type { EvidenceType, RouteStatus, TieType } from "@/lib/api/enums";

export const CHECK_STATUSES = ["running", "complete", "failed"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** Alias of ANSWER_AGAIN_VALUES (src/lib/api/enums.ts). */
export const AGAIN_VALUES = ANSWER_AGAIN_VALUES;
export type AgainValue = AnswerAgain;

/** Alias of BRIEF_ITEM_KINDS (src/lib/api/enums.ts). */
export const BRIEF_KINDS = BRIEF_ITEM_KINDS;
export type BriefKind = BriefItemKind;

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
  /** "brands" (every original row) or "managers" (manager-world subgraph). Migration 7. */
  network: CreatorNetwork;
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
  /** Where the row came from (migration 8). Absent in seed specs; the DB default is 'seed'. */
  source?: EvidenceSource;
}

/** 'gmail' / 'calendar' rows come from the presenter's Google import and stay off scoring and the board. */
export type EvidenceSource = "seed" | "gmail" | "calendar";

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
  /** Null when the insider skipped "work with them again?" (optional since migration 5). */
  again: AgainValue | null;
  red_flags: string | null;
  note: string | null;
  created_at: string;
  /** The one-tap label as shown to the insider, e.g. "46-75 days (net-60)" (migration 2). */
  days_to_pay_label: string | null;
  /** Manager answers (migration 7). One-tap labels, verbatim: "15-20%", "24 months", "30 days notice". */
  commission_range: string | null;
  contract_length: string | null;
  exit_terms: string | null;
  deals_came_in: DealsCameIn | null;
}

/** A creator signed with a manager (brands.kind = 'manager'). Migration 7. */
export interface ManagershipRow {
  id: string;
  creator_id: string;
  manager_id: string;
  signed_at: string;
  /** Null while still signed. */
  ended_at: string | null;
  /** Follower count when they signed; null = unknown (fall back to creators.followers). */
  followers_at_signing: number | null;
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
