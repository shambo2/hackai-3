// Text length caps for user-supplied fields, derived from the LLM input schemas
// (src/lib/llm/schemas.ts, client-safe) so the DB layer and the LLM layer cannot drift.
// Writes reject over-cap input with FieldTooLongError (the API's 4xx path); the LLM
// input builders also clip with clipText as defence in depth.
import type { z } from "zod";
import {
  AnswerForLlmSchema,
  BriefContextSchema,
  CheckOfferInputSchema,
  EvidenceForLlmSchema,
  PersonSchema,
} from "@/lib/llm/schemas";

/** Read `.maxLength` from a (possibly optional/nullable/union) zod string schema. */
function maxLengthOf(schema: z.ZodType): number {
  let s: unknown = schema;
  for (let i = 0; i < 10; i++) {
    const node = s as { maxLength?: number | null; unwrap?: () => unknown; options?: unknown[] };
    if (typeof node.maxLength === "number") return node.maxLength;
    if (typeof node.unwrap === "function") s = node.unwrap();
    else if (Array.isArray(node.options)) s = node.options[0];
    else break;
  }
  throw new Error("field-caps: schema has no string maxLength");
}

const A = AnswerForLlmSchema.shape;

export const FIELD_CAPS = {
  rateRange: maxLengthOf(A.rateRange),
  daysToPayLabel: maxLengthOf(A.daysToPay),
  contact: maxLengthOf(A.contact),
  redFlags: maxLengthOf(A.redFlags),
  note: maxLengthOf(A.note),
  /** Creator display names (insiderName, mutualName, Person.name, creatorName). */
  personName: Math.min(maxLengthOf(A.insiderName), maxLengthOf(PersonSchema.shape.name), maxLengthOf(BriefContextSchema.shape.mutualName)),
  brandName: Math.min(maxLengthOf(A.dealtWith), maxLengthOf(BriefContextSchema.shape.brand), maxLengthOf(EvidenceForLlmSchema.shape.brandName)),
  goal: maxLengthOf(BriefContextSchema.shape.goal),
  offerText: maxLengthOf(CheckOfferInputSchema.shape.offerText),
  evidenceDetail: maxLengthOf(EvidenceForLlmSchema.shape.detail),
  niche: maxLengthOf(PersonSchema.shape.niche),
  // Managers feature (migration 7): the manager answer fields of AnswerForLlmSchema.
  commissionRange: maxLengthOf(A.commissionRange),
  contractLength: maxLengthOf(A.contractLength),
  exitTerms: maxLengthOf(A.exitTerms),
  dealsCameIn: maxLengthOf(A.dealsCameIn),
} as const;

export type CappedField = keyof typeof FIELD_CAPS;

export class FieldTooLongError extends Error {
  readonly code = "field_too_long" as const;
  readonly field: string;
  readonly max: number;
  readonly length: number;
  constructor(field: string, max: number, length: number) {
    super(`${field} is too long (${length} > ${max} characters)`);
    this.name = "FieldTooLongError";
    this.field = field;
    this.max = max;
    this.length = length;
  }
}

export function isFieldTooLongError(err: unknown): err is FieldTooLongError {
  return err instanceof FieldTooLongError;
}

/** Throws FieldTooLongError when the trimmed value exceeds the cap. Null/undefined pass. */
export function assertMaxLength(field: CappedField, value: string | null | undefined): void {
  if (value == null) return;
  const len = value.trim().length;
  if (len > FIELD_CAPS[field]) throw new FieldTooLongError(field, FIELD_CAPS[field], len);
}

/** Trim and clip to `max` characters; null for null/undefined. */
export function clipText(value: string | null | undefined, max: number): string | null {
  if (value == null) return null;
  const t = value.trim();
  return t.length > max ? t.slice(0, max).trimEnd() : t;
}
