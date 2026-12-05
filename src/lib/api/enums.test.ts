// Every copy of the shared enums must equal the single source in ./enums.
// Type-level checks fail `npm run typecheck`; the runtime checks fail `npm test`.
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import type * as Db from "@/lib/db/types";
import { AGAIN_VALUES, BRIEF_KINDS, EVIDENCE_TYPES as DB_EVIDENCE, ROUTE_STATUSES as DB_ROUTES, TIE_TYPES as DB_TIES } from "@/lib/db/types";
import type * as Graph from "@/lib/graph/types";
import type * as Llm from "@/lib/llm/schemas";
import { AgainSchema, BriefItemKindSchema, ClaimStatusSchema, EvidenceTypeSchema, QuestionFieldSchema } from "@/lib/llm/schemas";
import type * as Tokens from "@/components/ui/tokens";
import type { AnswerAgain as FeedAgain } from "@/components/ui/Feed";
import * as E from "./enums";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
function assertType<T extends true>(): T | void {}

// RouteStatus
assertType<Equal<E.RouteStatus, Db.RouteStatus>>();
assertType<Equal<E.RouteStatus, Graph.RouteStatus>>();
assertType<Equal<E.RouteStatus, Tokens.RouteStatus>>();
// AnswerAgain
assertType<Equal<E.AnswerAgain, Db.AgainValue>>();
assertType<Equal<E.AnswerAgain, Graph.AnswerAgain>>();
assertType<Equal<E.AnswerAgain, Llm.Again>>();
assertType<Equal<E.AnswerAgain, FeedAgain>>();
// BriefItemKind
assertType<Equal<E.BriefItemKind, Db.BriefKind>>();
assertType<Equal<E.BriefItemKind, Graph.BriefItemKind>>();
assertType<Equal<E.BriefItemKind, Llm.BriefItemKind>>();
assertType<Equal<E.BriefItemKind, Tokens.BriefKind>>();
// EvidenceType, TieType, ClaimStatus
assertType<Equal<E.EvidenceType, Graph.EvidenceType>>();
assertType<Equal<E.EvidenceType, Tokens.EvidenceType>>();
assertType<Equal<E.EvidenceType, z.infer<typeof EvidenceTypeSchema>>>();
assertType<Equal<E.TieType, Graph.TieType>>();
assertType<Equal<E.TieType, Tokens.TieType>>();
assertType<Equal<E.ClaimStatus, Llm.ClaimStatus>>();
assertType<Equal<E.ClaimStatus, Tokens.ClaimStatus>>();

describe("shared enums: one source", () => {
  it("runtime lists match the copies", () => {
    expect(DB_ROUTES).toBe(E.ROUTE_STATUSES);
    expect(AGAIN_VALUES).toBe(E.ANSWER_AGAIN_VALUES);
    expect(BRIEF_KINDS).toBe(E.BRIEF_ITEM_KINDS);
    expect(DB_EVIDENCE).toBe(E.EVIDENCE_TYPES);
    expect(DB_TIES).toBe(E.TIE_TYPES);
    expect(AgainSchema.options).toEqual([...E.ANSWER_AGAIN_VALUES]);
    expect(BriefItemKindSchema.options).toEqual([...E.BRIEF_ITEM_KINDS]);
    expect(ClaimStatusSchema.options).toEqual([...E.CLAIM_STATUSES]);
    expect(EvidenceTypeSchema.options).toEqual([...E.EVIDENCE_TYPES]);
    expect(QuestionFieldSchema.options).toContain("again");
  });
});
