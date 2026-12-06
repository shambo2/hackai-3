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

/** who() mid-sentence ("all 3 clients", "two of the 3 clients", "the client"). */
function whoMid(k: number, total: number): string {
  const w = who(k, total);
  return w.charAt(0).toLowerCase() + w.slice(1);
}

/** Each client's latest non-empty value of a field (answers arrive ordered oldest first). */
function latestByClient<T>(rows: AnswerForLlm[], pick: (a: AnswerForLlm) => T | null | undefined): Map<string, { value: T; id: string }> {
  const out = new Map<string, { value: T; id: string }>();
  for (const a of rows) {
    const v = pick(a);
    if (v !== null && v !== undefined && v !== "") out.set(clientKey(a), { value: v, id: a.id });
  }
  return out;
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

/** The cut to ask for: 20%, or less (to a whole 5) when every client here paid less. */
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
  return uniq(texts.flatMap((t) => t.match(MONEY_RE) ?? []).map((m) => m.replace(/\s/g, "")));
}

/** Months as "6-12" or "24". */
function monthRange(rows: AnswerForLlm[]): string {
  const ms = rows.map((a) => contractMonths(a.contractLength)).filter((m): m is number => m !== null);
  if (ms.length === 0) return "";
  const lo = Math.min(...ms);
  const hi = Math.max(...ms);
  return lo === hi ? `${hi}` : `${lo}-${hi}`;
}

/** How clients could leave, as one plain sentence ("Two of the 3 clients had to pay to leave early, and one could not leave early."). */
function exitSentence(rows: AnswerForLlm[], total: number): string {
  const paid = clientCount(rows.filter((a) => PAID_EXIT_RE.test(a.exitTerms ?? "")));
  const stuck = clientCount(rows.filter((a) => NO_EXIT_RE.test(a.exitTerms ?? "") && !PAID_EXIT_RE.test(a.exitTerms ?? "")));
  if (paid && stuck) return ` ${who(paid, total)} had to pay to leave early, and ${numberWord(stuck)} could not leave early.`;
  if (paid) return ` ${who(paid, total)} had to pay to leave early.`;
  if (stuck) return ` ${who(stuck, total)} could not leave early.`;
  return "";
}

// ------------------------------------------------------------------ brief

