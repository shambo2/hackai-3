/**
 * Deterministic citation support for brief lines (F9). The model picks citations; code then
 * links a line to every answer that states the same figure the line states:
 *  - a rate band "$X-$Y" (any of - – —, any spacing, "$" optional on the second number), or
 *  - a numeric days-to-pay N written as "N days" or "N-day".
 * Live answers go first, then the model's own citations in their order, then other matching
 * answers. Only answer ids are added; evidence ids and existing citations are never removed or
 * reordered among themselves, and a line already at the citation cap gains nothing. The text
 * is never touched. Grounding (src/lib/graph) still runs afterwards. Pure.
 */
import type { AnswerForLlm, BriefItem } from "./schemas";

/** Same cap as CitationsSchema in schemas.ts. */
export const MAX_CITATIONS = 8;

const BAND = /\$\s*(\d[\d,]*)\s*[-‐-―−]\s*\$?\s*(\d[\d,]*)/g;

function bandsIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(BAND)) out.add(`${m[1].replace(/,/g, "")}-${m[2].replace(/,/g, "")}`);
  return out;
}

function answerDays(a: AnswerForLlm): number | null {
  const d = a.daysToPay;
  if (typeof d === "number") return Number.isInteger(d) && d > 0 ? d : null;
  if (typeof d === "string" && /^\d+$/.test(d.trim())) return Number(d.trim());
  return null;
}

function statesDays(text: string, n: number): boolean {
  // "97 days", "97-day" / "97 day"; not "net-45" or "197 days".
  return new RegExp(`(?<![\\d.,])${n}(?:\\s+days?\\b|[-\\u2010\\u2011]day\\b)`, "i").test(text);
}

function supports(text: string, textBands: Set<string>, a: AnswerForLlm): boolean {
  if (a.rateRange) for (const b of bandsIn(a.rateRange)) if (textBands.has(b)) return true;
  const n = answerDays(a);
  return n !== null && statesDays(text, n);
}

export function attachMatchingAnswers(
  items: readonly BriefItem[],
  answers: readonly AnswerForLlm[],
  liveAnswerIds: Iterable<string> = [],
): BriefItem[] {
  const live = new Set(liveAnswerIds);
  for (const a of answers) if (a.live === true) live.add(a.id);
  return items.map((item) => {
    if (item.citations.length >= MAX_CITATIONS) return item;
    const textBands = bandsIn(item.text);
    const matching = answers.filter((a) => supports(item.text, textBands, a)).map((a) => a.id);
    if (matching.length === 0) return item;
    const liveFirst = matching.filter((id) => live.has(id) && !item.citations.includes(id));
    const rest = matching.filter((id) => !live.has(id) && !item.citations.includes(id));
    const room = MAX_CITATIONS - item.citations.length;
    const added = [...liveFirst, ...rest].filter((id, i, all) => all.indexOf(id) === i).slice(0, room);
    if (added.length === 0) return item;
    const addedLive = added.filter((id) => live.has(id));
    const addedRest = added.filter((id) => !live.has(id));
    return { ...item, citations: [...addedLive, ...item.citations, ...addedRest] };
  });
}
