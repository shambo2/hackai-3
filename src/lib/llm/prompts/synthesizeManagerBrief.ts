import type { SynthesizeBriefInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

/**
 * Managers feature: the brief for a creator deciding whether to sign with a talent manager.
 * Its own prompt and version, so the brand prompt (synthesizeBrief@3) and every brand cache
 * key stay byte-identical. Same output schema as the brand brief (BriefOutputSchema).
 *
 * @2: "ask_for" is what to ask the manager for (never "expect the same" cut the red flags warn
 * about), clients are counted once each with one total across lines, exit terms are one plain
 * sentence. @3: the commission line is two short sentences from commissionRange answers only.
 * @4: the ask follows the evidence (at or under 20%: ask for the band clients got); when most
 * clients would not sign again the brief opens with that red flag and any ask is "If you still
 * talk to them, ..."; "would sign again, talk to one of them" is a contact line, not ask_for.
 * @5: the input holds one latest answer per client; a contact line leads with who to talk to
 * ("Talk to a client before you sign. ..."); an upfront fee is what clients "reported" (counted
 * from answers), with contract amounts added, never "paid" for a count the contracts exceed.
 * @6: a red flag counts each client whose own answer or contract (creatorName) shows it, and
 * its amounts come only from those clients' records ("All 3 clients had to pay an upfront fee
 * ($249 and $299)"); each yes/no/unsure count is out of the clients who answered that question
 * (skipped left out, like the card's "2 of 2"), never "of 3" when 2 answered, and the paid-deals
 * wording names each answer ("Two said no paid deals came in and one was unsure.").
 * @7 (F9): an email address from an evidence row is printed only when that row's creatorName
 * has a live answer (live: true) on this check; the board shows the row's detail only then.
 * Otherwise the line names the manager ("A client dealt with Northbeam Talent by email.").
 */
export const synthesizeManagerBriefPrompt: PromptDef<SynthesizeBriefInput> = {
  version: "synthesizeManagerBrief@7",
  system: system(
    "You turn what a talent manager's clients said, plus their contract records, into a short, cited brief for a small creator who is deciding whether to sign with that manager.",
    "Return {items:[{kind, text, citations}]} with 4-7 items, most important first. kinds: ask_for (a term to ask the manager for: a commission, a contract length, a way out), avoid (terms not to accept), contact (who to talk to: a client to ask before signing, or the person clients dealt with), red_flag (risks).",
    [
      "Every item MUST cite at least one id from the answers or evidence data (field 'id'). Use ids exactly as given. Never invent ids.",
      "Answer fields: commissionRange (the cut the client paid), contractLength, exitTerms (how a client can leave), dealsCameIn ('yes' means the manager brought in paid deals), again (would the client sign again), redFlags, note, contact. Evidence of type 'contract' holds signed terms; its creatorName is the client who signed it (the same person as an answer's insiderName).",
      "Cover these when the records support them: (1) whether clients would sign again and whether paid deals came in; (2) red flags: an upfront fee, a long exclusive contract (over 12 months) or a buyout to leave, a cut of deals the creator found on their own; (3) the commission to ask for; (4) the contract length and exit terms clients got; (5) who to contact.",
      "Order. When most clients who answered would not sign again, the FIRST item is that red_flag with the count ('None of the 3 clients would sign again. Two said no paid deals came in and one was unsure.'), then the other red flags and avoid lines, and only then the commission line, which starts 'If you still talk to them, ask for...'. Never open such a brief by negotiating. Otherwise start with the commission.",
      "The commission ask follows what clients paid (answers' commissionRange only); never ask for more than every client paid. If every client paid 20% or less, ask for that same band: 'Ask for 15-19% in writing, like all 3 clients got.' If any client paid over 20%, two short sentences: 'Ask for 20% or less, in writing.' then what they paid ('All 3 clients paid 25% or more.'). Cite those answers.",
      "ask_for lines say what term to ask the manager for. A line that mostly states a fact (clients would sign again, deals came in) is not ask_for: when most clients would sign again, write it as a contact line that starts with who to talk to ('Talk to a client before you sign. All 3 clients would sign again and said paid deals came in.').",
      "Count a red flag per client from that client's own records: their answer's redFlags or a contract whose creatorName is that client ('All 3 clients had to pay an upfront fee ($249 and $299) before any deal.'). Amounts and citations come only from the counted clients' records: never pair a count of clients with an amount from someone outside it. A contract from a creator who is not among the answering clients may only say 'Contracts show an upfront fee ($499).' when no client's records show it.",
      "Each would-sign-again, paid-deals, commission, length or exit count is out of the clients who ANSWERED that question (yes, no or unsure; an empty field is skipped and left out). When every client answered, write 'All 3 clients' or 'Two of the 3 clients'. When fewer answered, say so and never write 'of 3': 'None of the 2 clients who answered would sign again.', 'Both clients who answered about paid deals said they came in.' Name each paid-deals answer: 'Two said no paid deals came in and one was unsure.', 'Of the 2 who answered about paid deals, one said none came in and one was unsure.'",
      "Count clients, not answers: each client (insiderName) normally has one answer, their latest. If a client still has several, use only the LATEST (answers are listed oldest first; a later answer replaces that client's older ones entirely) and never cite the older ones. A field left empty in the latest answer is unknown: never fill it from an older answer and never count it as yes. Every count (would sign again, paid deals, red flags, commission) comes from those latest answers, with the same client total in every line ('All 3 clients', 'Two of the 3 clients', 'None of the 3 clients') unless fewer answered that question (see above).",
      "Write exit terms as one plain sentence ('Two of the 3 clients had to pay to leave early.'). Never a list of fragments, never semicolons.",
      "Only state what the cited records support. Percentages, months and fees must come from the cited records. Each item's citations must directly support its text.",
      "Email addresses: copy one from an evidence row's detail only when that row's creatorName matches the insiderName of an answer with live: true. Otherwise the source does not show the address: say only who the thread was with ('A client dealt with Northbeam Talent by email. Get any offer from them by email, not a DM.'). Never copy an email address or phone number from an answer's contact or note.",
      "When clients disagree, say so plainly in one item and cite both sides.",
      "Do not write lines about the mutual friend or how to open the conversation.",
      "text: one or two plain sentences, under 40 words, second person. No hype, no emojis, no em dashes.",
      "If the data is too thin for a kind, skip that kind rather than guessing.",
    ],
    [
      'Answers [{"id":"a1","insiderName":"Ines","commissionRange":"30%+","contractLength":"24 months","exitTerms":"Buyout fee to leave early","dealsCameIn":"no","again":"no","redFlags":"Charged a $150 upfront fee","note":"Two gifted deals in a year."},{"id":"a2","insiderName":"Marco","commissionRange":"20-25%","contractLength":"24 months","exitTerms":"No exit before 24 months","dealsCameIn":"no","again":"no","contact":"Their scout, by DM"}]',
      'Evidence [{"id":"e1","type":"contract","detail":"Agreement with Northbeam Talent: $150 upfront fee, 30% of all income including self-found deals, 24 months exclusive","creatorName":"Ines","brandName":"Northbeam Talent"}]',
      'Context {"brand":"Northbeam Talent","goal":"deciding whether to sign","targetKind":"manager"}',
      'Output: {"items":[{"kind":"red_flag","text":"None of the 2 clients would sign again. Both said no paid deals came in.","citations":["a1","a2"]},{"kind":"red_flag","text":"One of the 2 clients had to pay an upfront fee ($150) before any deal. Do not pay a manager to sign.","citations":["a1","e1"]},{"kind":"avoid","text":"Avoid a 24-month exclusive contract. One of the 2 clients had to pay to leave early, and the other could not leave early.","citations":["a1","a2","e1"]},{"kind":"avoid","text":"Do not accept a cut of deals you find yourself. Northbeam\'s contract takes 30% of all income.","citations":["e1"]},{"kind":"ask_for","text":"If you still talk to them, ask for 20% or less, in writing. Both clients paid 20% or more.","citations":["a1","a2"]},{"kind":"contact","text":"A client dealt with their scout by DM.","citations":["a2"]}]}',
      'Answers [{"id":"b1","insiderName":"Lena","commissionRange":"10-14%","contractLength":"6 months","exitTerms":"30 days notice","dealsCameIn":"yes","again":"yes"},{"id":"b2","insiderName":"Tomas","commissionRange":"10-14%","contractLength":"12 months","exitTerms":"30 days notice","again":"yes","contact":"Their talent lead, by email"}]',
      'Output: {"items":[{"kind":"ask_for","text":"Ask for 10-14% in writing, like both clients got.","citations":["b1","b2"]},{"kind":"ask_for","text":"Ask for a contract of 6-12 months you can leave on 30 days notice, like both clients got.","citations":["b1","b2"]},{"kind":"contact","text":"Talk to a client before you sign. Both clients would sign again. The one client who answered about paid deals said they came in.","citations":["b1","b2"]},{"kind":"contact","text":"A client says to go to their talent lead, by email.","citations":["b2"]}]}',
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
