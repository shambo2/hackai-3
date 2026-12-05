// matchEvidence input for a check (Block 3 "what the AI did"): the evidence records of the
// check's routed insiders, across ALL brands, so the model has to tell the target brand and
// its agency apart from unrelated work. Deterministic (seed ids and text, fixed order), so
// `npm run llm:warm` can pre-compute the exact same cache key.
//
// No `server-only` guard: warm-cli (tsx, outside Next) can import it.
import type { Db } from "@/lib/db/open";
import type { EvidenceRow } from "@/lib/db/types";
import type { EvidenceCandidate } from "@/lib/llm/schemas";

export const MATCH_CANDIDATES_MAX = 12;

const KIND: Record<EvidenceRow["type"], EvidenceCandidate["kind"]> = {
  email: "email_domain",
  invoice: "invoice_payer",
  post: "post",
  answer: "answer",
};

/** Candidates for these insiders (creator ids), strongest evidence first, capped. */
export function buildMatchCandidates(db: Db, insiderIds: readonly string[]): EvidenceCandidate[] {
  if (insiderIds.length === 0) return [];
  const rows = db
    .prepare(
      `SELECT * FROM evidence WHERE creator_id IN (${insiderIds.map(() => "?").join(",")})
       ORDER BY weight DESC, last_at DESC, id`,
    )
    .all(...insiderIds) as EvidenceRow[];
  return rows.slice(0, MATCH_CANDIDATES_MAX).map((e) => ({ id: e.id, kind: KIND[e.type], text: e.detail.slice(0, 500) }));
}

/** Remove private specifics (amounts, emails, payment terms, day counts) from text shown before an insider answers. */
export function scrubPrivate(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "a contact")
    .replace(/\$\s?\d[\d,]*(\.\d+)?k?/gi, "an amount")
    .replace(/\bnet[-\s]?\d+\b/gi, "payment terms")
    .replace(/\b\d+\s*(days?|d)\b/gi, "some days")
    .replace(/\s{2,}/g, " ")
    .trim();
}
