/**
 * DEMO_MODE fixtures for the manager calls. Pure and deterministic: no network, no clock.
 *
 * Unlike the Lumen fixtures (keyword templates with placeholder ids), these are built from
 * the input itself: every line is written from the actual answer/evidence/public-fact fields
 * and cites the ids it used, so any manager (Starpath, Brightline, Harbor & Vine, or one
 * added later) gets a grounded brief and offer check offline. A line is written only when a
 * record supports it (F9); notes are never mined for red flags, so "never took a cut of deals
 * I found myself" is not read as a cut.
 *
 * Counts are of distinct clients (insiderName), not answers: a client who answers live on top
 * of a seeded answer is still one client, so every line uses the same total ("All 3 clients",
 * "Two of the 3 clients").
 */
import { distinctShortNames } from "./demo";
import {
  INTRO_MAX_WORDS,
  wordCount,
  type AnswerForLlm,
  type BriefItem,
  type CheckOfferInput,
  type OfferClaim,
  type PublicFact,
  type ReferralIntroInput,
  type SynthesizeBriefInput,
} from "./schemas";

const MAX_CITES = 8;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
}

function has(v: string | null | undefined): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function cites(...groups: Array<Array<{ id: string }>>): string[] {
  return uniq(groups.flat().map((r) => r.id)).slice(0, MAX_CITES);
}

