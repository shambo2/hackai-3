/**
 * Managers, phase 2: a creator finds a manager through a referral.
 *
 * Three pure steps (no I/O, no LLM, no clock). The server layer maps DB rows
 * into the plain input types below.
 *
 * 1. similarCreators(requester, creators)
 *      keep c ≠ requester with normalize(c.niche) = normalize(requester.niche)
 *      and  minRatio ≤ c.followerCount / requester.followerCount ≤ maxRatio
 *      (defaults 0.5 and 2, inclusive). Creators missing niche or follower
 *      count are excluded. Order: |ln(ratio)| asc (closest size first), id asc.
 *
 * 2. rankManagers(similar, managerships, clientAnswers)
 *      One vote per client: answers are first reduced to each client's LATEST answer
 *      about M (latestAnswerPerClient: max answeredAt, then the larger id). Older answers
 *      by the same client never count, for the score or for any shown number.
 *
 *      Ranking (score) uses creators like you: clients of M = similar creators with a
 *      managership row to M (or with an answer about M). Only their latest answers count.
 *      With n = number of such answers (= answering similar clients):
 *
 *        commissionMid(a) = midpoint of a.commissionRange in percent
 *                           ("15-20%" → 17.5, "15 to 20 percent" → 17.5, "20%" → 20;
 *                            unparseable or > 100 → unknown)
 *        commissionValue  = clamp((COMMISSION_HIGH_PCT − avgMid) / (HIGH − LOW), 0, 1)
 *                           avgMid = mean of the known midpoints; none known → NEUTRAL (0.5)
 *        againValue       = (# again = "yes") / (# answers with again set); none → NEUTRAL
 *                           ("unsure" and "no" count in the denominator only)
 *        dealsValue       = (# dealsCameIn = true) / (# answers with dealsCameIn set); none → NEUTRAL
 *        base             = W_COMMISSION·commissionValue + W_AGAIN·againValue + W_DEALS·dealsValue
 *                           (0.30 / 0.45 / 0.25, sum 1)
 *        penalty          = Σ_kind RED_FLAG_PENALTIES[kind] × (# answers reporting kind) / n
 *        confidence       = n / (n + CONFIDENCE_K)            (K = 1: one client → 0.5)
 *        score            = max(0, base − penalty) × confidence
 *
 *      A manager with clients but no answers gets score 0 (nothing to cite).
 *      Order: score desc, managerId asc. Every component carries the answer ids
 *      it was computed from, for citations (F9).
 *
 *      Shown numbers (RankedManager.allClients) use EVERY client of M with an answer,
 *      similar or not (the same set the manager brief counts), one latest answer each.
 *      All stats share one denominator N = number of those clients:
 *        again.total = deals.total = N; positive = clients whose latest answer says
 *        yes / true (a skipped or "unsure" field counts as not yes); answerIds = the N
 *        latest answers (one citation set). commission averages the latest answers that
 *        parse. Red-flag count = clients whose latest answer reports the kind, share = count / N.
 *      Similarity ranks managers; it never shrinks the shown counts.
 *
 *      Answered denominator (additive, for the card): a client who SKIPPED a question (field
 *      null/undefined) did not answer it. For again and deals:
 *        answered         = clients whose latest answer set the field (yes, no or unsure)
 *        answeredShare    = positive / answered, null when answered = 0
 *        answeredAnswerIds = those answers
 *      allClients.againAnswered / dealsAnswered repeat the count. Card rule: "positive of
 *      answered" (e.g. no + unsure + skipped → "0 of 2 got paid deals"); answered = 0 → show
 *      "No answer yet", never "0 of 0". total (= N) is unchanged for existing readers.
 *      dealsCameIn "unsure" counts in answered only; ranking treats it as unset (as before).
 *
 *      Readiness range = min..max follower count at which the manager's similar
 *      clients signed. Per client: answer.followersAtSigning (first non-null, by
 *      answer id) → managership.followersAtSigning → the creator's current
 *      followerCount (source "current"). Label e.g. "30K-60K".
 *
 * 3. bestReferralPath(ties, requesterId, manager)
 *      Among the manager's clients who answered again = "yes", the one with the
 *      strongest path from the requester (findPaths, max 3 hops, ranked by
 *      effectiveStrength, then fewer hops, then clientId asc). null if none is
 *      reachable.
 */
