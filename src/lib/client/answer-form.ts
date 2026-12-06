/** Build the insider's AnswerRequest from the tapped options. Pure; unit-tested. */
import {
  ANSWER_AGAIN_VALUES,
  ANSWER_FIELD_KEYS,
  REQUIRED_ANSWER_FIELDS,
  REQUIRED_ANSWER_FIELDS_BY_KIND,
  type AnswerAgain,
  type AnswerRequest,
} from "@/lib/api/contracts";
import type { Question } from "@/lib/llm/schemas";

export type Picks = Partial<Record<Question["field"], string>>;

export type BuildResult = { ok: true; body: AnswerRequest } | { ok: false; missing: Question["field"] };

/** Fields shown up front on a brand /a page: only the required tap (rate), so Send sits above the fold at 375x812. The rest, contact first, fold under "Add details". */
export const UPFRONT_FIELDS: readonly Question["field"][] = [...REQUIRED_ANSWER_FIELDS];

/** Every field that is the one required tap for some check kind (rate for brands, commission for managers). */
const ANY_REQUIRED: readonly Question["field"][] = Object.values(REQUIRED_ANSWER_FIELDS_BY_KIND).flat();

/**
 * The required tap(s) for this page, read from its questions: a manager page asks commission, a
 * brand page asks the rate. Pages never carry both. Falls back to the brand rule.
 */
export function requiredFieldsFor(questions: readonly Pick<Question, "field">[]): Question["field"][] {
  const asked = ANY_REQUIRED.filter((f) => questions.some((q) => q.field === f));
  return asked.length ? asked : [...REQUIRED_ANSWER_FIELDS];
}

/** Kept for brand callers: true for the rate. Prefer requiredFieldsFor(questions). */
export const isRequiredField = (f: Question["field"]) => (REQUIRED_ANSWER_FIELDS as readonly string[]).includes(f);

const isAgain = (v: string | undefined): v is AnswerAgain => !!v && (ANSWER_AGAIN_VALUES as readonly string[]).includes(v);

/**
 * Only the page's one required tap is required (rate on a brand page, commission on a manager
 * page). Option labels are sent verbatim; an unknown `again` value is dropped; the note is
 * trimmed and dropped when empty.
 */
export function buildAnswer(questions: readonly Question[], picks: Picks, note: string): BuildResult {
  const required = requiredFieldsFor(questions);
  for (const q of questions) {
    if (required.includes(q.field) && !picks[q.field]?.trim()) return { ok: false, missing: q.field };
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
