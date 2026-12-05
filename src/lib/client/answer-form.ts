/** Build the insider's AnswerRequest from the tapped options. Pure; unit-tested. */
import { ANSWER_AGAIN_VALUES, ANSWER_FIELD_KEYS, type AnswerAgain, type AnswerRequest } from "@/lib/api/contracts";
import type { Question } from "@/lib/llm/schemas";

export type Picks = Partial<Record<Question["field"], string>>;

export type BuildResult = { ok: true; body: AnswerRequest } | { ok: false; missing: "again" };

const isAgain = (v: string | undefined): v is AnswerAgain => !!v && (ANSWER_AGAIN_VALUES as readonly string[]).includes(v);

/** Only `again` is required. Option labels are sent verbatim; the note is trimmed and dropped when empty. */
export function buildAnswer(questions: readonly Question[], picks: Picks, note: string): BuildResult {
  const again = picks.again;
  if (!isAgain(again)) return { ok: false, missing: "again" };
  const body: AnswerRequest = { again };
  for (const q of questions) {
    if (q.field === "again") continue;
    const v = picks[q.field]?.trim();
    if (!v) continue;
    const key = ANSWER_FIELD_KEYS[q.field] as Exclude<keyof AnswerRequest, "again" | "note">;
    body[key] = v;
  }
  const n = note.trim();
  if (n) body.note = n;
  return { ok: true, body };
}
