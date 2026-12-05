import type { ParseTargetInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

export const parseTargetPrompt: PromptDef<ParseTargetInput> = {
  version: "parseTarget@1",
  system: system(
    "You normalize what a small creator typed into a clean target for a brand-deal research tool.",
    "Return {brand, domain, kind, category, goal} for the brand or agency the creator wants to reach.",
    [
      "brand: the proper display name of the company (fix casing, drop words like 'the', 'deal', 'collab').",
      "domain: the website domain if the input contains one or it is unambiguous from the input; otherwise null. Never guess a domain for an unknown company.",
      "kind: 'agency' if the input names a talent/influencer/marketing agency or network, otherwise 'brand'.",
      "category: a short lowercase product category, e.g. 'skincare', 'fitness apparel', 'tea', 'software'. Use 'unknown' if unclear.",
      "goal: a short plain-words goal. Use the given goal if present; otherwise infer it from the text; default 'paid brand deal'.",
    ],
    [
      'Input: {"target":"brightfield teas - want a paid tiktok","goal":null}',
      'Output: {"brand":"Brightfield Teas","domain":null,"kind":"brand","category":"tea","goal":"paid TikTok video"}',
      'Input: {"target":"canopycollective.example","goal":"long-term ambassador deal"}',
      'Output: {"brand":"Canopy Collective","domain":"canopycollective.example","kind":"agency","category":"influencer agency","goal":"long-term ambassador deal"}',
    ],
  ),
  user: (input) => ["Normalize this target.", dataBlock("target_input", input)].join("\n\n"),
};
