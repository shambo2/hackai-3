/**
 * Rehearsed demo inputs + cache warmer. `warmDemoCache` runs every rehearsed
 * input through the real calls (DEMO_MODE must be off and a key set), so the
 * cache holds real model output; later, in DEMO_MODE, identical inputs are
 * served from the cache and anything else falls back to the fixtures.
 *
 * The inputs are not hand-written: they are built from a freshly seeded in-memory
 * DB by the same builders the API routes use (src/lib/server/synthesis-input.ts),
 * after replaying the rehearsed demo: requester creates a Lumen check, Judge B
 * answers through Judge A with the rehearsed one-tap options. A warmed entry is hit
 * live only when the live inputs match exactly, i.e. same judge display names, same
 * one-tap taps, no free-text note (see REHEARSED_JUDGE_B_ANSWER).
 */
import { openDb } from "@/lib/db/open";
import { insertAnswer, renameCreator, updateRouteStatus, type NewAnswer } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { createCheckWithRoutes } from "@/lib/server/checks";
import {
  answerIdForInsider,
  buildBrandRef,
  buildCheckOfferInput,
  buildDraftIntroInput,
  buildSynthesisInput,
} from "@/lib/server/synthesis-input";
import { checkOffer, designQuestions, draftIntro, matchEvidence, parseTarget, synthesizeBrief } from "./calls";
import { DEMO_ENTITIES, DEMO_OFFER_TEXT } from "./demo-ids";
import { isLlmError } from "./errors";
import type {
  AnswerForLlm,
  BrandRef,
  BriefContext,
  CheckOfferInput,
  DraftIntroInput,
  EvidenceCandidate,
  EvidenceForLlm,
  Person,
  PublicFact,
} from "./schemas";

/** Judge B's rehearsed one-tap answer (option labels from demo-fixtures/designQuestions.json). */
export const REHEARSED_JUDGE_B_ANSWER: Omit<NewAnswer, "routeId" | "id" | "createdAt"> = {
  rateRange: "$1,500-$2,000",
  daysToPayLabel: "46-75 days (net-60)",
  contact: "Dana, brand partnerships",
  again: "yes",
  redFlags: "None",
  note: null,
};

export interface RehearsalOptions {
  /** Display names the judges will join with (POST /api/join renames the slot). */
  judgeAName?: string;
  judgeBName?: string;
}

export interface RehearsedInputs {
  parseTarget: { target: string; goal: string };
  brand: BrandRef;
  goal: string;
  synthesis: { answers: AnswerForLlm[]; evidence: EvidenceForLlm[]; context: BriefContext };
  offer: CheckOfferInput;
  intro: DraftIntroInput;
}

/** Replay the rehearsed demo on a fresh seeded in-memory DB and build every call input. */
export function buildRehearsedInputs(opts: RehearsalOptions = {}): RehearsedInputs {
  const db = openDb(":memory:");
  try {
    resetAndSeed(db);
    if (opts.judgeAName?.trim()) renameCreator(db, SEED_IDS.judgeA, opts.judgeAName.trim());
    if (opts.judgeBName?.trim()) renameCreator(db, SEED_IDS.judgeB, opts.judgeBName.trim());

    const { check, routes } = createCheckWithRoutes(db, {
      requesterId: SEED_IDS.requester,
      brandId: SEED_IDS.lumen,
      goal: DEMO_ENTITIES.goal,
      now: new Date(DEMO_NOW),
    });
    const judgeRoute = routes.find((r) => r.insider_id === SEED_IDS.judgeB);
    if (!judgeRoute) throw new Error("rehearsal: seed no longer ranks Judge B");
    updateRouteStatus(db, judgeRoute.id, "forwarded", ["pending"]);
    updateRouteStatus(db, judgeRoute.id, "answered", ["forwarded"]);
    insertAnswer(db, {
      ...REHEARSED_JUDGE_B_ANSWER,
      id: answerIdForInsider(db, SEED_IDS.judgeB),
      routeId: judgeRoute.id,
    });

    const synthesis = buildSynthesisInput(db, check.id);
    const offer = buildCheckOfferInput(db, check.id, { offerText: DEMO_OFFER_TEXT });
    const intro = buildDraftIntroInput(db, judgeRoute.id);
    const brand = buildBrandRef(db, SEED_IDS.lumen);
    if (!synthesis || !offer || !intro || !brand) throw new Error("rehearsal: an input builder returned null");
    return {
      parseTarget: { target: DEMO_ENTITIES.brand.name, goal: DEMO_ENTITIES.goal },
      brand,
      goal: DEMO_ENTITIES.goal,
      synthesis,
      offer,
      intro,
    };
  } finally {
    db.close();
  }
}

const DEFAULT_INPUTS = buildRehearsedInputs();

export const REHEARSED_ANSWERS: AnswerForLlm[] = DEFAULT_INPUTS.synthesis.answers;
export const REHEARSED_EVIDENCE: EvidenceForLlm[] = DEFAULT_INPUTS.synthesis.evidence;
export const REHEARSED_CONTEXT: BriefContext = DEFAULT_INPUTS.synthesis.context;
export const REHEARSED_PUBLIC_FACTS: PublicFact[] = DEFAULT_INPUTS.offer.publicFacts;
export const REHEARSED_BRAND: BrandRef = DEFAULT_INPUTS.brand;
export const REHEARSED_PEOPLE: { requester: Person; mutual: Person; insider: Person } = {
  requester: DEFAULT_INPUTS.intro.requester,
  mutual: DEFAULT_INPUTS.intro.mutual,
  insider: DEFAULT_INPUTS.intro.insider,
};

/** matchEvidence candidates come from F13 ingest (not the DB yet); fixed rehearsal set. */
export const REHEARSED_CANDIDATES: EvidenceCandidate[] = [
  { id: "cand_1", kind: "email_domain", text: "lumenskincare.example" },
  { id: "cand_2", kind: "invoice_payer", text: "Glow Agency Inc." },
  { id: "cand_3", kind: "post", text: "Paid partnership with Lumen Skincare" },
  { id: "cand_4", kind: "email_domain", text: "brightside-foods.example" },
];

export interface WarmResult {
  call: string;
  ok: boolean;
  errorCode?: string;
}

/** Run every rehearsed input once (uses the configured runtime cache). */
export async function warmDemoCache(opts?: RehearsalOptions): Promise<WarmResult[]> {
  const inputs = opts ? buildRehearsedInputs(opts) : DEFAULT_INPUTS;
  const { synthesis, offer, intro } = inputs;
  const jobs: Array<[string, () => Promise<unknown>]> = [
    ["parseTarget", () => parseTarget(inputs.parseTarget)],
    ["designQuestions", () => designQuestions(inputs.brand, inputs.goal)],
    ["matchEvidence", () => matchEvidence(inputs.brand, REHEARSED_CANDIDATES)],
    ["synthesizeBrief", () => synthesizeBrief(synthesis.answers, synthesis.evidence, synthesis.context)],
    ["checkOffer", () => checkOffer(offer.offerText, offer.answers, offer.publicFacts)],
    ["draftIntro", () => draftIntro(intro.requester, intro.mutual, intro.insider, intro.goal)],
  ];
  const results: WarmResult[] = [];
  for (const [call, run] of jobs) {
    try {
      await run();
      results.push({ call, ok: true });
    } catch (err) {
      results.push({ call, ok: false, errorCode: isLlmError(err) ? err.code : "unknown" });
    }
  }
  return results;
}
