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
import { demoCheckManagerOffer, demoDraftManagerIntro, demoDraftReferralIntro, demoSynthesizeManagerBrief } from "./demo-managers";
import { runStructured, type CallSpec } from "./engine";
import { attachMatchingAnswers } from "./cite-support";
import {
  checkManagerOfferPrompt,
  checkOfferPrompt,
  designQuestionsPrompt,
  draftManagerIntroPrompt,
  draftReferralIntroPrompt,
  draftIntroPrompt,
  matchEvidencePrompt,
  parseTargetPrompt,
  synthesizeBriefPrompt,
  synthesizeManagerBriefPrompt,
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
  isManagerAnswer,
  ReferralIntroInputSchema,
  ReferralIntroRequestSchema,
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
  type ReferralIntro,
  type ReferralIntroInput,
  type ReferralIntroRequest,
  type Target,
  type TargetKind,
} from "./schemas";
import { LlmError } from "./errors";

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

// ---------------------------------------------------------------- managers feature specs
// Own call names and prompt versions, so no manager input can ever share a cache key with a
// brand input, and the brand specs above stay byte-identical (src/lib/llm/brand-keys.test.ts).

export const synthesizeManagerBriefSpec: CallSpec<SynthesizeBriefInput, BriefOutput> = {
  name: "synthesizeManagerBrief",
  tier: "quality",
  prompt: synthesizeManagerBriefPrompt,
  inputSchema: SynthesizeBriefInputSchema,
  outputSchema: BriefOutputSchema,
  demo: demoSynthesizeManagerBrief,
  names: { addressed: (input) => input.context?.mutualName },
};

export const checkManagerOfferSpec: CallSpec<CheckOfferInput, CheckOfferOutput> = {
  name: "checkManagerOffer",
  tier: "quality",
  prompt: checkManagerOfferPrompt,
  inputSchema: CheckOfferInputSchema,
  outputSchema: CheckOfferOutputSchema,
  // The board shows claims in quote marks: each must be the offer's own words (@5).
  validate: (out, input) => {
    const offer = quoteNorm(input.offerText);
    const bad = out.claims.filter((c) => !offer.includes(quoteNorm(c.claim))).map((c) => `"${c.claim.slice(0, 60)}"`);
    return bad.length ? `claim(s) not copied word for word from the offer: ${bad.slice(0, 4).join(", ")}; copy the offer's exact words` : null;
  },
  demo: demoCheckManagerOffer,
  names: {},
};

/** Lowercase, straight quotes, single spaces, no trailing punctuation: for "is this a quote?". */
function quoteNorm(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s,;:.!?]+$/, "");
}

export const draftReferralIntroSpec: CallSpec<ReferralIntroInput, Intro> = {
  name: "draftReferralIntro",
  tier: "quality",
  prompt: draftReferralIntroPrompt,
  inputSchema: ReferralIntroInputSchema,
  outputSchema: IntroSchema,
  validate: (out, input) => {
    const problems: string[] = [];
    const words = wordCount(out.body);
    if (words >= INTRO_MAX_WORDS) problems.push(`body has ${words} words; it must be under ${INTRO_MAX_WORDS}`);
    if (!mentionsName(out.body, input.mutual.name)) problems.push("body must name the mutual");
    if (!mentionsName(out.body, input.client.name)) problems.push("body must name the client");
    if (!mentionsName(out.body, input.manager.name)) problems.push("body must name the manager");
    return problems.length ? problems.join("; ") : null;
  },
  demo: demoDraftReferralIntro,
  names: { addressed: (input) => input.mutual.name },
};

/** The /f note on a manager check's route: pass a question to the manager's client (names only). */
export const draftManagerIntroSpec: CallSpec<ReferralIntroInput, Intro> = {
  name: "draftManagerIntro",
  tier: "quality",
  prompt: draftManagerIntroPrompt,
  inputSchema: ReferralIntroInputSchema,
  outputSchema: IntroSchema,
  validate: (out, input) => {
    const problems: string[] = [];
    const words = wordCount(out.body);
    if (words >= INTRO_MAX_WORDS) problems.push(`body has ${words} words; it must be under ${INTRO_MAX_WORDS}`);
    if (!mentionsName(out.body, input.mutual.name)) problems.push("body must name the mutual");
    if (!mentionsName(out.body, input.client.name)) problems.push("body must name the client");
    if (!mentionsName(out.body, input.manager.name)) problems.push("body must name the manager");
    return problems.length ? problems.join("; ") : null;
  },
  demo: demoDraftManagerIntro,
  names: { addressed: (input) => input.mutual.name },
};

