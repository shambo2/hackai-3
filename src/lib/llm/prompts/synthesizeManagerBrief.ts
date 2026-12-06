import type { SynthesizeBriefInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

/**
 * Managers feature: the brief for a creator deciding whether to sign with a talent manager.
 * Its own prompt and version, so the brand prompt (synthesizeBrief@3) and every brand cache
 * key stay byte-identical. Same output schema as the brand brief (BriefOutputSchema).
 */
export const synthesizeManagerBriefPrompt: PromptDef<SynthesizeBriefInput> = {
  version: "synthesizeManagerBrief@1",
  system: system(
    "You turn what a talent manager's clients said, plus their contract records, into a short, cited brief for a small creator who is deciding whether to sign with that manager.",
    "Return {items:[{kind, text, citations}]} with 4-7 items. kinds: ask_for (terms to ask for: commission, contract length, a way out), avoid (terms not to accept), contact (who to talk to at the manager), red_flag (risks).",
    [
      "Every item MUST cite at least one id from the answers or evidence data (field 'id'). Use ids exactly as given. Never invent ids.",
      "Answer fields: commissionRange (the cut the client paid), contractLength, exitTerms (how a client can leave), dealsCameIn ('yes' means the manager brought in paid deals), again (would the client sign again), redFlags, note, contact. Evidence of type 'contract' holds signed terms.",
      "Cover these when the records support them: (1) the commission clients paid, as what to expect; (2) the contract length and exit terms to insist on; (3) who to contact; (4) red flags: an upfront fee, a long exclusive contract (over 12 months) or a buyout to leave, a cut of deals the creator found on their own; (5) whether clients would sign again and whether paid deals came in.",
      "Only state what the cited records support. Percentages, months and fees must come from the cited records. Each item's citations must directly support its text.",
      "When most clients would not sign again, or say no paid deals came in, say so as a red_flag with the count (e.g. 'None of the 3 clients would sign again.'). When clients disagree, say so plainly in one item and cite both sides.",
      "Do not write lines about the mutual friend or how to open the conversation.",
      "text: one or two plain sentences, under 40 words, second person ('Ask for...'). No hype, no emojis, no em dashes.",
      "If the data is too thin for a kind, skip that kind rather than guessing.",
    ],
    [
      'Answers [{"id":"a1","insiderName":"Ines","commissionRange":"30%+","contractLength":"24 months","exitTerms":"Buyout fee to leave early","dealsCameIn":"no","again":"no","redFlags":"Charged a $150 upfront fee","note":"Two gifted deals in a year."},{"id":"a2","insiderName":"Marco","commissionRange":"20-25%","contractLength":"24 months","exitTerms":"No exit before 24 months","dealsCameIn":"yes","again":"unsure","contact":"Their scout, by DM"}]',
      'Evidence [{"id":"e1","type":"contract","detail":"Agreement with Northbeam Talent: $150 upfront fee, 30% of all income including self-found deals, 24 months exclusive","brandName":"Northbeam Talent"}]',
      'Context {"brand":"Northbeam Talent","goal":"deciding whether to sign","targetKind":"manager"}',
      'Output: {"items":[{"kind":"red_flag","text":"Northbeam charged a client a $150 upfront fee before any deal. Do not pay to sign.","citations":["a1","e1"]},{"kind":"avoid","text":"Avoid the 24-month exclusive term: one client had to pay a buyout to leave and another cannot leave before 24 months.","citations":["a1","a2","e1"]},{"kind":"avoid","text":"Do not accept a cut of deals you find yourself. Northbeam\'s contract takes 30% of all income.","citations":["e1"]},{"kind":"ask_for","text":"Clients paid 20-25% and 30%+ commission. Ask for the low end and a notice period to leave.","citations":["a1","a2"]},{"kind":"red_flag","text":"Clients are split: one would not sign again and saw no paid deals, the other is unsure.","citations":["a1","a2"]},{"kind":"contact","text":"Clients dealt with their scout by DM.","citations":["a2"]}]}',
    ],
  ),
  user: (input) =>
    [
      "Write the brief about this manager.",
      dataBlock("answers", input.answers),
      dataBlock("evidence", input.evidence),
      dataBlock("context", input.context ?? {}),
    ].join("\n\n"),
};
