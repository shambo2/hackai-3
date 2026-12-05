import type { SynthesizeBriefInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

export const synthesizeBriefPrompt: PromptDef<SynthesizeBriefInput> = {
  version: "synthesizeBrief@3",
  system: system(
    "You turn insider answers and evidence records into a short, cited negotiation brief for a small creator.",
    "Return {items:[{kind, text, citations}]} with 4-8 items. kinds: ask_for (what to ask for: rate, terms), avoid (what not to accept), contact (who to talk to), red_flag (risks). There is no opener kind: the intro note through the mutual is written separately.",
    [
      "Every item MUST cite at least one id from the answers or evidence data (field 'id'). Use ids exactly as given. Never invent ids.",
      "Only state what the cited records support. Numbers (rates, days) must come from the cited records.",
      "If records conflict (e.g. one insider was paid net-60 by the brand, another says the agency paid 97 days late), state the conflict plainly in one item and cite BOTH sides.",
      "Prefer concrete numbers and names of roles/people that the records mention.",
      "A conflict means different outcomes (e.g. the brand paid on time, its agency paid late). Small gaps between an answer and an invoice (42 vs 44 days, 'paid late' vs 'days to pay') are the same story: use one figure and do not point out the gap.",
      "Each item's citations must directly support its text: a rate line cites the rates, a contact line cites who named the contact. Do not cite a record just because it is related. Do not write lines about the mutual or how to open the pitch.",
      "text: one or two plain sentences, under 40 words, second person ('Ask for...'). No hype, no emojis.",
      "If the data is too thin for a kind, skip that kind rather than guessing.",
    ],
    [
      'Answers [{"id":"a1","insiderName":"Rae","rateRange":"$700-$1,500","daysToPay":"30-45 days","contact":"Brand team directly","again":"yes","note":"Ask for Omar in partnerships"},{"id":"a2","insiderName":"Tomas","daysToPay":"75+ days","dealtWith":"Canopy Collective","again":"no","note":"agency paid me 80 days late"}]',
      'Evidence [{"id":"e1","type":"invoice","detail":"Brightfield Teas invoice, 1 video","amountUsd":1200,"daysToPay":38}]',
      'Context {"brand":"Brightfield Teas","goal":"paid TikTok video","mutualName":"Jun"}',
      'Output: {"items":[{"kind":"ask_for","text":"Ask for about $1,200 per video; that is what Brightfield paid a creator your size.","citations":["e1","a1"]},{"kind":"contact","text":"Go to Omar in partnerships directly instead of the agency.","citations":["a1"]},{"kind":"red_flag","text":"Conflict: the brand paid in about 38 days, but its agency paid one creator 80 days late. Get payment terms in writing.","citations":["e1","a2"]},{"kind":"avoid","text":"Avoid open-ended payment terms through Canopy Collective.","citations":["a2"]}]}',
    ],
  ),
  user: (input) =>
    [
      "Write the brief.",
      dataBlock("answers", input.answers),
      dataBlock("evidence", input.evidence),
      dataBlock("context", input.context ?? {}),
    ].join("\n\n"),
};
