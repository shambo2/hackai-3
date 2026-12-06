// matchEvidence input for a check (Block 3 "what the AI did"): the evidence records of the
// check's routed insiders, across ALL brands, so the model has to tell the target brand and
// its agency apart from unrelated work. Deterministic (seed ids and text, fixed order), so
// `npm run llm:warm` can pre-compute the exact same cache key.
//
// No `server-only` guard: warm-cli (tsx, outside Next) can import it.
import type { Db } from "@/lib/db/open";
import type { EvidenceRow } from "@/lib/db/types";
import type { BrandRef, EvidenceMatch, EvidenceCandidate } from "@/lib/llm/schemas";

export const MATCH_CANDIDATES_MAX = 12;

const KIND: Record<EvidenceRow["type"], EvidenceCandidate["kind"]> = {
  email: "email_domain",
  invoice: "invoice_payer",
  post: "post",
  answer: "answer",
  contract: "other",
};

/** Candidates for these insiders (creator ids), strongest evidence first, capped. */
export function buildMatchCandidates(db: Db, insiderIds: readonly string[]): EvidenceCandidate[] {
  if (insiderIds.length === 0) return [];
  const rows = db
    .prepare(
      `SELECT * FROM evidence WHERE creator_id IN (${insiderIds.map(() => "?").join(",")}) AND source <> 'gmail'
       ORDER BY weight DESC, last_at DESC, id`,
    )
    .all(...insiderIds) as EvidenceRow[];
  return rows.slice(0, MATCH_CANDIDATES_MAX).map((e) => ({ id: e.id, kind: KIND[e.type], text: e.detail.slice(0, 500) }));
}

/**
 * The reason shown on the projector for one match. Never the model's free text: matches are
 * shown before any insider answers, and a model reason can quote a contact, a rate or terms
 * (security gate, Block 3). Built only from the validated `relation` enum and the brand
 * names we already show. Fixed sentences, like demo-fixtures/matchEvidence.json.
 */
export function matchReason(relation: EvidenceMatch["relation"], ref: BrandRef): string | null {
  const agency = ref.kind === "agency" ? ref.name : ref.related?.find((r) => r.kind === "agency")?.name;
  const brand = ref.kind === "agency" ? (ref.related?.find((r) => r.kind === "brand")?.name ?? ref.name) : ref.name;
  let text: string | null = null;
  if (relation === "brand") text = `Refers to ${brand} by name or domain.`;
  else if (relation === "agency") text = agency ? `Refers to ${agency}, the agency that runs ${brand}'s creator deals.` : `Refers to an agency working for ${brand}.`;
  return text === null ? null : scrubPrivate(text);
}

/**
 * Second layer only (matchReason never shows model text): remove private specifics
 * (amounts, contacts, payment terms, durations) from text shown before an insider answers.
 */
export function scrubPrivate(text: string): string {
  return text
    .replace(/[\w.+-]+@([\w-]+(\.[\w-]+)+)/g, "a contact at $1")
    .replace(/@[\w.-]+/g, "a handle")
    .replace(/\$\s?\d[\d,.]*\s*k?/gi, "an amount")
    .replace(/\b(usd|cad|eur|gbp)\s?\d[\d,.]*\s*k?\b/gi, "an amount")
    .replace(/\b\d[\d,.]*\s*(k|usd|cad|dollars?|bucks)\b/gi, "an amount")
    .replace(/\bnet[-\s]?\d+\b/gi, "payment terms")
    .replace(/\b\d+[-\s]?days?\b/gi, "some time")
    .replace(/\b\d+\s*d\b/gi, "some time")
    .replace(/\b(\d+|a few|several|few|many|two|three|four|five|six)?\s*(weeks?|months?)\b/gi, "some time")
    .replace(/\b(after|took|with)\s+\d+\s+\w+/gi, "$1 a while")
    .replace(/\s{2,}/g, " ")
    .trim();
}