import { findPaths, type PathOptions, type PathResult } from "./paths";
import type { AnswerAgain, TieInput } from "./types";

// ---------------------------------------------------------------------------
// Constants (tunable against seed data)
// ---------------------------------------------------------------------------

/** Similar size band: candidate followers / requester followers, inclusive. */
export const SIMILAR_MIN_RATIO = 0.5;
export const SIMILAR_MAX_RATIO = 2;

/** Commission at or below LOW scores 1; at or above HIGH scores 0; linear between. */
export const COMMISSION_LOW_PCT = 10;
export const COMMISSION_HIGH_PCT = 30;

/** Value used for a component with no data. */
export const NEUTRAL_COMPONENT = 0.5;

export interface ManagerScoreWeights {
  commission: number;
  again: number;
  deals: number;
}

export const MANAGER_SCORE_WEIGHTS: Readonly<ManagerScoreWeights> = Object.freeze({
  commission: 0.3,
  again: 0.45,
  deals: 0.25,
});

export const RED_FLAG_KINDS = ["upfront_fee", "long_exclusive", "cut_of_own_deals", "other"] as const;
export type RedFlagKind = (typeof RED_FLAG_KINDS)[number];

/** Penalty per red-flag kind, scaled by the share of answers reporting it. */
export const RED_FLAG_PENALTIES: Readonly<Record<RedFlagKind, number>> = Object.freeze({
  upfront_fee: 0.3,
  long_exclusive: 0.2,
  cut_of_own_deals: 0.2,
  other: 0.05,
});

/** An exclusive contract longer than this many months counts as long_exclusive. */
export const LONG_EXCLUSIVE_MONTHS = 12;

/** Small-sample shrinkage: confidence = n / (n + K). */
export const CONFIDENCE_K = 1;

// ---------------------------------------------------------------------------
// Input types (plain data; the server layer maps DB rows into these)
// ---------------------------------------------------------------------------

export interface CreatorProfileInput {
  id: string;
  /** Compared trimmed and case-insensitive. Missing → never similar. */
  niche?: string | null;
  /** Current follower count. Missing, non-finite or <= 0 → never similar. */
  followerCount?: number | null;
}

/** creator `creatorId` is (or was) represented by manager `managerId`. */
export interface ManagershipInput {
  creatorId: string;
  managerId: string;
  /** Followers when the creator signed, if known. */
  followersAtSigning?: number | null;
}

/** One seeded/collected answer from a manager's client about that manager. */
export interface ManagerClientAnswerInput {
  id: string;
  creatorId: string;
  managerId: string;
  /** Free text, e.g. "15-20%", "20%", "15 to 20 percent". */
  commissionRange?: string | null;
  /** Free text, e.g. "12 months", "2 years exclusive". */
  contractLength?: string | null;
  /** Free text, e.g. "30 days notice", "exclusive, no early exit". */
  exitTerms?: string | null;
  /** Would sign with this manager again. */
  again?: AnswerAgain | null;
  /**
   * Did paid deals come in through the manager? true / false / "unsure" / skipped (null).
   * The server maps whatever the seed stores (a flag or a deals count > 0) to this.
   * Ranking reads only true/false; "unsure" counts as answered (not yes) in the shown stats.
   */
  dealsCameIn?: boolean | "unsure" | null;
  /** Red flags: a list, or one string split on , ; or newlines. Codes or free text. */
  redFlags?: readonly string[] | string | null;
  /** Followers when this client signed, if the answer says. */
  followersAtSigning?: number | null;
  /**
   * When the answer was given: ISO string or epoch ms. Picks each client's latest answer.
   * Missing or unparseable sorts oldest; equal times fall back to the larger id.
   */
  answeredAt?: string | number | null;
}

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export interface SimilarCreator {
  id: string;
  niche: string;
  followerCount: number;
  /** followerCount / requester.followerCount */
  ratio: number;
}

