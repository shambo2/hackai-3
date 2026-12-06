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
 * live only when the live inputs match exactly, i.e. same one-tap taps, no free-text note
 * (see REHEARSED_JUDGE_B_ANSWER). Judge display names do not matter: the engine swaps them
 * for "Judge A" / "Judge B" before hashing (aliases.ts), so one warm serves any names.
 *
 * Every input mirrors what the server sends: parseTarget gets the StartForm text and its
 * prefilled goal, matchEvidence gets buildMatchCandidates(routed insiders) exactly as
 * create-check.ts builds it, and synthesizeBrief/checkOffer are warmed for each answer
 * variant in REHEARSED_ANSWER_VARIANTS (/a only requires the rate tap).
 */
import { openDb } from "@/lib/db/open";
import { insertAnswer, renameCreator, updateRouteStatus, type NewAnswer } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { createCheckWithRoutes } from "@/lib/server/checks";
import { buildMatchCandidates } from "@/lib/server/match-candidates";
import {
  answerIdForInsider,
  buildBrandRef,
  buildCheckOfferInput,
  buildDraftIntroInput,
  buildManagerIntroInput,
  buildReferralIntroRequest,
  buildSynthesisInput,
} from "@/lib/server/synthesis-input";
import { defaultManagerQuestions } from "@/lib/server/phone";
import { judgeAliases } from "./aliases";
import {
  checkManagerOffer,
  checkOffer,
  designQuestions,
  draftIntro,
  draftManagerIntro,
  draftReferralIntro,
  matchEvidence,
  parseTarget,
  synthesizeBrief,
  synthesizeManagerBrief,
} from "./calls";
import { configureLlm, getLlmRuntime } from "./engine";
import { DEMO_ENTITIES, DEMO_MANAGER_ENTITIES, DEMO_MANAGER_OFFER_TEXT, DEMO_OFFER_TEXT } from "./demo-ids";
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
  Question,
  ReferralIntroInput,
  ReferralIntroRequest,
  SynthesizeBriefInput,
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

const NO_TAP = { daysToPayLabel: null, contact: null, again: null, redFlags: null, note: null } as const;

/**
 * The answers Judge B may realistically give on /a, stored exactly as submitAnswer stores
 * them (untapped fields null). Rate is the one required tap; contact is asked second.
 */
export const REHEARSED_ANSWER_VARIANTS = {
  /** Every one-tap question answered (the rehearsed script). */
  full: REHEARSED_JUDGE_B_ANSWER,
  /** Rate, then contact, then Send. */
  rateContact: { ...NO_TAP, rateRange: REHEARSED_JUDGE_B_ANSWER.rateRange, contact: REHEARSED_JUDGE_B_ANSWER.contact },
  /** Only the required rate tap. */
  rateOnly: { ...NO_TAP, rateRange: REHEARSED_JUDGE_B_ANSWER.rateRange },
} as const satisfies Record<string, Omit<NewAnswer, "routeId" | "id" | "createdAt">>;

export type AnswerVariant = keyof typeof REHEARSED_ANSWER_VARIANTS;
export const ANSWER_VARIANTS = Object.keys(REHEARSED_ANSWER_VARIANTS) as AnswerVariant[];

/**
 * What the presenter types into StartForm. The goal is StartForm's DEFAULT_GOAL (prefilled
 * on /; a test keeps them equal). Extra spellings are cheap to warm and cover a retype.
 */
export const REHEARSED_TARGET_TEXTS = [DEMO_ENTITIES.brand.name, "lumen skincare", "Lumen"] as const;

export interface RehearsalOptions {
  /** Display names the judges will join with (POST /api/join renames the slot). */
  judgeAName?: string;
  judgeBName?: string;
  /** Which of Judge B's answer variants to replay (default "full"). */
  answer?: AnswerVariant;
}

