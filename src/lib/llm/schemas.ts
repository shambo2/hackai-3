/**
 * Zod schemas for the 6 structured LLM calls: inputs (validated before any
 * network/cache work) and outputs (validated on every model reply, cache hit
 * and fixture). Exported for backend/frontend types.
 *
 * Output schemas used as `response_format` must have an object root, so list
 * outputs are wrapped (`{ questions }`, `{ matches }`, `{ items }`, `{ claims }`);
 * the call functions unwrap them.
 */
import { z } from "zod";
import {
  ANSWER_AGAIN_VALUES,
  BRIEF_ITEM_KINDS,
  CLAIM_STATUSES,
  EVIDENCE_TYPES,
} from "../api/enums";

// ---------------------------------------------------------------- shared

export const TargetKindSchema = z.enum(["brand", "agency", "manager"]);
export type TargetKind = z.infer<typeof TargetKindSchema>;
/** What parseTarget may return. Managers are resolved by exact name (no model call), and the
 *  brand-path response schema must stay byte-identical to origin/main (cache guard rail). */
export const ParsedTargetKindSchema = z.enum(["brand", "agency"]);

const id = z.string().trim().min(1).max(80);
const shortText = (max: number) => z.string().trim().min(1).max(max);

/** A brand/agency as known to the caller (usually a `brands` row or the parseTarget output). */
export const BrandRefSchema = z.object({
  name: shortText(120),
  domain: z.string().trim().max(200).nullish(),
  kind: TargetKindSchema.nullish(),
  category: z.string().trim().max(80).nullish(),
  /** Known related entities (e.g. the brand's agency, or the agency's client brand). */
  related: z
    .array(
      z.object({
        name: shortText(120),
        domain: z.string().trim().max(200).nullish(),
        kind: TargetKindSchema,
      }),
    )
    .max(10)
    .optional(),
});
export type BrandRef = z.infer<typeof BrandRefSchema>;

export const AgainSchema = z.enum(ANSWER_AGAIN_VALUES);
export type Again = z.infer<typeof AgainSchema>;

/** An insider answer as passed to synthesis / offer check. `id` is the answers.id (citable). */
export const AnswerForLlmSchema = z.object({
  id,
  insiderName: z.string().trim().max(120).nullish(),
  rateRange: z.string().trim().max(120).nullish(),
  daysToPay: z.union([z.string().trim().max(120), z.number()]).nullish(),
  contact: z.string().trim().max(200).nullish(),
  again: AgainSchema.nullish(),
  redFlags: z.string().trim().max(500).nullish(),
  note: z.string().trim().max(1000).nullish(),
  /** Which entity the insider dealt with, if known. */
  dealtWith: z.string().trim().max(120).nullish(),
  /** True for an answer given live in this check (e.g. Judge B), false/omitted for seeded or
   *  background answers. DEMO_MODE uses it to fill the brief/offer templates from the live
   *  answer; the model just sees it as data. */
  live: z.boolean().nullish(),
  // Managers feature: set only on answers about a manager (the input builder omits the keys on
  // brand answers, so brand inputs and their cache keys are byte-identical). Caps = FIELD_CAPS.
  /** Commission the client paid, the tapped label (e.g. "15-20%"). */
  commissionRange: z.string().trim().max(120).nullish(),
  /** Contract length label (e.g. "6 months", "24 months"). */
  contractLength: z.string().trim().max(120).nullish(),
  /** How the client can leave (e.g. "30 days notice, no fee", "Buyout fee to leave early"). */
  exitTerms: z.string().trim().max(200).nullish(),
  /** Did the manager bring in paid deals: yes | no | unsure. */
  dealsCameIn: z.string().trim().max(40).nullish(),
});
export type AnswerForLlm = z.infer<typeof AnswerForLlmSchema>;

/** Keys only manager answers carry (see AnswerForLlmSchema). */
export const MANAGER_ANSWER_KEYS = ["commissionRange", "contractLength", "exitTerms", "dealsCameIn"] as const;

/** True when an answer carries any manager field (the key is present, even if null). */
export function isManagerAnswer(a: AnswerForLlm): boolean {
  return MANAGER_ANSWER_KEYS.some((k) => a[k] !== undefined);
}

export const EvidenceTypeSchema = z.enum(EVIDENCE_TYPES);

/** An evidence row as passed to synthesis. `id` is the evidence.id (citable). */
export const EvidenceForLlmSchema = z.object({
  id,
  type: EvidenceTypeSchema,
  detail: shortText(500),
  creatorName: z.string().trim().max(120).nullish(),
  brandName: z.string().trim().max(120).nullish(),
  amountUsd: z.number().nullish(),
  daysToPay: z.number().nullish(),
  date: z.string().trim().max(40).nullish(),
});
export type EvidenceForLlm = z.infer<typeof EvidenceForLlmSchema>;