export interface SimilarOptions {
  minRatio?: number;
  maxRatio?: number;
}

export interface ComponentScore {
  /** 0..1 value used in the base score (NEUTRAL_COMPONENT when no data). */
  value: number;
  /** false when no answer had data for this component. */
  known: boolean;
  /** Answer ids this number came from. */
  answerIds: string[];
}

export interface CommissionScore extends ComponentScore {
  /** Mean of the parsed midpoints in percent, null when none parsed. */
  avgMidpointPct: number | null;
}

export interface ShareScore extends ComponentScore {
  /** Answers counted as positive ("yes" / dealsCameIn true). */
  positive: number;
  /** Answers with this field set. */
  total: number;
  /** positive / total, null when total = 0. */
  share: number | null;
  /** Ids of the positive answers (a subset of answerIds). */
  positiveAnswerIds: string[];
  /** Answers where the client answered this question (yes, no or unsure); skipped ones excluded. */
  answered: number;
  /** positive / answered, null when answered = 0. */
  answeredShare: number | null;
  /** Ids of the answered answers, sorted like the input. */
  answeredAnswerIds: string[];
}

export interface RedFlagSummary {
  kind: RedFlagKind;
  /** Answers reporting this kind. */
  count: number;
  /** count / n */
  share: number;
  /** RED_FLAG_PENALTIES[kind] × share */
  penalty: number;
  answerIds: string[];
  /** The raw flag texts as written (deduped, sorted). */
  texts: string[];
}

export interface ReadinessSource {
  creatorId: string;
  followers: number;
  source: "answer" | "managership" | "current";
  /** The answer the number came from (source "answer") or [] otherwise. */
  answerIds: string[];
}

export interface ReadinessRange {
  minFollowers: number;
  maxFollowers: number;
  /** e.g. "30K-60K", or "45K" when min = max. */
  label: string;
  /** One per client with a known count, sorted by followers asc then creatorId asc. */
  sources: ReadinessSource[];
}

export interface RankedManager {
  managerId: string;
  /** 1-based. */
  rank: number;
  score: number;
  base: number;
  penalty: number;
  confidence: number;
  /** Similar creators managed by this manager, sorted. */
  clientIds: string[];
  /** All answers counted, sorted. */
  answerIds: string[];
  commission: CommissionScore;
  again: ShareScore;
  deals: ShareScore;
  /** Sorted by penalty desc, then kind in RED_FLAG_KINDS order. */
  redFlags: RedFlagSummary[];
  readiness: ReadinessRange | null;
  /** Similar clients whose latest answer says again = "yes", sorted. Referral candidates. */
  happyClientIds: string[];
  /** clientId → that client's again = "yes" answer ids (sorted). Keys = happyClientIds. */
  happyAnswerIds: Record<string, string[]>;
  /**
   * The numbers to SHOW: every client of this manager with an answer (similar or not), one
   * latest answer each, one shared denominator. The score above ranks on similar clients only.
   */
  allClients: ManagerClientStats;
}

/** Shown stats over one client set (see the rankManagers doc above). */
export interface ManagerClientStats {
  /** Clients with at least one answer about this manager, sorted. N = length. */
  clientIds: string[];
  /** Each client's latest answer, sorted by id (length N). The shared citation set. */
  answerIds: string[];
  /** Mean over the latest answers whose commission parses; answerIds = those answers. */
  commission: CommissionScore;
  /** total = N, answerIds = all N latest answers. */
  again: ShareScore;
  /** total = N, answerIds = all N latest answers. */
  deals: ShareScore;
  /** = again.answered: clients whose latest answer set "would sign again" (yes/no/unsure). */
  againAnswered: number;
  /** = deals.answered: clients whose latest answer set "paid deals" (yes/no/unsure). Card denominator. */
  dealsAnswered: number;
  /** count = clients reporting the kind, share = count / N; penalty uses the same weights. */
  redFlags: RedFlagSummary[];
}

