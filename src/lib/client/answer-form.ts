/** Build the insider's AnswerRequest from the tapped options. Pure; unit-tested. */
import { ANSWER_AGAIN_VALUES, ANSWER_FIELD_KEYS, REQUIRED_ANSWER_FIELDS, type AnswerAgain, type AnswerRequest } from "@/lib/api/contracts";
import type { Question } from "@/lib/llm/schemas";

export type Picks = Partial<Record<Question["field"], string>>;

export type BuildResult = { ok: true; body: AnswerRequest } | { ok: false; missing: Question["field"] };

/** Fields shown up front on /a: only the required tap (rate), so Send sits above the fold at 375x812. The rest, contact first, fold under "Add details". */
export const UPFRONT_FIELDS: readonly Question["field"][] = [...REQUIRED_ANSWER_FIELDS];

export const isRequiredField = (f: Question["field"]) => (REQUIRED_ANSWER_FIELDS as readonly string[]).includes(f);

const isAgain = (v: string | undefined): v is AnswerAgain => !!v && (ANSWER_AGAIN_VALUES as readonly string[]).includes(v);

/**
 * Only the rate is required (when the page asks it). Option labels are sent verbatim; an
 * unknown `again` value is dropped; the note is trimmed and dropped when empty.
 */
export function buildAnswer(questions: readonly Question[], picks: Picks, note: string): BuildResult {
  for (const q of questions) {
    if (isRequiredField(q.field) && !picks[q.field]?.trim()) return { ok: false, missing: q.field };
  }
  const body: Partial<AnswerRequest> = {};
  for (const q of questions) {
    const v = picks[q.field]?.trim();
    if (!v) continue;
    if (q.field === "again") {
      if (isAgain(v)) body.again = v;
      continue;
    }
    const key = ANSWER_FIELD_KEYS[q.field] as Exclude<keyof AnswerRequest, "again" | "note">;
    body[key] = v;
  }
  const n = note.trim();
  if (n) body.note = n;
  return { ok: true, body: body as AnswerRequest };
}
