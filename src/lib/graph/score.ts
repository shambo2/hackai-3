/**
 * F3 — Insider scoring.
 *
 *   insiderScore = Σ_i  typeWeight(type_i) × weight_i × 0.5^(ageDays_i / HALF_LIFE_DAYS)
 *
 * where ageDays_i = (now − lastAt_i) in days (clamped at 0 for future dates).
 * Type weights encode how strongly each evidence type predicts "pays on time":
 * invoice > email > post > answer.
 */
import type { BrandInput, EvidenceInput, EvidenceType } from "./types";

/** Default per-type multipliers. Tunable against seed data. */
export const TYPE_WEIGHTS: Readonly<Record<EvidenceType, number>> = Object.freeze({
  invoice: 1.0,
  email: 0.7,
  post: 0.5,
  answer: 0.4,
  // Managers feature (backend-data, DECISIONS.md): a signed management contract is as strong as an invoice.
  contract: 1.0,
});

/** Recency half-life in days: evidence this old counts half. */
export const HALF_LIFE_DAYS = 180;

export const MS_PER_DAY = 86_400_000;

export interface ScoreOptions {
  typeWeights?: Partial<Record<EvidenceType, number>>;
  halfLifeDays?: number;
}

/** Per-evidence contribution, used to render "evidence chips". */
export interface EvidenceContribution {
  evidenceId: string;
  brandId: string;
  type: EvidenceType;
  ageDays: number;
  /** 0.5^(ageDays / halfLife) */
  decay: number;
  typeWeight: number;
  weight: number;
  /** typeWeight × weight × decay */
  contribution: number;
}

export interface InsiderScore {
  creatorId: string;
  score: number;
  /** Sorted by contribution desc, then evidenceId asc. */
  breakdown: EvidenceContribution[];
}

/** Age in days of an ISO timestamp relative to `now`; future dates → 0, invalid → Infinity. */
export function ageInDays(lastAt: string, now: Date): number {
  const t = Date.parse(lastAt);
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now.getTime() - t) / MS_PER_DAY);
}

/** Recency decay: 0.5^(ageDays / halfLifeDays). Age 0 → 1, one half-life → 0.5. */
export function decayFactor(ageDays: number, halfLifeDays: number = HALF_LIFE_DAYS): number {
  if (!Number.isFinite(ageDays)) return 0;
  return Math.pow(0.5, Math.max(0, ageDays) / halfLifeDays);
}

function resolveTypeWeight(type: EvidenceType, opts?: ScoreOptions): number {
  const w = opts?.typeWeights?.[type] ?? TYPE_WEIGHTS[type];
  return Number.isFinite(w) ? w : 0;
}

/** Contribution of one evidence item: typeWeight × max(0, weight) × decay. */
export function scoreEvidence(e: EvidenceInput, now: Date, opts?: ScoreOptions): EvidenceContribution {
  const ageDays = ageInDays(e.lastAt, now);
  const decay = decayFactor(ageDays, opts?.halfLifeDays ?? HALF_LIFE_DAYS);
  const typeWeight = resolveTypeWeight(e.type, opts);
  const weight = Number.isFinite(e.weight) ? Math.max(0, e.weight) : 0;
  return {
    evidenceId: e.id,
    brandId: e.brandId,
    type: e.type,
    ageDays,
    decay,
    typeWeight,
    weight,
    contribution: typeWeight * weight * decay,
  };
}

function byContribution(a: EvidenceContribution, b: EvidenceContribution): number {
  if (b.contribution !== a.contribution) return b.contribution - a.contribution;
  return a.evidenceId < b.evidenceId ? -1 : a.evidenceId > b.evidenceId ? 1 : 0;
}

/**
 * Score a list of evidence items (all assumed to belong to one creator).
 * Σ typeWeight × weight × 0.5^(ageDays/halfLife). Empty list → 0.
 */
export function insiderScore(
  evidence: readonly EvidenceInput[],
  now: Date,
  opts?: ScoreOptions,
): { score: number; breakdown: EvidenceContribution[] } {
  const breakdown = evidence.map((e) => scoreEvidence(e, now, opts)).sort(byContribution);
  const score = breakdown.reduce((s, c) => s + c.contribution, 0);
  return { score, breakdown };
}

/**
 * Score every creator with evidence for any of `targetBrandIds` (the brand plus
 * its agencies — see `expandBrandIds`). Returns creators with score > 0,
 * sorted by score desc, ties broken by creatorId asc.
 */
export function insiderScores(
  evidence: readonly EvidenceInput[],
  targetBrandIds: Iterable<string>,
  now: Date,
  opts?: ScoreOptions,
): InsiderScore[] {
  const targets = new Set(targetBrandIds);
  const byCreator = new Map<string, EvidenceInput[]>();
  for (const e of evidence) {
    if (!targets.has(e.brandId)) continue;
    const list = byCreator.get(e.creatorId);
    if (list) list.push(e);
    else byCreator.set(e.creatorId, [e]);
  }
  const out: InsiderScore[] = [];
  for (const [creatorId, items] of byCreator) {
    const { score, breakdown } = insiderScore(items, now, opts);
    if (score > 0) out.push({ creatorId, score, breakdown });
  }
  return out.sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.creatorId < b.creatorId ? -1 : a.creatorId > b.creatorId ? 1 : 0,
  );
}

/** Alias with the Build Plan name: `findInsiders(brandIds, evidence, now)`. */
export function findInsiders(
  brandIds: Iterable<string>,
  evidence: readonly EvidenceInput[],
  now: Date,
  opts?: ScoreOptions,
): InsiderScore[] {
  return insiderScores(evidence, brandIds, now, opts);
}

/**
 * The brand plus every agency whose `parentBrandId` is that brand, plus the
 * parent brand (and its other agencies) if `brandId` is itself an agency.
 * Sorted, deduplicated. One level deep.
 */
export function expandBrandIds(brandId: string, brands: readonly BrandInput[]): string[] {
  const ids = new Set<string>([brandId]);
  const self = brands.find((b) => b.id === brandId);
  if (self?.parentBrandId) ids.add(self.parentBrandId);
  for (const b of brands) {
    if (b.parentBrandId && ids.has(b.parentBrandId)) ids.add(b.id);
  }
  return [...ids].sort();
}