export interface RankManagersOptions {
  weights?: Partial<ManagerScoreWeights>;
  redFlagPenalties?: Partial<Record<RedFlagKind, number>>;
  commissionLowPct?: number;
  commissionHighPct?: number;
  confidenceK?: number;
}

export interface ReferralPath {
  managerId: string;
  /** The happy client the ask goes to. */
  clientId: string;
  path: PathResult;
  /** That client's again = "yes" answers about this manager (for citation). */
  answerIds: string[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normNiche(n: string | null | undefined): string | null {
  if (typeof n !== "string") return null;
  const t = n.trim().toLowerCase();
  return t ? t : null;
}

function validCount(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/**
 * Commission midpoint in percent.
 *   "15-20%" / "15–20%" / "15 to 20 percent" → 17.5 (mean of the two ends)
 *   "20%" / "20" → 20 (first number when there is no range)
 *   no number, a negative or a value > 100 → null
 */
export function parseCommissionMidpoint(text: string | null | undefined): number | null {
  if (typeof text !== "string") return null;
  const range = /(\d+(?:\.\d+)?)\s*%?\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)/i.exec(text);
  let mid: number;
  if (range) {
    mid = (Number(range[1]) + Number(range[2])) / 2;
  } else {
    const one = /\d+(?:\.\d+)?/.exec(text);
    if (!one) return null;
    mid = Number(one[0]);
  }
  return Number.isFinite(mid) && mid >= 0 && mid <= 100 ? mid : null;
}

/** Contract length in months: "18 months" → 18, "2 years" → 24, "1 yr" → 12. Unparseable → null. */
export function parseContractMonths(text: string | null | undefined): number | null {
  if (typeof text !== "string") return null;
  const m = /(\d+(?:\.\d+)?)\s*(years?|yrs?|months?|mos?)\b/i.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  return /^y/i.test(m[2]) ? n * 12 : n;
}

/**
 * A negated exclusivity phrase: "non-exclusive", "non exclusive", "nonexclusive",
 * "not exclusive", "not exclusively", "isn't exclusive", "no exclusivity (clause)", "without exclusivity".
 * Optional trailing noun ("clause", "contract", ...) is part of the phrase.
 */
const NEGATED_EXCLUSIVE =
  /\b(?:non\s*-?\s*|(?:not|no|never|without|isn'?t|wasn'?t)\s+(?:an?\s+)?)exclusiv(?:e|ely|ity)\b(?:\s+(?:clause|contract|deal|agreement|terms?))?/gi;

/**
 * "exclusive", "exclusively" or "exclusivity" as a whole word, after negated phrases are
 * removed. Missing a real exclusive contract costs more than a false flag, so all three count.
 */
const EXCLUSIVE_WORD = /\bexclusiv(?:e|ely|ity)\b/i;

/** Text with every negated exclusivity phrase blanked out. */
function stripNegatedExclusive(text: string): string {
  return text.replace(NEGATED_EXCLUSIVE, " ");
}

/** True when the text says the contract IS exclusive (word match, negations ignored). */
export function mentionsExclusive(text: string): boolean {
  return EXCLUSIVE_WORD.test(stripNegatedExclusive(text));
}

/**
 * Classify one red-flag text (code or free text) by keyword:
 *   upfront_fee       "upfront", "up front", "up-front", "signing fee", "pay to join"
 *   long_exclusive    "exclusive", "exclusively" or "exclusivity" as a whole word, not
 *                     negated ("non-exclusive", "not exclusive", "no exclusivity" do not count)
 *   cut_of_own_deals  "own deal", "self-found", "self found", "deals i found", "my own"
 *   other             anything else non-empty ("none"/"no"/"n/a" → null)
 * A text that is only a negated exclusivity phrase ("Non-exclusive", "no exclusivity
 * clause") is not a red flag → null.
 */
export function classifyRedFlag(text: string): RedFlagKind | null {
  const t = text.trim().toLowerCase().replace(/_/g, " ");
  if (!t || t === "none" || t === "no" || t === "n/a" || t === "na") return null;
  if (/up\s*-?\s*front|signing fee|pay to join/.test(t)) return "upfront_fee";
  if (/cut of own|own deal|self\s*-?\s*found|deals i found|my own/.test(t)) return "cut_of_own_deals";
  const rest = stripNegatedExclusive(t);
  if (EXCLUSIVE_WORD.test(rest)) return "long_exclusive";
  if (rest !== t && !/[a-z0-9]/.test(rest)) return null;
  return "other";
}

function splitFlags(flags: ManagerClientAnswerInput["redFlags"]): string[] {
  if (flags == null) return [];
  const list = typeof flags === "string" ? flags.split(/[,;\n]/) : [...flags];
  return list.map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * Red-flag kinds in one answer: the classified redFlags, plus long_exclusive
 * when contractLength or exitTerms says "exclusive" (not negated, see mentionsExclusive)
 * and the contract is longer
 * than LONG_EXCLUSIVE_MONTHS. Returns kind → raw texts.
 */
export function answerRedFlags(a: ManagerClientAnswerInput): Map<RedFlagKind, string[]> {
  const out = new Map<RedFlagKind, string[]>();
  const add = (k: RedFlagKind, text: string) => {
    const list = out.get(k);
    if (list) list.push(text);
    else out.set(k, [text]);
  };
  for (const f of splitFlags(a.redFlags)) {
    const k = classifyRedFlag(f);
    if (k) add(k, f);
  }
  if (!out.has("long_exclusive")) {
    const terms = `${a.contractLength ?? ""} ${a.exitTerms ?? ""}`;
    const months = parseContractMonths(a.contractLength);
    if (mentionsExclusive(terms) && months !== null && months > LONG_EXCLUSIVE_MONTHS) {
      add("long_exclusive", (a.contractLength ?? "").trim());
    }
  }
  return out;
}

/** 950 → "950", 30000 → "30K", 12500 → "12.5K", 1200000 → "1.2M". */
export function formatFollowers(n: number): string {
  const fmt = (x: number) => String(Math.round(x * 10) / 10);
  if (n >= 1_000_000) return `${fmt(n / 1_000_000)}M`;
  if (n >= 1_000) return `${fmt(n / 1_000)}K`;
  return String(Math.round(n));
}

// ---------------------------------------------------------------------------
// 1. Similar creators
// ---------------------------------------------------------------------------

/** Same niche and follower ratio within [minRatio, maxRatio]; closest size first, then id. */
export function similarCreators(
  requester: CreatorProfileInput,
  creators: readonly CreatorProfileInput[],
  opts?: SimilarOptions,
): SimilarCreator[] {
  const niche = normNiche(requester.niche);
  const base = validCount(requester.followerCount);
  if (niche === null || base === null) return [];
  const minRatio = opts?.minRatio ?? SIMILAR_MIN_RATIO;
  const maxRatio = opts?.maxRatio ?? SIMILAR_MAX_RATIO;
  const out: SimilarCreator[] = [];
  const seen = new Set<string>();
  for (const c of creators) {
    if (c.id === requester.id || seen.has(c.id)) continue;
    const n = normNiche(c.niche);
    const f = validCount(c.followerCount);
    if (n !== niche || f === null) continue;
    const ratio = f / base;
    if (ratio < minRatio || ratio > maxRatio) continue;
    seen.add(c.id);
    out.push({ id: c.id, niche: (c.niche ?? "").trim(), followerCount: f, ratio });
  }
  return out.sort((a, b) => {
    const da = Math.abs(Math.log(a.ratio));
    const db = Math.abs(Math.log(b.ratio));
    return da !== db ? da - db : cmpStr(a.id, b.id);
  });
}

// ---------------------------------------------------------------------------
// 2. Rank managers
// ---------------------------------------------------------------------------

function answerTime(t: ManagerClientAnswerInput["answeredAt"]): number {
  if (typeof t === "number") return Number.isFinite(t) ? t : -Infinity;
  if (typeof t === "string") {
    const ms = Date.parse(t);
    return Number.isFinite(ms) ? ms : -Infinity;
  }
  return -Infinity;
}

/**
 * One vote per client: each (managerId, creatorId) pair's latest answer.
 * Latest = max answeredAt (missing or unparseable = oldest), then the larger id.
 * Returns the kept answers sorted by id. Input order does not matter.
 */
export function latestAnswerPerClient(answers: readonly ManagerClientAnswerInput[]): ManagerClientAnswerInput[] {
  const best = new Map<string, ManagerClientAnswerInput>();
  for (const a of answers) {
    const key = `${a.managerId}\u0001${a.creatorId}`;
    const cur = best.get(key);
    if (!cur) {
      best.set(key, a);
      continue;
    }
    const ta = answerTime(a.answeredAt);
    const tc = answerTime(cur.answeredAt);
    if (ta > tc || (ta === tc && cmpStr(a.id, cur.id) > 0)) best.set(key, a);
  }
  return [...best.values()].sort((x, y) => cmpStr(x.id, y.id));
}

/**
 * denominator "known": answers with the field unset are left out (ranking; none → NEUTRAL).
 * denominator "all":   every answer is in the denominator and unset counts as not positive
 *                      (shown stats, so every stat shares one denominator).
 */
function shareScore(
  answers: readonly ManagerClientAnswerInput[],
  pick: (a: ManagerClientAnswerInput) => boolean | null,
  denominator: "known" | "all" = "known",
  isAnswered: (a: ManagerClientAnswerInput) => boolean = (a) => pick(a) !== null,
): ShareScore {
  const answerIds: string[] = [];
  const positiveAnswerIds: string[] = [];
  const answeredAnswerIds: string[] = [];
  let answeredPositive = 0;
  for (const a of answers) {
    const v = pick(a);
    if (isAnswered(a)) {
      answeredAnswerIds.push(a.id);
      if (v) answeredPositive++;
    }
    if (v === null && denominator === "known") continue;
    answerIds.push(a.id);
    if (v) positiveAnswerIds.push(a.id);
  }
  const total = answerIds.length;
  const positive = positiveAnswerIds.length;
  const share = total > 0 ? positive / total : null;
  return {
    value: share ?? NEUTRAL_COMPONENT,
    known: total > 0,
    answerIds,
    positive,
    total,
    share,
    positiveAnswerIds,
    answered: answeredAnswerIds.length,
    answeredShare: answeredAnswerIds.length > 0 ? answeredPositive / answeredAnswerIds.length : null,
    answeredAnswerIds,
  };
}

/** Group similar creators by manager and score each manager from its clients' answers. */
export function rankManagers(
  similar: readonly CreatorProfileInput[],
  managerships: readonly ManagershipInput[],
  clientAnswers: readonly ManagerClientAnswerInput[],
  opts?: RankManagersOptions,
): RankedManager[] {
  const W = { ...MANAGER_SCORE_WEIGHTS, ...opts?.weights };
  const P: Record<RedFlagKind, number> = { ...RED_FLAG_PENALTIES, ...opts?.redFlagPenalties };
  const low = opts?.commissionLowPct ?? COMMISSION_LOW_PCT;
  const high = opts?.commissionHighPct ?? COMMISSION_HIGH_PCT;
  const K = opts?.confidenceK ?? CONFIDENCE_K;

  const byId = new Map<string, CreatorProfileInput>();
  for (const c of similar) if (!byId.has(c.id)) byId.set(c.id, c);

  // manager → client ids; (client, manager) → managership
  const clients = new Map<string, Set<string>>();
  const ship = new Map<string, ManagershipInput>();
  const join = (managerId: string, creatorId: string) => {
    const set = clients.get(managerId);
    if (set) set.add(creatorId);
    else clients.set(managerId, new Set([creatorId]));
  };
  const pairKey = (c: string, m: string) => `${c}\u0001${m}`;
  for (const m of managerships) {
    if (!byId.has(m.creatorId)) continue;
    join(m.managerId, m.creatorId);
    if (!ship.has(pairKey(m.creatorId, m.managerId))) ship.set(pairKey(m.creatorId, m.managerId), m);
  }
  const answersByManager = new Map<string, ManagerClientAnswerInput[]>();
  // One vote per client: each client's latest answer about each manager, sorted by id.
  const latestAll = latestAnswerPerClient(clientAnswers);
  for (const a of latestAll) {
    if (!byId.has(a.creatorId)) continue;
    join(a.managerId, a.creatorId);
    const list = answersByManager.get(a.managerId);
    if (list) list.push(a);
    else answersByManager.set(a.managerId, [a]);
  }

  /** commission / again / deals / red flags over one list of answers (one per client). */
  const summarize = (answers: readonly ManagerClientAnswerInput[], denominator: "known" | "all") => {
    const n = answers.length;
    const mids: { id: string; mid: number }[] = [];
    for (const a of answers) {
      const mid = parseCommissionMidpoint(a.commissionRange);
      if (mid !== null) mids.push({ id: a.id, mid });
    }
    const avgMid = mids.length > 0 ? mids.reduce((s, x) => s + x.mid, 0) / mids.length : null;
    const commission: CommissionScore = {
      value: avgMid === null ? NEUTRAL_COMPONENT : high > low ? clamp01((high - avgMid) / (high - low)) : 0,
      known: avgMid !== null,
      answerIds: mids.map((x) => x.id),
      avgMidpointPct: avgMid,
    };
    const again = shareScore(answers, (a) => (a.again == null ? null : a.again === "yes"), denominator);
    const deals = shareScore(
      answers,
      (a) => (typeof a.dealsCameIn === "boolean" ? a.dealsCameIn : null),
      denominator,
      (a) => a.dealsCameIn != null, // "unsure" answered the question; null/undefined skipped it
    );

    const flagIds = new Map<RedFlagKind, string[]>();
    const flagTexts = new Map<RedFlagKind, Set<string>>();
    for (const a of answers) {
      for (const [k, texts] of answerRedFlags(a)) {
        const ids = flagIds.get(k);
        if (ids) ids.push(a.id);
        else flagIds.set(k, [a.id]);
        const ts = flagTexts.get(k) ?? new Set<string>();
        for (const t of texts) if (t) ts.add(t);
        flagTexts.set(k, ts);
      }
    }
    const redFlags: RedFlagSummary[] = RED_FLAG_KINDS.filter((k) => flagIds.has(k))
      .map((k) => {
        const ids = flagIds.get(k) ?? [];
        const share = n > 0 ? ids.length / n : 0;
        return {
          kind: k,
          count: ids.length,
          share,
          penalty: (P[k] ?? 0) * share,
          answerIds: ids,
          texts: [...(flagTexts.get(k) ?? [])].sort(cmpStr),
        };
      })
      .sort((a, b) =>
        b.penalty !== a.penalty ? b.penalty - a.penalty : RED_FLAG_KINDS.indexOf(a.kind) - RED_FLAG_KINDS.indexOf(b.kind),
      );
    return { commission, again, deals, redFlags };
  };

  const scored: Omit<RankedManager, "rank">[] = [];
  for (const [managerId, set] of clients) {
    const clientIds = [...set].sort(cmpStr);
    const answers = answersByManager.get(managerId) ?? [];
    const n = answers.length; // = answering similar clients (one latest answer each)

    // Score: similar clients only, unset fields left out of each share (none → NEUTRAL).
    const { commission, again, deals, redFlags } = summarize(answers, "known");
    const penalty = redFlags.reduce((s, f) => s + f.penalty, 0);

    const base = W.commission * commission.value + W.again * again.value + W.deals * deals.value;
    const confidence = n > 0 ? n / (n + K) : 0;
    const score = n > 0 ? Math.max(0, base - penalty) * confidence : 0;

    // Shown stats: every client of this manager with an answer, one shared denominator.
    const shownAnswers = latestAll.filter((a) => a.managerId === managerId);
    const shown = summarize(shownAnswers, "all");
    const allClients: ManagerClientStats = {
      clientIds: [...new Set(shownAnswers.map((a) => a.creatorId))].sort(cmpStr),
      answerIds: shownAnswers.map((a) => a.id),
      ...shown,
      againAnswered: shown.again.answered,
      dealsAnswered: shown.deals.answered,
    };

    // Readiness
    const sources: ReadinessSource[] = [];
    for (const cid of clientIds) {
      const fromAnswer = answers.find((a) => a.creatorId === cid && validCount(a.followersAtSigning) !== null);
      const fromShip = validCount(ship.get(pairKey(cid, managerId))?.followersAtSigning);
      const current = validCount(byId.get(cid)?.followerCount);
      if (fromAnswer) {
        sources.push({
          creatorId: cid,
          followers: fromAnswer.followersAtSigning as number,
          source: "answer",
          answerIds: [fromAnswer.id],
        });
      } else if (fromShip !== null) {
        sources.push({ creatorId: cid, followers: fromShip, source: "managership", answerIds: [] });
      } else if (current !== null) {
        sources.push({ creatorId: cid, followers: current, source: "current", answerIds: [] });
      }
    }
    sources.sort((a, b) => a.followers - b.followers || cmpStr(a.creatorId, b.creatorId));
    let readiness: ReadinessRange | null = null;
    if (sources.length > 0) {
      const minFollowers = sources[0].followers;
      const maxFollowers = sources[sources.length - 1].followers;
      const lo = formatFollowers(minFollowers);
      const hi = formatFollowers(maxFollowers);
      readiness = { minFollowers, maxFollowers, label: lo === hi ? lo : `${lo}-${hi}`, sources };
    }

    const happyAnswerIds: Record<string, string[]> = {};
    for (const a of answers) {
      if (a.again !== "yes") continue;
      (happyAnswerIds[a.creatorId] ??= []).push(a.id); // answers are already sorted by id
    }

    scored.push({
      managerId,
      score,
      base,
      penalty,
      confidence,
      clientIds,
      answerIds: answers.map((a) => a.id),
      commission,
      again,
      deals,
      redFlags,
      readiness,
      happyClientIds: Object.keys(happyAnswerIds).sort(cmpStr),
      happyAnswerIds,
      allClients,
    });
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : cmpStr(a.managerId, b.managerId)));
  return scored.map((m, i) => ({ ...m, rank: i + 1 }));
}

// ---------------------------------------------------------------------------
// 3. Best referral path
// ---------------------------------------------------------------------------

/**
 * Strongest path (findPaths, ≤ 3 hops) from the requester to one of the
 * manager's clients who would sign again. Picks max effectiveStrength, then
 * fewer hops, then clientId asc. null when no happy client is reachable.
 */
export function bestReferralPath(
  ties: readonly TieInput[],
  requesterId: string,
  manager: Pick<RankedManager, "managerId" | "happyClientIds" | "happyAnswerIds">,
  opts?: PathOptions,
): ReferralPath | null {
  const paths = findPaths(ties, requesterId, opts);
  let best: { clientId: string; path: PathResult } | null = null;
  for (const clientId of [...manager.happyClientIds].sort(cmpStr)) {
    if (clientId === requesterId) continue;
    const path = paths.get(clientId);
    if (!path) continue;
    if (
      !best ||
      path.effectiveStrength > best.path.effectiveStrength ||
      (path.effectiveStrength === best.path.effectiveStrength && path.hopCount < best.path.hopCount)
    ) {
      best = { clientId, path };
    }
  }
  if (!best) return null;
  return {
    managerId: manager.managerId,
    clientId: best.clientId,
    path: best.path,
    answerIds: [...(manager.happyAnswerIds[best.clientId] ?? [])].sort(cmpStr),
  };
}