/** Deterministic manager brief (synthesizeManagerBrief). Undefined when there is nothing to cite. */
export function demoSynthesizeManagerBrief(input: SynthesizeBriefInput): unknown {
  const answers = input.answers;
  const evidence = input.evidence;
  const total = clientCount(answers);
  const items: BriefItem[] = [];
  const push = (kind: BriefItem["kind"], text: string, citations: string[]) => {
    if (citations.length > 0) items.push({ kind, text: clip(text, 300), citations });
  };

  // 1. the commission to ask for, from what clients paid
  const comm = answers.filter((a) => has(a.commissionRange) && commissionBand(a.commissionRange as string));
  if (comm.length) {
    const bands = comm.map((a) => commissionBand(a.commissionRange as string) as Band);
    const his = bands.map((b) => b.hi);
    // Cap at FAIR_CUT; below it, the top of what clients paid rounded up to a whole 5 ("15-19%" -> 20%).
    const ask = his.some((h) => h === null || h > FAIR_CUT) ? FAIR_CUT : Math.min(FAIR_CUT, Math.ceil(Math.max(...(his as number[])) / 5) * 5);
    push("ask_for", `Ask for ${ask}% or less, in writing. ${who(clientCount(comm), total)} paid ${paidPhrase(bands)}.`, cites(comm));
  }

  // 2. contract length and exit terms
  const long = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
  const fair = answers.filter((a) => !long.includes(a) && contractMonths(a.contractLength) !== null);
  if (long.length) {
    const longEv = evidence.filter((e) => e.type === "contract" && (contractMonths(e.detail) ?? 0) > LONG_MONTHS);
    const range = monthRange(long);
    const signed = range ? ` ${who(clientCount(long), total)} signed for ${range} months.` : "";
    push("avoid", `Avoid a long lock-in.${signed}${exitSentence(long, total)}`, cites(long, longEv));
  }
  if (fair.length) {
    const days = uniq(fair.map((a) => NOTICE_RE.exec(a.exitTerms ?? "")?.[1]).filter(has));
    const noticed = fair.some((a) => NOTICE_RE.test(a.exitTerms ?? ""));
    const leave = days.length === 1 ? `you can leave on ${days[0]} days notice` : noticed ? "you can leave with notice" : "with a clear way to leave";
    const range = monthRange(fair);
    push("ask_for", `Ask for a contract of ${range} months ${leave}, like ${whoMid(clientCount(fair), total)} got.`, cites(fair));
  }

  // 3. red flags from what clients flagged and what contracts say (never from notes)
  const feeA = answers.filter((a) => FEE_RE.test(a.redFlags ?? ""));
  const feeE = evidence.filter((e) => FEE_RE.test(e.detail));
  if (feeA.length || feeE.length) {
    const amt = amounts([...feeA.map((a) => a.redFlags ?? ""), ...feeE.map((e) => e.detail)]);
    const lead = feeA.length ? `${who(clientCount(feeA), total)} paid` : "Contracts show";
    push("red_flag", `${lead} an upfront fee${amt.length ? ` (${list(amt)})` : ""} before any deal. Do not pay a manager to sign.`, cites(feeA, feeE));
  }
  const cutA = answers.filter((a) => CUT_RE.test(a.redFlags ?? ""));
  const cutE = evidence.filter((e) => CUT_RE.test(e.detail));
  if (cutA.length || cutE.length) {
    const lead = cutA.length ? `${who(clientCount(cutA), total)} reported` : "Contracts show";
    push("avoid", `${lead} a cut of deals they found themselves. Ask that commission apply only to deals the manager brings in.`, cites(cutA, cutE));
  }

  // 4. would clients sign again, did deals come in (each client's latest answer)
  const votes = latestByClient(answers, (a) => a.again);
  if (votes.size) {
    const all = [...votes.values()];
    const yes = all.filter((v) => v.value === "yes");
    const no = all.filter((v) => v.value === "no");
    const unsure = all.filter((v) => v.value === "unsure");
    const deals = [...latestByClient(answers, (a) => a.dealsCameIn).values()];
    const dealsYes = deals.filter((v) => v.value === "yes");
    const dealsNo = deals.filter((v) => v.value === "no");
    if (yes.length * 2 > all.length) {
      const dealsText = dealsYes.length ? ` and ${dealsYes.length === yes.length ? "said" : `${numberWord(dealsYes.length)} said`} paid deals came in` : "";
      push("ask_for", `${who(yes.length, total)} would sign again${dealsText}. Ask to talk to one of them before you sign.`, cites(yes, dealsYes));
    } else if (no.length === 0) {
      push(
        "ask_for",
        `Clients are split: ${numberWord(yes.length)} would sign again and ${numberWord(unsure.length)} ${unsure.length === 1 ? "is" : "are"} unsure. Ask to talk to one of them before you sign.`,
        cites(all),
      );
    } else {
      const lead = yes.length === 0 ? (total <= 1 ? "The client would not sign again" : `None of the ${total} clients would sign again`) : `${who(no.length, total)} would not sign again`;
      const dealsText = dealsNo.length ? `, and ${numberWord(dealsNo.length)} said no paid deals came in` : "";
      push("red_flag", `${lead}${dealsText}.`, cites(no, dealsNo));
    }
  }

  // 5. contact
  const withContact = answers.find((a) => has(a.contact));
  if (withContact) {
    push("contact", `A client says to go to ${lcFirst((withContact.contact as string).trim())}.`, [withContact.id]);
  } else {
    const email = evidence.find((e) => /[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(e.detail));
    const addr = email?.detail.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0];
    if (email && addr) push("contact", `Clients dealt with ${addr}. Use that address, not a DM, to check anything they send you.`, [email.id]);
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

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

function factMatching(facts: PublicFact[], re: RegExp): PublicFact | undefined {
  return facts.find((f) => re.test(f.fact));
}

/**
 * Deterministic manager offer check (checkManagerOffer). Always returns at least one claim.
 * Each claim opens with its topic ("$299 upfront fee", "24-month exclusive contract",
 * "Self-found deals", "Paid deal"): the board shows a claim's first words as its tag.
 */
export function demoCheckManagerOffer(input: CheckOfferInput): unknown {
  const text = input.offerText;
  const parts = sentences(text);
  const find = (re: RegExp) => parts.find((s) => re.test(s));
  const answers = input.answers;
  const total = clientCount(answers);
  const claims: OfferClaim[] = [];
  const add = (claim: string, status: OfferClaim["status"], citations: string[], reason: string) =>
    claims.push({ claim: clip(claim, 200), status, citations: citations.slice(0, MAX_CITES), reason: clip(reason, 240) });

  const noFeeFact = factMatching(input.publicFacts, /never charge|(don'?t|do not|doesn'?t|does not) charge|no upfront|without an upfront/i);
  const termsFact = factMatching(input.publicFacts, /months?.*notice|no cut of deals/i);

  // 1. upfront fee
  const feeS = find(/\bfee\b|deposit|pay (us|to join)/i);
  if (feeS) {
    const amt = feeS.match(MONEY_RE)?.[0]?.replace(/\s/g, "");
    const claim = amt ? `${amt} upfront fee to sign` : "Upfront fee to sign";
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
    const exclusive = /exclusive|lock/i.test(lenS);
    const standard = STANDARD_RE.test(lenS);
    const lockedA = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
    const claim = `${months}-month${exclusive ? " exclusive" : ""} contract${standard ? " is standard" : ""}`;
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
    const pct = cutS.match(/\d+(\.\d+)?\s*%/)?.[0]?.replace(/\s/g, "");
    const standard = STANDARD_RE.test(cutS);
    const claim = `Self-found deals also cost ${pct ?? "a cut"} (deals you find yourself)${standard ? ", called standard" : ""}`;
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
    const noDeals = [...latestByClient(answers, (a) => a.dealsCameIn).values()].filter((v) => v.value === "no");
    if (noDeals.length) {
      add("Paid deal in your first month", "contradicted", cites(noDeals), `${who(noDeals.length, total)} said no paid deals came in.`);
    } else {
      add("Paid deal in your first month", "unverified", [], "Nothing confirms it. Ask to talk to two clients first.");
    }
  }

  if (claims.length === 0) {
    add("Offer terms not checked", "unverified", [], "Nothing in clients' answers settles this. Get every term in writing.");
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
