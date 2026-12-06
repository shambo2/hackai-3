/**
 * The 6 structured LLM calls. Every call: zod-validated input and output,
 * cached by input hash, served from fixtures in DEMO_MODE.
 * Errors are LlmError with a `code` (see errors.ts).
 */
import { z } from "zod";
import {
  demoCheckOffer,
  demoDesignQuestions,
  demoDraftIntro,
  demoMatchEvidence,
  demoParseTarget,
  demoSynthesizeBrief,
} from "./demo";
import { runStructured, type CallSpec } from "./engine";
import { attachMatchingAnswers } from "./cite-support";
import {
  checkOfferPrompt,
  designQuestionsPrompt,
  draftIntroPrompt,
  matchEvidencePrompt,
  parseTargetPrompt,
  synthesizeBriefPrompt,
} from "./prompts";
import {
  AGAIN_OPTIONS,
  BrandRefSchema,
  BriefOutputSchema,
  CheckOfferInputSchema,
  CheckOfferOutputSchema,
  DraftIntroInputSchema,
  EvidenceCandidateSchema,
  INTRO_MAX_WORDS,
  IntroSchema,
  MatchEvidenceOutputSchema,
  ParseTargetInputSchema,
  QuestionsOutputSchema,
  SynthesizeBriefInputSchema,
  TargetSchema,
  wordCount,
  type AnswerForLlm,
  type BrandRef,
  type BriefContext,
  type BriefItem,
  type BriefOutput,
  type CheckOfferInput,
  type CheckOfferOutput,
  type DraftIntroInput,
  type EvidenceCandidate,
  type EvidenceForLlm,
  type EvidenceMatch,
  type Intro,
  type MatchEvidenceOutput,
  type OfferClaim,
  type ParseTargetInput,
  type Person,
  type PublicFact,
  type Question,
  type QuestionsOutput,
  type SynthesizeBriefInput,
  type Target,
} from "./schemas";

// ---------------------------------------------------------------- specs

export const parseTargetSpec: CallSpec<ParseTargetInput, Target> = {
  name: "parseTarget",
  tier: "fast",
  prompt: parseTargetPrompt,
  inputSchema: ParseTargetInputSchema,
  outputSchema: TargetSchema,
  demo: demoParseTarget,
};

const DesignQuestionsInputSchema = z.object({ brand: BrandRefSchema, goal: z.string().trim().min(1).max(300) });
type DesignQuestionsInput = z.infer<typeof DesignQuestionsInputSchema>;

export const designQuestionsSpec: CallSpec<DesignQuestionsInput, QuestionsOutput> = {
  name: "designQuestions",
  tier: "fast",
  prompt: designQuestionsPrompt,
  inputSchema: DesignQuestionsInputSchema,
  outputSchema: QuestionsOutputSchema,
  demo: demoDesignQuestions,
};

const MatchEvidenceInputSchema = z.object({
  brand: BrandRefSchema,
  candidates: z.array(EvidenceCandidateSchema).max(200),
});
type MatchEvidenceInput = z.infer<typeof MatchEvidenceInputSchema>;

export const matchEvidenceSpec: CallSpec<MatchEvidenceInput, MatchEvidenceOutput> = {
  name: "matchEvidence",
  tier: "fast",
  prompt: matchEvidencePrompt,
  inputSchema: MatchEvidenceInputSchema,
  outputSchema: MatchEvidenceOutputSchema,
  validate: (out, input) => {
    const known = new Set(input.candidates.map((c) => c.id));
    const unknown = out.matches.filter((m) => !known.has(m.candidateId)).map((m) => m.candidateId);
    return unknown.length ? `unknown candidateId(s): ${unknown.slice(0, 5).join(", ")}; use only the given ids` : null;
  },
  demo: demoMatchEvidence,
};

export const synthesizeBriefSpec: CallSpec<SynthesizeBriefInput, BriefOutput> = {
  name: "synthesizeBrief",
  tier: "quality",
  prompt: synthesizeBriefPrompt,
  inputSchema: SynthesizeBriefInputSchema,
  outputSchema: BriefOutputSchema,
  demo: demoSynthesizeBrief,
  // A bare first name in a brief line most likely means the mutual.
  names: { addressed: (input) => input.context?.mutualName },
};