/** "a", "a and b", "a, b and c". */
function list(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function lcFirst(s: string): string {
  return /^(The|Their|Our|A|An)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

function ucFirst(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ------------------------------------------------------------------ client counts

/** One client = one insider name (an answer without a name counts as its own client). */
function clientKey(a: AnswerForLlm): string {
  return a.insiderName?.trim().toLowerCase() || `id:${a.id}`;
}

function clientCount(rows: AnswerForLlm[]): number {
  return new Set(rows.map(clientKey)).size;
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

/** "All 3 clients" / "Two of the 3 clients" / "The client" (sentence start). */
function who(k: number, total: number): string {
  if (total <= 1) return "The client";
  if (k >= total) return `All ${total} clients`;
  return `${ucFirst(numberWord(k))} of the ${total} clients`;
}

/** A who()/whoOf() phrase mid-sentence ("all 3 clients", "both clients who answered", "the client"). */
function lcWho(w: string): string {
  return w.charAt(0).toLowerCase() + w.slice(1);
}

/** who() mid-sentence ("all 3 clients", "two of the 3 clients", "the client"). */
function whoMid(k: number, total: number): string {
  return lcWho(who(k, total));
}

/**
 * One vote per client: each client's whole latest answer (answers arrive ordered oldest first,
 * by created_at then id, the same order the /managers card uses). A field the client skipped in
 * that answer is unknown, never a carried-over older value and never a yes, so every count here
 * equals the card's (graph latestAnswerPerClient). Kept in input order.
 */
export function latestPerClient(rows: readonly AnswerForLlm[]): AnswerForLlm[] {
  const last = new Map<string, AnswerForLlm>();
  for (const a of rows) last.set(clientKey(a), a);
  const keep = new Set(last.values());
  return rows.filter((a) => keep.has(a));
}

/**
 * "Of the clients who answered this question" (yes, no or unsure; a skipped field is left out),
 * the card's denominator (ManagerShare.answered). Sentence start. When everyone answered it is
 * who(); otherwise the phrase says "who answered" so no line reads "of 3" for a question only
 * 2 answered. `about` names the question ("about paid deals") when the sentence needs it.
 */
function whoOf(k: number, answered: number, total: number, about = ""): string {
  if (answered >= total) return who(k, total);
  if (answered <= 1) return `The one client who answered${about}`;
  if (k >= answered) return answered === 2 ? `Both clients who answered${about}` : `All ${answered} clients who answered${about}`;
  return `${ucFirst(numberWord(k))} of the ${answered} clients who answered${about}`;
}

const VOTES = new Set(["yes", "no", "unsure"]);

/** The client answered this yes/no/unsure question (skipped = not answered), as the card counts it. */
function voted(v: string | null | undefined): boolean {
  return typeof v === "string" && VOTES.has(v.trim().toLowerCase());
}

/** Per-stat client counts the brief states (one latest answer per client). */
export function managerBriefCounts(rows: readonly AnswerForLlm[]): {
  total: number;
  againAnswered: number;
  againYes: number;
  againNo: number;
  dealsAnswered: number;
  dealsYes: number;
  dealsNo: number;
  dealsUnsure: number;
} {
  const latest = latestPerClient(rows);
  return {
    total: latest.length,
    againAnswered: latest.filter((a) => voted(a.again)).length,
    againYes: latest.filter((a) => a.again === "yes").length,
    againNo: latest.filter((a) => a.again === "no").length,
    dealsAnswered: latest.filter((a) => voted(a.dealsCameIn)).length,
    dealsYes: latest.filter((a) => a.dealsCameIn === "yes").length,
    dealsNo: latest.filter((a) => a.dealsCameIn === "no").length,
    dealsUnsure: latest.filter((a) => a.dealsCameIn === "unsure").length,
  };
}

/**
 * What clients said about paid deals, counted out of those who answered it (one sentence, or ""
 * when nobody did): "Two said no paid deals came in and one was unsure.", "Both clients who
 * answered about paid deals said they came in."
 */
function dealsSentence(yes: number, no: number, unsure: number, total: number): string {
  const answered = yes + no + unsure;
  if (answered === 0) return "";
  const kinds = [yes, no, unsure].filter((k) => k > 0).length;
  if (kinds === 1) {
    const k = yes || no || unsure;
    const be = k === 1 ? "was" : "were";
    if (answered >= total) {
      const verb = yes ? "said paid deals came in" : no ? "said no paid deals came in" : `${be} unsure about paid deals`;
      return `${who(k, total)} ${verb}.`;
    }
    const verb = yes ? "said they came in" : no ? "said none came in" : `${be} unsure`;
    return `${whoOf(k, answered, total, " about paid deals")} ${verb}.`;
  }
  const parts = [
    yes ? `${numberWord(yes)} said paid deals came in` : "",
    no ? `${numberWord(no)} said ${answered >= total ? "no paid deals came in" : "none came in"}` : "",
    unsure ? `${numberWord(unsure)} ${unsure === 1 ? "was" : "were"} unsure` : "",
  ].filter(has);
  if (answered >= total) return `${ucFirst(list(parts))}.`;
  return `Of the ${answered} who answered about paid deals, ${list(parts)}.`;
}

// ------------------------------------------------------------------ parsing labels

/** "24 months" / "24-month" / "24+ months" / "24 months or more" -> 24, "2 years" -> 24, else null. */
export function contractMonths(text: string | null | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)\s*\+?\s*-?\s*(years?|yrs?|months?|mos?)\b/i.exec(text ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return /^y/i.test(m[2]) ? n * 12 : n;
}

interface Band {
  lo: number;
  /** null = open-ended ("30%+", "30% or more"). */
  hi: number | null;
}

/** "15-20%" -> 15..20, "30%+" / "30% or more" -> 30..open, "Under 15%" -> 0..15. Null when no number. */
export function commissionBand(label: string): Band | null {
  const nums = (label.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (nums.length === 0) return null;
  if (/under|less than|below|up to/i.test(label)) return { lo: 0, hi: nums[0] };
  if (/\+|or more|and up|over|above/i.test(label)) return { lo: nums[0], hi: null };
  return { lo: nums[0], hi: nums[nums.length - 1] };
}

/** What clients paid, in one phrase: "25% or more", "15-20%", "under 15%". */
function paidPhrase(bands: Band[]): string {
  const lo = Math.min(...bands.map((b) => b.lo));
  const open = bands.filter((b) => b.hi === null);
  const his = bands.map((b) => b.hi).filter((h): h is number => h !== null);
  const hi = his.length ? Math.max(...his) : null;
  if (lo === 0) {
    const under = Math.min(...bands.filter((b) => b.lo === 0).map((b) => b.hi as number));
    if (open.length) return `under ${under}% to ${Math.max(...open.map((b) => b.lo))}% or more`;
    return hi !== null && hi > under ? `under ${under}% to ${hi}%` : `under ${under}%`;
  }
  if (open.length) return `${lo}% or more`;
  return hi === null || hi === lo ? `${lo}%` : `${lo}-${hi}%`;
}

/** Over this cut the brief asks for it or less; at or under it, for the band clients paid. */
const FAIR_CUT = 20;
// Bands never sort by label: commissionBand reads "Under 15%" as 0-15, below "15-19%" (15-19).

const LONG_MONTHS = 12;
const FEE_RE = /up\s*-?\s*front|onboarding fee|setup fee|set-up fee|signing fee|joining fee/i;
const CUT_RE = /self\s*-?\s*found|deals (i|you|they) f(ou|i)nd|own deals|all (of )?(your |my |their )?(brand )?income|all deals/i;
const PAID_EXIT_RE = /buyout|\bpa(id|y) (a |to )|fee to leave/i;
const NO_EXIT_RE = /no exit|(could not|couldn't|cannot|can't) leave/i;
const LOCKED_EXIT_RE = new RegExp(`${PAID_EXIT_RE.source}|${NO_EXIT_RE.source}`, "i");
const NOTICE_RE = /(\d+)\s*days?(?:'|’)?\s*notice/i;
const MONEY_RE = /\$\s?\d[\d,]*/g;

function amounts(texts: string[]): string[] {
  return uniq(texts.flatMap((t) => t.match(MONEY_RE) ?? []).map((m) => m.replace(/\s/g, "").replace(/,+$/, "")));
}

/** Months as "6-12" or "24". */
function monthRange(rows: AnswerForLlm[]): string {
  const ms = rows.map((a) => contractMonths(a.contractLength)).filter((m): m is number => m !== null);
  if (ms.length === 0) return "";
  const lo = Math.min(...ms);
  const hi = Math.max(...ms);
  return lo === hi ? `${hi}` : `${lo}-${hi}`;
}

/**
 * How clients could leave, as one plain sentence ("Two of the 3 clients had to pay to leave
 * early, and one could not leave early."), counted out of the clients who gave exit terms.
 */
function exitSentence(rows: AnswerForLlm[], answered: number, total: number): string {
  const paid = clientCount(rows.filter((a) => PAID_EXIT_RE.test(a.exitTerms ?? "")));
  const stuck = clientCount(rows.filter((a) => NO_EXIT_RE.test(a.exitTerms ?? "") && !PAID_EXIT_RE.test(a.exitTerms ?? "")));
  if (paid && stuck) return ` ${whoOf(paid, answered, total, " about leaving")} had to pay to leave early, and ${numberWord(stuck)} could not leave early.`;
  if (paid) return ` ${whoOf(paid, answered, total, " about leaving")} had to pay to leave early.`;
  if (stuck) return ` ${whoOf(stuck, answered, total, " about leaving")} could not leave early.`;
  return "";
}

/**
 * Clients with a red flag in their own sources: their latest answer flags it, or a contract they
 * hold says it (evidence.creatorName = the client's insiderName). Returns the clients' answers
 * and contracts that show it, so a line's count, amounts and citations all come from the same
 * clients. Records from creators who are not among the clients are returned apart.
 */
function flaggedClients(answers: AnswerForLlm[], evidence: SynthesizeBriefInput["evidence"], re: RegExp) {
  const keyOf = (name: string | null | undefined) => name?.trim().toLowerCase() || "";
  const clientKeys = new Set(answers.map(clientKey));
  const ans = answers.filter((a) => re.test(a.redFlags ?? ""));
  const ev = evidence.filter((e) => re.test(e.detail) && clientKeys.has(keyOf(e.creatorName)));
  const others = evidence.filter((e) => re.test(e.detail) && !clientKeys.has(keyOf(e.creatorName)));
  const count = new Set([...ans.map(clientKey), ...ev.map((e) => keyOf(e.creatorName))]).size;
  return { ans, ev, others, count };
}

// ------------------------------------------------------------------ brief

const EMAIL_RE = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;

/**
 * True when the board shows this evidence row's full detail: its creator has a live answer on
 * this check (the same rule as views.ts hasAnsweredOnCheck; creatorName = that answer's
 * insiderName). Before that, the row's citation excerpt is only "Email thread with <manager>".
 */
function shownInFull(e: SynthesizeBriefInput["evidence"][number], input: SynthesizeBriefInput): boolean {
  const owner = e.creatorName?.trim().toLowerCase();
  if (!owner) return false;
  const liveIds = new Set(input.context?.liveAnswerIds ?? []);
  return input.answers.some((a) => (a.live === true || liveIds.has(a.id)) && a.insiderName?.trim().toLowerCase() === owner);
}

/** The contact line leads with who to talk to, so the "Contact" tag fits it. */
function talkFirst(total: number): string {
  return total <= 1 ? "Talk to the client before you sign." : "Talk to a client before you sign.";
}

/** Deterministic manager brief (synthesizeManagerBrief). Undefined when there is nothing to cite. */
export function demoSynthesizeManagerBrief(input: SynthesizeBriefInput): unknown {
  // Every count and stat uses each client's whole latest answer (latestPerClient), like the card.
  const answers = latestPerClient(input.answers);
  const evidence = input.evidence;
  const total = answers.length;
  const items: BriefItem[] = [];
  const push = (kind: BriefItem["kind"], text: string, citations: string[]) => {
    if (citations.length > 0) items.push({ kind, text: clip(text, 300), citations });
  };

  // Would clients sign again. Decides the brief's order: when most clients would not, the
  // brief opens with that red flag and never by negotiating. A skipped field is unknown.
  // Every yes/no/unsure count is out of the clients who ANSWERED that question (skipped left
  // out), like the card's "yes of answered": a line never says "of 3" when 2 answered.
  const votes = answers.filter((a) => voted(a.again));
  const againN = votes.length;
  const yes = answers.filter((a) => a.again === "yes");
  const no = answers.filter((a) => a.again === "no");
  const unsure = answers.filter((a) => a.again === "unsure");
  const dealsYes = answers.filter((a) => a.dealsCameIn === "yes");
  const dealsNo = answers.filter((a) => a.dealsCameIn === "no");
  const dealsUnsure = answers.filter((a) => a.dealsCameIn === "unsure");
  const deals = dealsSentence(dealsYes.length, dealsNo.length, dealsUnsure.length, total);
  const walkAway = no.length > 0 && no.length * 2 > againN;

  // 1. the strongest red flag first: most clients who answered would not sign again
  if (walkAway) {
    const lead =
      yes.length === 0
        ? againN >= total
          ? total <= 1
            ? "The client would not sign again"
            : `None of the ${total} clients would sign again`
          : againN <= 1
            ? "The one client who answered would not sign again"
            : `None of the ${againN} clients who answered would sign again`
        : `${whoOf(no.length, againN, total)} would not sign again`;
    push("red_flag", `${lead}.${deals ? ` ${deals}` : ""}`, cites(no, dealsNo, dealsUnsure, dealsYes));
  }

  // 2. red flags from what clients flagged and what their contracts say (never from notes). The
  // count is clients whose own answer or contract shows the flag; amounts and citations come
  // from those same clients' records only, so no amount belongs to a client outside the count.
  const fee = flaggedClients(answers, evidence, FEE_RE);
  if (fee.count || fee.others.length) {
    const ev = fee.count ? fee.ev : fee.others;
    const amt = amounts([...fee.ans.map((a) => a.redFlags ?? ""), ...ev.map((e) => e.detail)]);
    const lead = fee.count ? `${who(fee.count, total)} had to pay` : "Contracts show";
    push("red_flag", `${lead} an upfront fee${amt.length ? ` (${list(amt)})` : ""} before any deal. Do not pay a manager to sign.`, cites(fee.ans, ev));
  }

  // 3. the commission, from what clients paid. At or under FAIR_CUT: ask for the band they got.
  // Over it: ask for FAIR_CUT or less ("If you still talk to them, ..." when clients would walk away).
  const comm = answers.filter((a) => has(a.commissionRange) && commissionBand(a.commissionRange as string));
  const commissionLine = (): void => {
    if (!comm.length) return;
    const bands = comm.map((a) => commissionBand(a.commissionRange as string) as Band);
    const paid = paidPhrase(bands);
    const k = clientCount(comm);
    const fair = bands.every((b) => b.hi !== null && b.hi <= FAIR_CUT);
    if (fair) {
      push("ask_for", `Ask for ${paid} in writing, like ${lcWho(whoOf(k, k, total))} got.`, cites(comm));
    } else {
      const ask = walkAway ? `If you still talk to them, ask for ${FAIR_CUT}% or less, in writing.` : `Ask for ${FAIR_CUT}% or less, in writing.`;
      push("ask_for", `${ask} ${whoOf(k, k, total)} paid ${paid}.`, cites(comm));
    }
  };
  if (!walkAway) commissionLine();

  // 4. contract length and exit terms
  const long = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
  const fairTerms = answers.filter((a) => !long.includes(a) && contractMonths(a.contractLength) !== null);
  const lengthN = clientCount(answers.filter((a) => contractMonths(a.contractLength) !== null));
  const exitN = clientCount(answers.filter((a) => has(a.exitTerms)));
  if (long.length) {
    const longEv = evidence.filter((e) => e.type === "contract" && (contractMonths(e.detail) ?? 0) > LONG_MONTHS);
    const range = monthRange(long);
    const withLength = long.filter((a) => contractMonths(a.contractLength) !== null);
    const signed = range ? ` ${whoOf(clientCount(withLength), lengthN, total, " about length")} signed for ${range} months.` : "";
    push("avoid", `Avoid a long lock-in.${signed}${exitSentence(long, exitN, total)}`, cites(long, longEv));
  }
  const cut = flaggedClients(answers, evidence, CUT_RE);
  if (cut.count || cut.others.length) {
    const lead = cut.count ? `${who(cut.count, total)} had to give` : "Contracts show";
    push("avoid", `${lead} a cut of deals they found themselves. Ask that commission apply only to deals the manager brings in.`, cites(cut.ans, cut.count ? cut.ev : cut.others));
  }
  if (walkAway) commissionLine();
  if (fairTerms.length) {
    const days = uniq(fairTerms.map((a) => NOTICE_RE.exec(a.exitTerms ?? "")?.[1]).filter(has));
    const noticed = fairTerms.some((a) => NOTICE_RE.test(a.exitTerms ?? ""));
    const leave = days.length === 1 ? `you can leave on ${days[0]} days notice` : noticed ? "you can leave with notice" : "with a clear way to leave";
    const range = monthRange(fairTerms);
    push("ask_for", `Ask for a contract of ${range} months ${leave}, like ${lcWho(whoOf(clientCount(fairTerms), lengthN, total, " about length"))} got.`, cites(fairTerms));
  }

  // 5. who to talk to before signing (a "contact" line: it is about people, not terms)
  if (votes.length && !walkAway) {
    if (yes.length * 2 > againN) {
      const lead = `${talkFirst(total)} ${whoOf(yes.length, againN, total)} would sign again`;
      // Everyone answered both and said yes to both: one sentence, as before.
      const allYes = yes.length === total && dealsYes.length === total;
      const text = allYes ? `${lead} and said paid deals came in.` : `${lead}.${deals ? ` ${deals}` : ""}`;
      push("contact", text, cites(yes, dealsYes, dealsNo, dealsUnsure));
    } else if (no.length === 0) {
      push(
        "contact",
        `${talkFirst(total)} Clients are split: ${numberWord(yes.length)} would sign again and ${numberWord(unsure.length)} ${unsure.length === 1 ? "is" : "are"} unsure.`,
        cites(votes),
      );
    } else {
      push("red_flag", `Clients disagree: ${numberWord(yes.length)} would sign again and ${numberWord(no.length)} would not.`, cites(yes, no));
    }
  }

  // 6. contact, from the latest answers only (an older answer is never cited next to a newer one)
  const withContact = answers.find((a) => has(a.contact));
  if (withContact) {
    push("contact", `A client says to go to ${lcFirst((withContact.contact as string).trim())}.`, [withContact.id]);
  } else {
    // F9: the board shows an email thread's address only once its owner has answered on this
    // check (views.ts evidenceExcerpt; until then the excerpt is "Email thread with <manager>").
    // So the line prints the address only when that row is shown in full; otherwise it says
    // only what the redacted excerpt shows.
    const email = evidence.find((e) => EMAIL_RE.test(e.detail));
    const addr = email?.detail.match(EMAIL_RE)?.[0];
    if (email && addr) {
      const manager = email.brandName?.trim() || input.context?.brand?.trim() || "this manager";
      const text = shownInFull(email, input)
        ? `A client dealt with ${addr}. Use that address, not a DM, to check anything they send you.`
        : `A client dealt with ${manager} by email. Get any offer from them by email, not a DM.`;
      push("contact", text, [email.id]);
    }
  }

  if (items.length === 0) {
    const any = answers[0] ?? evidence[0];
    if (!any) return undefined;
    push("ask_for", "Few clients have answered yet. Ask the manager for two clients you can talk to before you sign.", [any.id]);
  }
  return { items: items.slice(0, 12) };
}

// ------------------------------------------------------------------ offer check

const STANDARD_RE = /standard|normal|usual|every (agency|manager)|industry|flexib/i;
/** Where a "this is standard" claim starts quoting ("Our standard terms: ..."). */
const STANDARD_FROM_RE = /\b(our |the |these )?(standard|normal|usual)\b/i;

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

function factMatching(facts: PublicFact[], re: RegExp): PublicFact | undefined {
  return facts.find((f) => re.test(f.fact));
}

const CLAIM_MAX_WORDS = 12;

/**
 * The offer's own words for a claim (the board shows claims in quote marks, so they must be
 * word for word): from `from` (or the clause start) to the end of the clause holding `to`,
 * trailing punctuation dropped, at most CLAIM_MAX_WORDS words. Null when `to` is not found.
 */
export function quoteOffer(sentence: string, to: RegExp, from?: RegExp): string | null {
  const hit = to.exec(sentence);
  if (!hit) return null;
  const after = hit.index + hit[0].length;
  const rest = sentence.slice(after);
  const stop = rest.search(/[,;:.!?](\s|$)/);
  const end = after + (stop < 0 ? rest.length : stop);
  let start = 0;
  const f = from ? from.exec(sentence.slice(0, after)) : null;
  if (f) start = f.index;
  else {
    const before = sentence.slice(0, hit.index);
    const cut = Math.max(before.lastIndexOf(", "), before.lastIndexOf("; "));
    if (cut >= 0) start = cut + 2;
  }
  const words = sentence.slice(start, end).trim().replace(/[,;:.!?]+$/, "").split(/\s+/);
  return words.slice(0, CLAIM_MAX_WORDS).join(" ");
}

/**
 * Deterministic manager offer check (checkManagerOffer). Always returns at least one claim.
 * Each claim is the offer's own words ("$299 onboarding fee sets up your media kit", "Our
 * standard terms: a 24-month exclusive contract"): the board shows claims in quote marks.
 */
export function demoCheckManagerOffer(input: CheckOfferInput): unknown {
  const text = input.offerText;
  const parts = sentences(text);
  const find = (re: RegExp) => parts.find((s) => re.test(s));
  const answers = latestPerClient(input.answers); // one latest answer per client, like the card
  const total = answers.length;
  const claims: OfferClaim[] = [];
  const add = (claim: string, status: OfferClaim["status"], citations: string[], reason: string) =>
    claims.push({ claim: clip(claim, 200), status, citations: citations.slice(0, MAX_CITES), reason: clip(reason, 240) });

  const noFeeFact = factMatching(input.publicFacts, /never charge|(don'?t|do not|doesn'?t|does not) charge|no upfront|without an upfront/i);
  const termsFact = factMatching(input.publicFacts, /months?.*notice|no cut of deals/i);

  // 1. upfront fee
  const feeS = find(/\bfee\b|deposit|pay (us|to join)/i);
  if (feeS) {
    const claim = quoteOffer(feeS, /\bfee\b|deposit|pay (us|to join)/i, /\$\s?\d/) ?? feeS;
    const feeA = answers.filter((a) => FEE_RE.test(a.redFlags ?? ""));
    if (noFeeFact) {
      const regret = feeA.filter((a) => a.again === "no");
      const why = regret.length
        ? `, and ${whoMid(clientCount(regret), total)} paid one and would not sign again`
        : feeA.length
          ? `, and ${whoMid(clientCount(feeA), total)} reported paying one`
          : "";
      add(claim, "contradicted", cites([noFeeFact], feeA), `Most managers don't charge an upfront fee${why}.`);
    } else {
      add(claim, "unverified", cites(feeA), "Nothing here says this manager is safe to pay. Paying a manager first is a known scam pattern.");
    }
  }

  // 2. long exclusive contract
  const lenS = find(/\d+\s*-?\s*(month|year)/i);
  const months = contractMonths(lenS);
  if (lenS && months !== null) {
    const standard = STANDARD_RE.test(lenS);
    const lockedA = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
    const claim = quoteOffer(lenS, /\d+\s*-?\s*(month|year)s?(\s+exclusive)?(\s+(contract|term|deal)s?)?/i, standard ? STANDARD_FROM_RE : undefined) ?? lenS;
    const lockedWhy = lockedA.length ? `${whoMid(clientCount(lockedA), total)} signed for longer than ${LONG_MONTHS} months or had to pay or wait to leave` : "";
    if (standard && termsFact && months > LONG_MONTHS) {
      add(claim, "contradicted", cites([termsFact], lockedA), `Common contracts run 6 to 12 months${lockedWhy ? `, and ${lockedWhy}` : ""}.`);
    } else if (months > LONG_MONTHS) {
      add(claim, "unverified", cites(lockedA), lockedWhy ? `${ucFirst(lockedWhy)}. Ask for 12 months or less.` : "Nothing confirms this is fair. Ask for 12 months or less with a notice period.");
    } else {
      add(claim, "unverified", [], "Get the length and how to leave in writing.");
    }
  }

  // 3. a cut of deals the creator finds
  const cutS = find(CUT_RE) ?? find(/deals you find|your own deals/i);
  if (cutS) {
    const standard = STANDARD_RE.test(cutS);
    const selfFound = /self\s*-?\s*found|deals (i|you|they) f(ou|i)nd|your own deals|own deals/i;
    const claim = quoteOffer(cutS, selfFound.test(cutS) ? selfFound : CUT_RE, /\d+(\.\d+)?\s*%/) ?? cutS;
    const cutA = answers.filter((a) => CUT_RE.test(a.redFlags ?? ""));
    const flagged = cutA.length ? `${whoMid(clientCount(cutA), total)} flagged this cut` : "";
    if (standard && termsFact && /no cut/i.test(termsFact.fact)) {
      add(claim, "contradicted", cites([termsFact], cutA), `Most managers take no cut of deals you find yourself${flagged ? `, and ${flagged}` : ""}.`);
    } else {
      add(
        claim,
        "unverified",
        cites(cutA),
        flagged ? `${ucFirst(flagged)}. Ask that commission apply only to deals they bring in, not deals you find yourself.` : "Ask that commission apply only to deals they bring in, not deals you find yourself.",
      );
    }
  }

  // 4. promises about results
  const promiseS = find(/first month|month one|within \d+\s*(days|weeks)|guarantee/i);
  if (promiseS) {
    const claim = quoteOffer(promiseS, /first month|month one|within \d+\s*(days|weeks)|guarantee\w*/i) ?? promiseS;
    const noDeals = answers.filter((a) => a.dealsCameIn === "no");
    if (noDeals.length) {
      // Out of the clients who answered about paid deals, like the brief and the card.
      const dealsN = answers.filter((a) => voted(a.dealsCameIn)).length;
      const reason = dealsN >= total ? `${who(noDeals.length, total)} said no paid deals came in.` : `${whoOf(noDeals.length, dealsN, total, " about paid deals")} said none came in.`;
      add(claim, "contradicted", cites(noDeals), reason);
    } else {
      add(claim, "unverified", [], "Nothing confirms it. Ask to talk to two clients first.");
    }
  }

  if (claims.length === 0) {
    const first = (parts[0] ?? text).trim().replace(/[,;:.!?]+$/, "").split(/\s+/).slice(0, CLAIM_MAX_WORDS).join(" ");
    add(first, "unverified", [], "Nothing in clients' answers settles this. Get every term in writing.");
  }
  return { claims: claims.slice(0, 10) };
}

// ------------------------------------------------------------------ referral intro

/**
 * Deterministic referral note (draftReferralIntro). Direct note when the mutual is the client.
 * The mutual is the requester's friend, so the note does not introduce the requester by name;
 * the first name signs it on its own line.
 */
export function demoDraftReferralIntro(input: ReferralIntroInput): unknown {
  const [requester, mutual, client] = distinctShortNames([input.requester.name, input.mutual.name, input.client.name]).map((n) => clip(n, 60));
  const manager = clip(input.manager.name, 100);
  const direct = input.mutual.name.trim().toLowerCase() === input.client.name.trim().toLowerCase();
  const full = direct
    ? {
        subject: "Intro to your manager?",
        body: `Hi ${client}, could you introduce me to your manager at ${manager}? I'm looking for a manager and I'd like to hear how it's going for you first. No pressure, thanks either way.\n\n${requester}`,
      }
    : {
        subject: clip(`Intro to ${client}?`, 100),
        body: `Hi ${mutual}, could you pass this to ${client}? I'm looking for a manager and heard ${client} is with ${manager}. I'd like to hear how it's going and, if ${client} is happy to, get an intro. No pressure, thanks either way.\n\n${requester}`,
      };
  if (wordCount(full.body) < INTRO_MAX_WORDS) return full;
  return {
    subject: full.subject,
    body: direct
      ? `Hi ${client}, could you introduce me to your manager at ${manager}? Thanks either way.\n\n${requester}`
      : `Hi ${mutual}, could you ask ${client} for an intro to ${manager}? Thanks either way.\n\n${requester}`,
  };
}

// ------------------------------------------------------------------ manager route intro

/**
 * Deterministic /f note for a manager check's route (draftManagerIntro): first names only, no
 * self-introduction to a friend, the requester's first name on its own line.
 */
export function demoDraftManagerIntro(input: ReferralIntroInput): unknown {
  return managerIntroTemplate(input);
}

/** The draftManagerIntro template (also the server's fallback when the call fails). */
export function managerIntroTemplate(input: ReferralIntroInput): { subject: string; body: string } {
  const [requester, mutual, client] = distinctShortNames([input.requester.name, input.mutual.name, input.client.name]).map((n) => clip(n, 60));
  const manager = clip(input.manager.name, 100);
  const direct = input.mutual.name.trim().toLowerCase() === input.client.name.trim().toLowerCase();
  const subject = direct ? "How did it go with your manager?" : clip(`Could you pass this to ${client}?`, 100);
  const body = direct
    ? `Hi ${client}, I'm deciding whether to sign with ${manager} and would like to hear how it went for you. Thanks either way.\n\n${requester}`
    : `Hi ${mutual}, could you pass this to ${client}? I'm deciding whether to sign with ${manager} and would like to hear how it went for ${client}. Thanks either way.\n\n${requester}`;
  return { subject, body };
}