export const PersonSchema = z.object({
  id: z.string().trim().max(80).nullish(),
  name: shortText(120),
  handle: z.string().trim().max(80).nullish(),
  niche: z.string().trim().max(80).nullish(),
});
export type Person = z.infer<typeof PersonSchema>;

// ---------------------------------------------------------------- 1 parseTarget

export const ParseTargetInputSchema = z.object({
  /** Free text the creator typed: brand/agency name, domain, maybe the goal. */
  target: shortText(500),
  goal: z.string().trim().max(300).nullish(),
});
export type ParseTargetInput = z.infer<typeof ParseTargetInputSchema>;

export const TargetSchema = z.object({
  brand: shortText(120),
  domain: z.string().trim().max(200).nullable(),
  kind: ParsedTargetKindSchema,
  category: shortText(80),
  goal: shortText(200),
});
export type Target = z.infer<typeof TargetSchema>;

// ---------------------------------------------------------------- 2 designQuestions

export const QuestionFieldSchema = z.enum([
  "rate_range",
  "days_to_pay",
  "contact",
  "again",
  "red_flags",
  // Managers feature (backend-data; answers columns from migration 7).
  "commission_range",
  "contract_length",
  "exit_terms",
  "deals_came_in",
]);
export type QuestionField = z.infer<typeof QuestionFieldSchema>;

export const REQUIRED_QUESTION_FIELDS: readonly QuestionField[] = ["rate_range", "days_to_pay", "contact", "again"];
/** Canonical options for the `again` question; they map 1:1 to answers.again. */
export const AGAIN_OPTIONS: readonly Again[] = ANSWER_AGAIN_VALUES;

export const QuestionSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9_]{1,40}$/, "id must be snake_case, 1-40 chars"),
  field: QuestionFieldSchema,
  label: shortText(120),
  options: z.array(shortText(60)).min(2).max(6),
});
export type Question = z.infer<typeof QuestionSchema>;

/** Fields the brand designQuestions call may write. Manager one-tap sets are fixed server-side
 *  (no model call), and this keeps the brand response schema byte-identical to origin/main. */
export const BrandQuestionFieldSchema = QuestionFieldSchema.extract(["rate_range", "days_to_pay", "contact", "again", "red_flags"]);
const BrandQuestionSchema = QuestionSchema.extend({ field: BrandQuestionFieldSchema });

export const QuestionsOutputSchema = z
  .object({ questions: z.array(BrandQuestionSchema).min(4).max(5) })
  .superRefine((v, ctx) => {
    const fields: QuestionField[] = v.questions.map((q) => q.field);
    const ids = v.questions.map((q) => q.id);
    if (new Set(fields).size !== fields.length) {
      ctx.addIssue({ code: "custom", path: ["questions"], message: "each field may appear only once" });
    }
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["questions"], message: "question ids must be unique" });
    }
    for (const f of REQUIRED_QUESTION_FIELDS) {
      if (!fields.includes(f)) {
        ctx.addIssue({ code: "custom", path: ["questions"], message: `missing a question for field "${f}"` });
      }
    }
  });
export type QuestionsOutput = z.infer<typeof QuestionsOutputSchema>;

// ---------------------------------------------------------------- 3 matchEvidence

export const CandidateKindSchema = z.enum(["email_domain", "invoice_payer", "post", "answer", "other"]);

export const EvidenceCandidateSchema = z.object({
  id,
  kind: CandidateKindSchema,
  /** The raw text to judge: a domain, payer name, post caption, etc. */
  text: shortText(500),
});
export type EvidenceCandidate = z.infer<typeof EvidenceCandidateSchema>;

export const RelationSchema = z.enum(["brand", "agency", "none"]);

export const EvidenceMatchSchema = z
  .object({
    candidateId: id,
    matches: z.boolean(),
    relation: RelationSchema,
    reason: shortText(200),
  })
  .refine((m) => m.matches === (m.relation !== "none"), {
    message: "matches must be true exactly when relation is brand or agency",
    path: ["relation"],
  });
export type EvidenceMatch = z.infer<typeof EvidenceMatchSchema>;

export const MatchEvidenceOutputSchema = z.object({ matches: z.array(EvidenceMatchSchema).max(200) });
export type MatchEvidenceOutput = z.infer<typeof MatchEvidenceOutputSchema>;

// ---------------------------------------------------------------- 4 synthesizeBrief

/** Every stored brief kind (shared enum; the DB and board still accept "opener"). */
export const BriefItemKindSchema = z.enum(BRIEF_ITEM_KINDS);
export type BriefItemKind = z.infer<typeof BriefItemKindSchema>;

/** Kinds the model may write (synthesizeBrief@3). No "opener": it named the mutual but could only
 *  cite an answer that did not support it; the intro (draftIntro) already goes through the mutual. */
export const BriefLlmKindSchema = BriefItemKindSchema.exclude(["opener"]);
export type BriefLlmKind = z.infer<typeof BriefLlmKindSchema>;

/** Citations are required (min 1). The deterministic grounding check (src/lib/graph) then
 *  drops items whose citations don't reference existing answer/evidence ids (F9). */
