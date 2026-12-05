/**
 * Rehearsed demo inputs + cache warmer. `warmDemoCache` runs every rehearsed
 * input through the real calls (DEMO_MODE must be off and a key set), so the
 * cache holds real model output; later, in DEMO_MODE, identical inputs are
 * served from the cache and anything else falls back to the fixtures.
 *
 * backend-data can pass the exact inputs its routes will send (built from the
 * seeded DB) to maximize cache hits; the defaults below mirror the seed plan.
 */
import { checkOffer, designQuestions, draftIntro, matchEvidence, parseTarget, synthesizeBrief } from "./calls";
import { DEMO_ENTITIES, DEMO_IDS, DEMO_OFFER_TEXT } from "./demo-ids";
import { isLlmError } from "./errors";
import type { AnswerForLlm, EvidenceCandidate, EvidenceForLlm, Person, PublicFact } from "./schemas";

export const REHEARSED_ANSWERS: AnswerForLlm[] = [
  {
    id: DEMO_IDS.answers.judgeB,
    insiderName: "Judge B",
    rateRange: "$1,500-$2,000",
    daysToPay: "46-75 days (net-60)",
    contact: "Dana, brand partnerships",
    again: "yes",
    redFlags: "None",
    note: "Paid $1,800, net-60, ask for Dana not the agency",
    dealtWith: DEMO_ENTITIES.brand.name,
  },
  {
    id: DEMO_IDS.answers.seedLate,
    insiderName: "Priya Natarajan",
    rateRange: "$1,000-$1,500",
    daysToPay: "75+ days",
    contact: "Glow Agency",
    again: "no",
    redFlags: "Paid late",
    note: "agency paid 97 days late",
    dealtWith: DEMO_ENTITIES.agency.name,
  },
  {
    id: DEMO_IDS.answers.seedOk,
    insiderName: "Marcus Bell",
    rateRange: "$1,500-$2,000",
    daysToPay: "30-45 days",
    contact: "Brand team directly",
    again: "yes",
    redFlags: "Scope creep",
    note: null,
    dealtWith: DEMO_ENTITIES.brand.name,
  },
];

export const REHEARSED_EVIDENCE: EvidenceForLlm[] = [
  { id: DEMO_IDS.evidence.lumenInvoice, type: "invoice", detail: "Lumen Skincare invoice, 1 reel", amountUsd: 1800, daysToPay: 58, brandName: DEMO_ENTITIES.brand.name },
  { id: DEMO_IDS.evidence.glowInvoiceLate, type: "invoice", detail: "Glow Agency invoice for Lumen Skincare, 2 stories", amountUsd: 1200, daysToPay: 97, brandName: DEMO_ENTITIES.agency.name },
  { id: DEMO_IDS.evidence.lumenEmail, type: "email", detail: "Email thread with dana@lumenskincare.example about a spring launch", brandName: DEMO_ENTITIES.brand.name },
  { id: DEMO_IDS.evidence.lumenPost, type: "post", detail: "Paid partnership with Lumen Skincare (reel)", brandName: DEMO_ENTITIES.brand.name },
];

export const REHEARSED_PUBLIC_FACTS: PublicFact[] = [
  { id: DEMO_IDS.publicFacts.offerDomainAge, fact: "lumen-skincare-partners.example was registered 9 days ago.", source: "WHOIS" },
  { id: DEMO_IDS.publicFacts.lumenDomain, fact: "Lumen Skincare's official site is lumenskincare.example.", source: "brand site" },
  { id: DEMO_IDS.publicFacts.lumenNoFees, fact: "Lumen Skincare creator FAQ: we never charge creators fees to partner with us.", source: "brand site" },
];

export const REHEARSED_CANDIDATES: EvidenceCandidate[] = [
  { id: "cand_1", kind: "email_domain", text: "lumenskincare.example" },
  { id: "cand_2", kind: "invoice_payer", text: "Glow Agency Inc." },
  { id: "cand_3", kind: "post", text: "Paid partnership with Lumen Skincare" },
  { id: "cand_4", kind: "email_domain", text: "brightside-foods.example" },
];

export const REHEARSED_PEOPLE: { requester: Person; mutual: Person; insider: Person } = {
  requester: { name: "Sam Rivera", niche: "beauty" },
  mutual: { name: "Judge A" },
  insider: { name: "Judge B" },
};

export const REHEARSED_BRAND = {
  name: DEMO_ENTITIES.brand.name,
  domain: DEMO_ENTITIES.brand.domain,
  kind: "brand" as const,
  category: DEMO_ENTITIES.brand.category,
  related: [{ name: DEMO_ENTITIES.agency.name, domain: DEMO_ENTITIES.agency.domain, kind: "agency" as const }],
};

export interface WarmResult {
  call: string;
  ok: boolean;
  errorCode?: string;
}

/** Run every rehearsed input once (uses the configured runtime cache). */
export async function warmDemoCache(): Promise<WarmResult[]> {
  const jobs: Array<[string, () => Promise<unknown>]> = [
    ["parseTarget", () => parseTarget({ target: DEMO_ENTITIES.brand.name, goal: DEMO_ENTITIES.goal })],
    ["designQuestions", () => designQuestions(REHEARSED_BRAND, DEMO_ENTITIES.goal)],
    ["matchEvidence", () => matchEvidence(REHEARSED_BRAND, REHEARSED_CANDIDATES)],
    [
      "synthesizeBrief",
      () =>
        synthesizeBrief(REHEARSED_ANSWERS, REHEARSED_EVIDENCE, {
          brand: DEMO_ENTITIES.brand.name,
          goal: DEMO_ENTITIES.goal,
          mutualName: REHEARSED_PEOPLE.mutual.name,
        }),
    ],
    ["checkOffer", () => checkOffer(DEMO_OFFER_TEXT, REHEARSED_ANSWERS, REHEARSED_PUBLIC_FACTS)],
    [
      "draftIntro",
      () =>
        draftIntro(
          REHEARSED_PEOPLE.requester,
          REHEARSED_PEOPLE.mutual,
          REHEARSED_PEOPLE.insider,
          `${DEMO_ENTITIES.goal} with ${DEMO_ENTITIES.brand.name}`,
        ),
    ],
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