export const MANAGER_CALL_SPECS = {
  synthesizeManagerBrief: synthesizeManagerBriefSpec,
  checkManagerOffer: checkManagerOfferSpec,
  draftReferralIntro: draftReferralIntroSpec,
  draftManagerIntro: draftManagerIntroSpec,
} as const;

/** Manager target? Explicit kind wins; otherwise any answer carrying a manager field. Brand
 *  inputs never carry those fields, so brand calls always take the brand path. */
function isManagerTarget(answers: readonly AnswerForLlm[], kind: TargetKind | null | undefined): boolean {
  if (kind) return kind === "manager";
  return answers.some(isManagerAnswer);
}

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
  const spec = isManagerTarget(answers, context?.targetKind) ? synthesizeManagerBriefSpec : synthesizeBriefSpec;
  const out = await runStructured(spec, { answers, evidence, context });
  return attachMatchingAnswers(out.items, answers, context?.liveAnswerIds);
}

/** 4m. Manager brief: commission to expect, contract length and exit terms, contact, red flags
 *  (upfront fee, long exclusive, cut of self-found deals), would clients sign again. Cited (F9). */
export async function synthesizeManagerBrief(
  answers: AnswerForLlm[],
  evidence: EvidenceForLlm[],
  context?: BriefContext,
): Promise<BriefItem[]> {
  const out = await runStructured(synthesizeManagerBriefSpec, { answers, evidence, context });
  return attachMatchingAnswers(out.items, answers, context?.liveAnswerIds);
}

/** 5. Split a pasted offer into claims and check each against answers + public facts (F12, F15). */
export async function checkOffer(
  offerText: string,
  answers: AnswerForLlm[],
  publicFacts: PublicFact[],
  opts: { targetKind?: TargetKind | null } = {},
): Promise<OfferClaim[]> {
  const spec = isManagerTarget(answers, opts.targetKind) ? checkManagerOfferSpec : checkOfferSpec;
  const out = await runStructured(spec, { offerText, answers, publicFacts });
  return out.claims;
}

/** 5m. Check a talent manager's pitch or contract offer (upfront fee, long exclusive, cut of
 *  self-found deals, promises) against clients' answers and public facts. */
export async function checkManagerOffer(
  offerText: string,
  answers: AnswerForLlm[],
  publicFacts: PublicFact[],
): Promise<OfferClaim[]> {
  const out = await runStructured(checkManagerOfferSpec, { offerText, answers, publicFacts });
  return out.claims;
}

/** 6. Short forward request through the mutual (names the mutual, under 90 words). */
export async function draftIntro(requester: Person, mutual: Person, insider: Person, goal: string): Promise<Intro> {
  return runStructured(draftIntroSpec, { requester, mutual, insider, goal });
}

/**
 * 6m. Managers phase 2: "Could you introduce me to your manager?" written to the mutual,
 * naming the happy client and the manager. Only the names are hashed and sent to the model;
 * `citations` (the client's answer ids behind "happy client", ReferralPath.answerIds) are
 * validated and returned unchanged so the page can show the source (F9).
 */
export async function draftReferralIntro(request: ReferralIntroRequest): Promise<ReferralIntro> {
  const req = ReferralIntroRequestSchema.safeParse(request);
  if (!req.success) {
    throw new LlmError("invalid_input", `draftReferralIntro: invalid input\n${req.error.issues.map((i) => `- ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n")}`, {
      call: "draftReferralIntro",
    });
  }
  const { requesterName, mutualName, clientName, managerName, citations } = req.data;
  const out = await runStructured(draftReferralIntroSpec, {
    requester: { name: requesterName },
    mutual: { name: mutualName },
    client: { name: clientName },
    manager: { name: managerName },
  });
  return { ...out, citations: [...new Set(citations ?? [])] };
}

/**
 * 6m'. The /f note on a manager check's route: "Hi Tamsin, could you pass this to Jules? I'm
 * deciding whether to sign with <manager> and would like to hear how it went for Jules."
 * Brand routes keep draftIntro (its prompt and keys are unchanged).
 */
export async function draftManagerIntro(input: ReferralIntroInput): Promise<Intro> {
  return runStructured(draftManagerIntroSpec, input);
}

export const LLM_CALL_SPECS = {
  parseTarget: parseTargetSpec,
  designQuestions: designQuestionsSpec,
  matchEvidence: matchEvidenceSpec,
  synthesizeBrief: synthesizeBriefSpec,
  checkOffer: checkOfferSpec,
  draftIntro: draftIntroSpec,
} as const;