export const CitationsSchema = z.array(id).min(1, "every item needs at least one citation id").max(8);

export const BriefItemSchema = z.object({
  kind: BriefLlmKindSchema,
  text: shortText(300),
  citations: CitationsSchema,
});
export type BriefItem = z.infer<typeof BriefItemSchema>;

export const BriefOutputSchema = z.object({ items: z.array(BriefItemSchema).min(1).max(12) });
export type BriefOutput = z.infer<typeof BriefOutputSchema>;

export const BriefContextSchema = z.object({
  brand: z.string().trim().max(120).nullish(),
  goal: z.string().trim().max(300).nullish(),
  /** Name of the mutual the intro goes through; the opener should name them. */
  mutualName: z.string().trim().max(120).nullish(),
  /** Ids (from `answers`) given live in this check, i.e. not seed-owned. Same meaning as
   *  `answers[].live`; either is enough. When present (even empty), DEMO_MODE trusts it and
   *  skips its content-based guess for the live insider answer. */
  liveAnswerIds: z.array(id).max(30).optional(),
  /** Managers feature: "manager" routes synthesizeBrief to the manager prompt. Never set on brand
   *  checks (absent keeps brand inputs, and their cache keys, byte-identical). */
  targetKind: TargetKindSchema.optional(),
});
export type BriefContext = z.infer<typeof BriefContextSchema>;

export const SynthesizeBriefInputSchema = z.object({
  answers: z.array(AnswerForLlmSchema).max(30),
  evidence: z.array(EvidenceForLlmSchema).max(60),
  context: BriefContextSchema.optional(),
});
export type SynthesizeBriefInput = z.infer<typeof SynthesizeBriefInputSchema>;

// ---------------------------------------------------------------- 5 checkOffer (F12, F15)

export const PublicFactSchema = z.object({
  id,
  fact: shortText(400),
  source: z.string().trim().max(200).nullish(),
});
export type PublicFact = z.infer<typeof PublicFactSchema>;

export const ClaimStatusSchema = z.enum(CLAIM_STATUSES);
export type ClaimStatus = z.infer<typeof ClaimStatusSchema>;

export const OfferClaimSchema = z
  .object({
    claim: shortText(200),
    status: ClaimStatusSchema,
    citations: z.array(id).max(8),
    /** One short sentence: why this status. */
    reason: shortText(240),
  })
  .refine((c) => c.status === "unverified" || c.citations.length > 0, {
    message: "consistent/contradicted claims need at least one citation id",
    path: ["citations"],
  });
export type OfferClaim = z.infer<typeof OfferClaimSchema>;

export const CheckOfferOutputSchema = z.object({ claims: z.array(OfferClaimSchema).min(1).max(10) });
export type CheckOfferOutput = z.infer<typeof CheckOfferOutputSchema>;

export const CheckOfferInputSchema = z.object({
  offerText: shortText(4000),
  answers: z.array(AnswerForLlmSchema).max(30),
  publicFacts: z.array(PublicFactSchema).max(30),
});
export type CheckOfferInput = z.infer<typeof CheckOfferInputSchema>;

// ---------------------------------------------------------------- 6 draftIntro

export const DraftIntroInputSchema = z.object({
  requester: PersonSchema,
  mutual: PersonSchema,
  insider: PersonSchema,
  goal: shortText(300),
});
export type DraftIntroInput = z.infer<typeof DraftIntroInputSchema>;

export const INTRO_MAX_WORDS = 90;

export const IntroSchema = z.object({
  subject: shortText(100),
  body: shortText(700),
});
export type Intro = z.infer<typeof IntroSchema>;

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

// ---------------------------------------------------------------- managers: referral intro

/** draftReferralIntro input as hashed and sent to the model: names only (citations are attached
 *  after the call, so they never change the cache key). */
export const ReferralIntroInputSchema = z.object({
  requester: z.object({ name: shortText(120) }),
  /** The first hop: the friend the message is written to. May be the client (direct tie). */
  mutual: z.object({ name: shortText(120) }),
  /** The manager's happy client the requester wants to ask. */
  client: z.object({ name: shortText(120) }),
  manager: z.object({ name: shortText(120) }),
});
export type ReferralIntroInput = z.infer<typeof ReferralIntroInputSchema>;

/** What the phase 2 route passes to draftReferralIntro. */
export const ReferralIntroRequestSchema = z.object({
  requesterName: shortText(120),
  mutualName: shortText(120),
  clientName: shortText(120),
  managerName: shortText(120),
  /** Answer ids behind "happy client" (ReferralPath.answerIds); returned as-is with the draft (F9). */
  citations: z.array(id).max(8).optional(),
});
export type ReferralIntroRequest = z.infer<typeof ReferralIntroRequestSchema>;

export const ReferralIntroSchema = IntroSchema.extend({ citations: z.array(id).max(8) });
export type ReferralIntro = z.infer<typeof ReferralIntroSchema>;