export const checkOfferSpec: CallSpec<CheckOfferInput, CheckOfferOutput> = {
  name: "checkOffer",
  tier: "quality",
  prompt: checkOfferPrompt,
  inputSchema: CheckOfferInputSchema,
  outputSchema: CheckOfferOutputSchema,
  demo: demoCheckOffer,
  names: {},
};

function mentionsName(text: string, name: string): boolean {
  const first = name.trim().split(/\s+/)[0]?.toLowerCase();
  return Boolean(first) && text.toLowerCase().includes(first as string);
}

export const draftIntroSpec: CallSpec<DraftIntroInput, Intro> = {
  name: "draftIntro",
  tier: "quality",
  prompt: draftIntroPrompt,
  inputSchema: DraftIntroInputSchema,
  outputSchema: IntroSchema,
  validate: (out, input) => {
    const problems: string[] = [];
    const words = wordCount(out.body);
    if (words >= INTRO_MAX_WORDS) problems.push(`body has ${words} words; it must be under ${INTRO_MAX_WORDS}`);
    if (!mentionsName(out.body, input.mutual.name)) problems.push("body must name the mutual");
    return problems.length ? problems.join("; ") : null;
  },
  demo: demoDraftIntro,
  // The note is written to the mutual: "Hi Judge," is the mutual's first name.
  names: { addressed: (input) => input.mutual.name },
};

// ---------------------------------------------------------------- calls

/** 1. Normalize what the creator typed into {brand, domain, kind, category, goal}. */
export async function parseTarget(input: ParseTargetInput | string): Promise<Target> {
  const normalized = typeof input === "string" ? { target: input } : input;
  return runStructured(parseTargetSpec, normalized);
}

/** 2. 4-5 one-tap insider questions (rate, days to pay, contact, again, red flags). */
export async function designQuestions(brand: BrandRef | string, goal: string): Promise<Question[]> {
  const ref = typeof brand === "string" ? { name: brand } : brand;
  const out = await runStructured(designQuestionsSpec, { brand: ref, goal });
  // `again` options map 1:1 to answers.again; normalize whatever the model wrote.
  return out.questions.map((q) => (q.field === "again" ? { ...q, options: [...AGAIN_OPTIONS] } : q));
}

/** 3. Which candidates (email domains, payers, posts, answers) refer to the brand or its agency.
 *  Returns one entry per input candidate, in input order (missing ones = no match). */
export async function matchEvidence(brand: BrandRef | string, candidates: EvidenceCandidate[]): Promise<EvidenceMatch[]> {
  if (candidates.length === 0) return [];
  const ref = typeof brand === "string" ? { name: brand } : brand;
  const out = await runStructured(matchEvidenceSpec, { brand: ref, candidates });
  const byId = new Map(out.matches.map((m) => [m.candidateId, m]));
  return candidates.map(
    (c) => byId.get(c.id) ?? { candidateId: c.id, matches: false, relation: "none", reason: "Not assessed." },
  );
}

/** 4. Cited brief items. Every item has >= 1 citation id (schema-enforced).
 *  Callers must still run the deterministic grounding check from src/lib/graph (F9). */
export async function synthesizeBrief(
  answers: AnswerForLlm[],
  evidence: EvidenceForLlm[],
  context?: BriefContext,
): Promise<BriefItem[]> {
  const out = await runStructured(synthesizeBriefSpec, { answers, evidence, context });
  return attachMatchingAnswers(out.items, answers, context?.liveAnswerIds);
}

/** 5. Split a pasted offer into claims and check each against answers + public facts (F12, F15). */
export async function checkOffer(
  offerText: string,
  answers: AnswerForLlm[],
  publicFacts: PublicFact[],
): Promise<OfferClaim[]> {
  const out = await runStructured(checkOfferSpec, { offerText, answers, publicFacts });
  return out.claims;
}

/** 6. Short forward request through the mutual (names the mutual, under 90 words). */
export async function draftIntro(requester: Person, mutual: Person, insider: Person, goal: string): Promise<Intro> {
  return runStructured(draftIntroSpec, { requester, mutual, insider, goal });
}

export const LLM_CALL_SPECS = {
  parseTarget: parseTargetSpec,
  designQuestions: designQuestionsSpec,
  matchEvidence: matchEvidenceSpec,
  synthesizeBrief: synthesizeBriefSpec,
  checkOffer: checkOfferSpec,
  draftIntro: draftIntroSpec,
} as const;
