import type { BrandRef, EvidenceCandidate } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

export interface MatchEvidencePromptInput {
  brand: BrandRef;
  candidates: EvidenceCandidate[];
}

export const matchEvidencePrompt: PromptDef<MatchEvidencePromptInput> = {
  version: "matchEvidence@1",
  system: system(
    "You resolve messy evidence (email domains, invoice payer names, post captions, past answers) to a target brand or its agency.",
    "For every candidate, return {candidateId, matches, relation, reason} inside {matches:[...]}. One entry per candidate, using the candidate ids exactly as given.",
    [
      "relation 'brand': the candidate clearly refers to the target brand itself (name variants, typos, sub-brands, its domain or regional domains).",
      "relation 'agency': the candidate refers to an agency, network or platform listed as related to the target, or text explicitly says it acted for the brand.",
      "relation 'none': unrelated, ambiguous, or merely a similar word (e.g. a generic word that happens to appear in the brand name). When unsure, choose 'none'.",
      "matches is true exactly when relation is 'brand' or 'agency'.",
      "reason: one short sentence naming the signal (e.g. 'payer name is a known variant of the brand').",
      "Never invent candidate ids. Do not skip candidates.",
    ],
    [
      'Brand {"name":"Brightfield Teas","domain":"brightfieldteas.example","related":[{"name":"Canopy Collective","domain":"canopycollective.example","kind":"agency"}]}',
      'Candidates [{"id":"c1","kind":"email_domain","text":"mail.brightfieldteas.example"},{"id":"c2","kind":"invoice_payer","text":"Canopy Collective Inc. obo Brightfield"},{"id":"c3","kind":"post","text":"morning routine, bright field of flowers"}]',
      'Output: {"matches":[{"candidateId":"c1","matches":true,"relation":"brand","reason":"Subdomain of the brand domain."},{"candidateId":"c2","matches":true,"relation":"agency","reason":"Payer is the listed agency acting for the brand."},{"candidateId":"c3","matches":false,"relation":"none","reason":"Generic words, no brand reference."}]}',
    ],
  ),
  user: (input) =>
    ["Classify each candidate.", dataBlock("brand", input.brand), dataBlock("candidates", input.candidates)].join("\n\n"),
};