export interface RehearsedInputs {
  /** The first entry is the canonical StartForm input. */
  parseTargets: Array<{ target: string; goal: string }>;
  brand: BrandRef;
  goal: string;
  /** matchEvidence candidates, built like create-check.ts (routed insiders' records). */
  candidates: EvidenceCandidate[];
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
      ...REHEARSED_ANSWER_VARIANTS[opts.answer ?? "full"],
      id: answerIdForInsider(db, SEED_IDS.judgeB),
      routeId: judgeRoute.id,
    });

    const synthesis = buildSynthesisInput(db, check.id);
    const offer = buildCheckOfferInput(db, check.id, { offerText: DEMO_OFFER_TEXT });
    const intro = buildDraftIntroInput(db, judgeRoute.id);
    const brand = buildBrandRef(db, SEED_IDS.lumen);
    if (!synthesis || !offer || !intro || !brand) throw new Error("rehearsal: an input builder returned null");
    const candidates = buildMatchCandidates(db, routes.map((r) => r.insider_id));
    return {
      parseTargets: REHEARSED_TARGET_TEXTS.map((target) => ({ target, goal: DEMO_ENTITIES.goal })),
      brand,
      goal: DEMO_ENTITIES.goal,
      candidates,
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

/** The server's matchEvidence candidates for the rehearsed check (seed evidence ids). */
export const REHEARSED_CANDIDATES: EvidenceCandidate[] = DEFAULT_INPUTS.candidates;

// ---------------------------------------------------------------- managers feature

export interface ManagerRehearsedInputs {
  /** Phase 1: the risky manager (Starpath) check, right after it is created (seeded client answers only). */
  riskyBrief: Required<SynthesizeBriefInput>;
  /** Phase 1: DEMO_MANAGER_OFFER_TEXT pasted on the Starpath check. */
  riskyOffer: CheckOfferInput;
  /** The top manager (Brightline) checked the same way, in case the presenter opens it. */
  topBrief: Required<SynthesizeBriefInput>;
  /** Phase 2: you -> Tamsin Reid -> Leah Ferreira (happy Brightline client) -> Brightline. */
  referral: ReferralIntroRequest;
  /** The /f note (draftManagerIntro) for every Starpath and Brightline route with a mutual. */
  routeIntros: Array<{ name: string; input: ReferralIntroInput }>;
}

/**
 * Build the manager call inputs on a fresh seeded in-memory DB, with the same builders the
 * routes use: a manager check by the requester (goal DEMO_MANAGER_ENTITIES.goal) for Starpath
 * and Brightline, the rehearsed Starpath pitch, and the phase 2 referral request. A separate
 * DB from the Lumen rehearsal, so the brand inputs above are untouched.
 */
export function buildManagerRehearsedInputs(): ManagerRehearsedInputs {
  const db = openDb(":memory:");
  try {
    resetAndSeed(db);
    const routeIntros: Array<{ name: string; input: ReferralIntroInput }> = [];
    // A manager check, plus the /f note (draftManagerIntro) for each of its routes with a mutual.
    const check = (brandId: string, label: string) => {
      const { check: c, routes } = createCheckWithRoutes(db, {
        requesterId: SEED_IDS.requester,
        brandId,
        goal: DEMO_MANAGER_ENTITIES.goal,
        now: new Date(DEMO_NOW),
      });
      for (const r of routes) {
        const input = buildManagerIntroInput(db, r.id);
        if (input) routeIntros.push({ name: `${label}:${input.client.name}`, input });
      }
      return c;
    };
    const risky = check(SEED_IDS.managerRisky, "starpath");
    const riskyBrief = buildSynthesisInput(db, risky.id);
    const riskyOffer = buildCheckOfferInput(db, risky.id, { offerText: DEMO_MANAGER_OFFER_TEXT });
    const top = check(SEED_IDS.managerTop, "brightline");
    const topBrief = buildSynthesisInput(db, top.id);
    const referral = buildReferralIntroRequest(db, {
      requesterId: SEED_IDS.requester,
      mutualId: SEED_IDS.managerMutual,
      clientId: SEED_IDS.managerHappyClient,
      managerId: SEED_IDS.managerTop,
    });
    if (!riskyBrief || !riskyOffer || !topBrief || !referral) throw new Error("manager rehearsal: an input builder returned null");
    return { riskyBrief, riskyOffer, topBrief, referral, routeIntros };
  } finally {
    db.close();
  }
}

/** What the Starpath client may tap on /a (stored as submitAnswer stores it; untapped fields null). */
export interface ManagerTap {
  commissionRange: string;
  contractLength?: string | null;
  exitTerms?: string | null;
}

/**
 * The Starpath client's rehearsed taps, read from the live /a question set (so a relabel of the
 * options moves the warm with it): commission alone for every commission option (the one
 * required tap), plus the e2e script (top commission, longest contract, the "pay to leave" exit).
 */
export function rehearsedStarpathTaps(): Array<{ name: string; tap: ManagerTap }> {
  const qs = defaultManagerQuestions(DEMO_MANAGER_ENTITIES.risky.name);
  const options = (field: Question["field"]) => qs.find((q) => q.field === field)?.options ?? [];
  const commission = options("commission_range");
  const top = commission[commission.length - 1];
  const length = options("contract_length");
  const longest = length[length.length - 1];
  const payToLeave = options("exit_terms").find((o) => /pay/i.test(o));
  const taps = commission.map((c) => ({ name: c, tap: { commissionRange: c } as ManagerTap }));
  if (top && longest && payToLeave) taps.push({ name: `${top}+terms`, tap: { commissionRange: top, contractLength: longest, exitTerms: payToLeave } });
  return taps;
}

/**
 * Live Starpath path: a fresh check, the Starpath client (SEED_IDS.managerRiskyClient) answers
 * with `tap` under the fixed live id (answerIdForInsider), then the brief and the rehearsed
 * pitch are built exactly as the routes build them after the answer.
 */
export function buildStarpathLiveInputs(tap: ManagerTap): { brief: Required<SynthesizeBriefInput>; offer: CheckOfferInput } {
  const db = openDb(":memory:");
  try {
    resetAndSeed(db);
    const { check, routes } = createCheckWithRoutes(db, {
      requesterId: SEED_IDS.requester,
      brandId: SEED_IDS.managerRisky,
      goal: DEMO_MANAGER_ENTITIES.goal,
      now: new Date(DEMO_NOW),
    });
    const route = routes.find((r) => r.insider_id === SEED_IDS.managerRiskyClient);
    if (!route) throw new Error("manager rehearsal: seed no longer routes the Starpath client");
    insertAnswer(db, {
      id: answerIdForInsider(db, SEED_IDS.managerRiskyClient),
      routeId: route.id,
      rateRange: null,
      daysToPayLabel: null,
      contact: null,
      again: null,
      redFlags: null,
      note: null,
      commissionRange: tap.commissionRange,
      contractLength: tap.contractLength ?? null,
      exitTerms: tap.exitTerms ?? null,
      dealsCameIn: null,
    });
    updateRouteStatus(db, route.id, "answered", ["pending", "forwarded"]);
    const brief = buildSynthesisInput(db, check.id);
    const offer = buildCheckOfferInput(db, check.id, { offerText: DEMO_MANAGER_OFFER_TEXT });
    if (!brief || !offer) throw new Error("manager rehearsal: an input builder returned null");
    return { brief, offer };
  } finally {
    db.close();
  }
}

export interface WarmResult {
  call: string;
  ok: boolean;
  errorCode?: string;
  /** Served from the cache (no model call) when true; a fresh model (or fixture) output when false. */
  cached?: boolean;
  /** Plain-word heads-up for the presenter (e.g. an optional rehearsed tap is not offered). */
  note?: string;
}

/**
 * Which rehearsed one-tap labels the insider page will NOT show, given the questions it serves.
 * `required`: the default script's taps (rate band); if missing, the warmed brief can never be hit
 * from the phone. `optional`: taps only the longer scripts use (contact).
 */
export function missingRehearsedTaps(questions: readonly Question[]): { required: string[]; optional: string[] } {
  const offers = (field: Question["field"], label: string | null | undefined) =>
    !label || questions.some((q) => q.field === field && q.options.includes(label));
  const a = REHEARSED_JUDGE_B_ANSWER;
  return {
    required: offers("rate_range", a.rateRange) ? [] : [a.rateRange as string],
    optional: offers("contact", a.contact) ? [] : [a.contact as string],
  };
}

/** The cached questions do not offer the default rehearsed tap: re-warm (or the phone cannot hit the warmed brief). */
class RehearsedTapMissing extends Error {
  readonly code: string;
  constructor(labels: string[]) {
    super(`rehearsed tap not offered: ${labels.join(", ")}`);
    this.code = `rehearsed_tap_missing: ${labels.join(", ")}`;
  }
}

/**
 * Run every rehearsed input once (uses the configured runtime cache): parseTarget for each
 * target spelling, designQuestions, matchEvidence, draftIntro, and synthesizeBrief +
 * checkOffer for each answer variant. Results are labelled "call" or "call:variant".
 */
export async function warmDemoCache(opts: Omit<RehearsalOptions, "answer"> = {}): Promise<WarmResult[]> {
  const named = Boolean(opts.judgeAName?.trim() || opts.judgeBName?.trim());
  if (!named) return warmJobs(opts, false);
  // Inputs carry the given names; alias exactly those so the keys stay the name-free ones.
  const previous = getLlmRuntime().nameAliases;
  configureLlm({ nameAliases: () => judgeAliases({ a: opts.judgeAName, b: opts.judgeBName }) });
  try {
    return await warmJobs(opts, true);
  } finally {
    configureLlm({ nameAliases: previous });
  }
}

async function warmJobs(opts: Omit<RehearsalOptions, "answer">, named: boolean): Promise<WarmResult[]> {
  const byVariant = ANSWER_VARIANTS.map(
    (v) => [v, v === "full" && !named ? DEFAULT_INPUTS : buildRehearsedInputs({ ...opts, answer: v })] as const,
  );
  const base = byVariant[0][1];
  const notes = new Map<string, string>();
  const jobs: Array<[string, () => Promise<unknown>]> = [
    ...base.parseTargets.map((pt, i): [string, () => Promise<unknown>] => [
      i === 0 ? "parseTarget" : `parseTarget:${pt.target}`,
      () => parseTarget(pt),
    ]),
    [
      "designQuestions",
      async () => {
        const qs = await designQuestions(base.brand, base.goal);
        const missing = missingRehearsedTaps(qs);
        if (missing.required.length) throw new RehearsedTapMissing(missing.required);
        if (missing.optional.length) notes.set("designQuestions", `optional tap not offered on /a: ${missing.optional.join(", ")}`);
      },
    ],
    ["matchEvidence", () => matchEvidence(base.brand, base.candidates)],
    ...byVariant.flatMap(([v, inp]): Array<[string, () => Promise<unknown>]> => {
      const suffix = v === "full" ? "" : `:${v}`;
      return [
        [`synthesizeBrief${suffix}`, () => synthesizeBrief(inp.synthesis.answers, inp.synthesis.evidence, inp.synthesis.context)],
        [`checkOffer${suffix}`, () => checkOffer(inp.offer.offerText, inp.offer.answers, inp.offer.publicFacts)],
      ];
    }),
    ["draftIntro", () => draftIntro(base.intro.requester, base.intro.mutual, base.intro.insider, base.intro.goal)],
    // Managers feature (own call names and prompt versions; never a brand key).
    ...managerJobs(),
  ];
  const results: WarmResult[] = [];
  // Track whether each job was a cache hit: wrap the logger for the duration of the warm.
  const rt = getLlmRuntime();
  const logger = rt.logger;
  let hits = 0;
  let misses = 0;
  configureLlm({
    logger: (e) => {
      if (e.outcome === "ok") {
        if (e.cacheHit) hits++;
        else misses++;
      }
      logger(e);
    },
  });
  try {
    for (const [call, run] of jobs) {
      hits = 0;
      misses = 0;
      try {
        await run();
        const note = notes.get(call);
        const cached = hits > 0 && misses === 0;
        results.push(note ? { call, ok: true, cached, note } : { call, ok: true, cached });
      } catch (err) {
        const errorCode = err instanceof RehearsedTapMissing ? err.code : isLlmError(err) ? err.code : "unknown";
        results.push({ call, ok: false, errorCode });
      }
    }
  } finally {
    configureLlm({ logger });
  }
  return results;
}

function managerJobs(): Array<[string, () => Promise<unknown>]> {
  const m = buildManagerRehearsedInputs();
  return [
    [
      "synthesizeManagerBrief:starpath",
      () => synthesizeManagerBrief(m.riskyBrief.answers, m.riskyBrief.evidence, m.riskyBrief.context),
    ],
    [
      "checkManagerOffer:starpath",
      () => checkManagerOffer(m.riskyOffer.offerText, m.riskyOffer.answers, m.riskyOffer.publicFacts),
    ],
    [
      "synthesizeManagerBrief:brightline",
      () => synthesizeManagerBrief(m.topBrief.answers, m.topBrief.evidence, m.topBrief.context),
    ],
    ["draftReferralIntro", () => draftReferralIntro(m.referral)],
    ...m.routeIntros.map(({ name, input }): [string, () => Promise<unknown>] => [`draftManagerIntro:${name}`, () => draftManagerIntro(input)]),
    ...rehearsedStarpathTaps().flatMap(({ name, tap }): Array<[string, () => Promise<unknown>]> => {
      const live = buildStarpathLiveInputs(tap);
      return [
        [`synthesizeManagerBrief:starpath-live:${name}`, () => synthesizeManagerBrief(live.brief.answers, live.brief.evidence, live.brief.context)],
        [`checkManagerOffer:starpath-live:${name}`, () => checkManagerOffer(live.offer.offerText, live.offer.answers, live.offer.publicFacts)],
      ];
    }),
  ];
}
