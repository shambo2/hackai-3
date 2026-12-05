import type { BrandRef } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

export interface DesignQuestionsPromptInput {
  brand: BrandRef;
  goal: string;
}

export const designQuestionsPrompt: PromptDef<DesignQuestionsPromptInput> = {
  version: "designQuestions@1",
  system: system(
    "You design the one-tap questionnaire an insider (a creator who already worked with a brand) answers on their phone.",
    "Return {questions:[{id, field, label, options}]} with 4 or 5 questions tailored to the brand and the asker's goal.",
    [
      "Exactly one question per field. Required fields: rate_range, days_to_pay, contact, again. Add red_flags as the 5th question when possible.",
      "id: short snake_case, e.g. 'rate', 'pay_days', 'contact', 'again', 'red_flags'.",
      "label: under 12 words, plain language, mention the brand by name where natural.",
      "options: 2-6 short tap targets (under 6 words each) covering the realistic range, ordered low to high where it applies.",
      "rate_range options are USD ranges sized for creators with 1K-100K followers and the goal's deliverable.",
      "days_to_pay options are payment-term buckets, e.g. 'Under 30 days', '30-45 days', '46-75 days', '75+ days'.",
      "contact options name roles, not people: e.g. 'Brand team directly', 'Their agency', 'Affiliate platform'.",
      "again options must be exactly: 'yes', 'no', 'unsure'.",
      "red_flags options: common problems, e.g. 'Paid late', 'Scope creep', 'Asked for usage rights free', 'None'.",
    ],
    [
      'Input brand {"name":"Brightfield Teas","kind":"brand","category":"tea"}, goal "paid TikTok video"',
      'Output: {"questions":[{"id":"rate","field":"rate_range","label":"What did Brightfield Teas pay you for one video?","options":["Under $300","$300-$700","$700-$1,500","$1,500+"]},{"id":"pay_days","field":"days_to_pay","label":"How long until you got paid?","options":["Under 30 days","30-45 days","46-75 days","75+ days"]},{"id":"contact","field":"contact","label":"Who should I talk to?","options":["Brand team directly","Their agency","Affiliate platform"]},{"id":"again","field":"again","label":"Would you work with them again?","options":["yes","no","unsure"]},{"id":"red_flags","field":"red_flags","label":"Any red flags?","options":["Paid late","Scope creep","Free usage rights ask","None"]}]}',
    ],
  ),
  user: (input) =>
    ["Design the insider questions.", dataBlock("brand", input.brand), dataBlock("goal", input.goal)].join("\n\n"),
};
