/**
 * DEMO_MODE fixtures for the manager calls. Pure and deterministic: no network, no clock.
 *
 * Unlike the Lumen fixtures (keyword templates with placeholder ids), these are built from
 * the input itself: every line is written from the actual answer/evidence/public-fact fields
 * and cites the ids it used, so any manager (Starpath, Brightline, Harbor & Vine, or one
 * added later) gets a grounded brief and offer check offline. A line is written only when a
 * record supports it (F9); notes are never mined for red flags, so "never took a cut of deals
 * I found myself" is not read as a cut.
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

/** "client" / "clients" with the count. */
function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "a", "a and b", "a, b and c". */
function list(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

function lcFirst(s: string): string {
  return /^(The|Their|Our|A|An)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** Lower-case the first letter of a label used mid-sentence ("Buyout fee..." -> "buyout fee..."). */
function midSentence(s: string): string {
  return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/** First number in a label, for ordering ("15-20%" before "30%+"). */
function firstNumber(s: string): number {
  const m = /\d+(\.\d+)?/.exec(s);
  return m ? Number(m[0]) : Number.POSITIVE_INFINITY;
}

/** "24 months" / "24-month" -> 24, "2 years" -> 24, else null. */
export function contractMonths(text: string | null | undefined): number | null {
  const m = /(\d+(?:\.\d+)?)\s*-?\s*(years?|yrs?|months?|mos?)\b/i.exec(text ?? "");
  if (!m) return null;
  const n = Number(m[1]);
  return /^y/i.test(m[2]) ? n * 12 : n;
}

const LONG_MONTHS = 12;
const FEE_RE = /up\s*-?\s*front|onboarding fee|setup fee|set-up fee|signing fee|joining fee/i;
const CUT_RE = /self\s*-?\s*found|deals (i|you|they) f(ou|i)nd|own deals|all (of )?(your |my |their )?(brand )?income|all deals/i;
const LOCKED_EXIT_RE = /buyout|no exit|pa(id|y) to (leave|get out)/i;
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

// ------------------------------------------------------------------ brief

/** Deterministic manager brief (synthesizeManagerBrief). Undefined when there is nothing to cite. */
export function demoSynthesizeManagerBrief(input: SynthesizeBriefInput): unknown {
  const answers = input.answers;
  const evidence = input.evidence;
  const items: BriefItem[] = [];
  const push = (kind: BriefItem["kind"], text: string, citations: string[]) => {
    if (citations.length > 0) items.push({ kind, text: clip(text, 300), citations });
  };

  // 1. commission to expect
  const comm = answers.filter((a) => has(a.commissionRange));
  if (comm.length) {
    const ranges = uniq(comm.map((a) => (a.commissionRange as string).trim())).sort((x, y) => firstNumber(x) - firstNumber(y));
    push("ask_for", `${count(comm.length, "client")} paid ${list(ranges)} commission. Expect the same, and get it in writing.`, cites(comm));
  }

  // 2. contract length and exit terms
  const long = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
  const fair = answers.filter((a) => !long.includes(a) && contractMonths(a.contractLength) !== null);
  if (long.length) {
    const exits = uniq(long.map((a) => a.exitTerms).filter(has).map((e) => midSentence(e.trim())));
    const longEv = evidence.filter((e) => e.type === "contract" && (contractMonths(e.detail) ?? 0) > LONG_MONTHS);
    const range = monthRange(long);
    push(
      "avoid",
      `Avoid a long lock-in: ${count(long.length, "client")} signed for ${range ? `${range} months` : "a long term"}.${exits.length ? ` How they could leave: ${exits.join("; ")}.` : ""}`,
      cites(long, longEv),
    );
  }
  if (fair.length) {
    const exits = uniq(fair.map((a) => a.exitTerms).filter(has).map((e) => midSentence(e.trim())));
    push(
      "ask_for",
      `Ask for a ${monthRange(fair)} month contract and a clear way out, like ${count(fair.length, "client")} got.${exits.length ? ` Their exit terms: ${exits.join("; ")}.` : ""}`,
      cites(fair),
    );
  }

  // 3. red flags from what clients flagged and what contracts say (never from notes)
  const feeA = answers.filter((a) => FEE_RE.test(a.redFlags ?? ""));
  const feeE = evidence.filter((e) => FEE_RE.test(e.detail));
  if (feeA.length || feeE.length) {
    const amt = amounts([...feeA.map((a) => a.redFlags ?? ""), ...feeE.map((e) => e.detail)]);
    const who = feeA.length ? `${count(feeA.length, "client")} paid` : "Contracts show";
    push("red_flag", `${who} an upfront fee${amt.length ? ` (${list(amt)})` : ""} before any deal. Do not pay a manager to sign.`, cites(feeA, feeE));
  }
  const cutA = answers.filter((a) => CUT_RE.test(a.redFlags ?? ""));
  const cutE = evidence.filter((e) => CUT_RE.test(e.detail));
  if (cutA.length || cutE.length) {
    const who = cutA.length ? `${count(cutA.length, "client")} reported` : "Contracts show";
    push("avoid", `${who} a cut of deals they found themselves. Ask that commission apply only to deals the manager brings in.`, cites(cutA, cutE));
  }

  // 4. would clients sign again, did deals come in
  const voted = answers.filter((a) => has(a.again));
  if (voted.length) {
    const yes = voted.filter((a) => a.again === "yes");
    const no = voted.filter((a) => a.again === "no");
    const dealsNo = answers.filter((a) => a.dealsCameIn === "no");
    const dealsYes = answers.filter((a) => a.dealsCameIn === "yes");
    const unsure = voted.filter((a) => a.again === "unsure");
    if (yes.length * 2 > voted.length) {
      const share = yes.length === voted.length ? `All ${voted.length} clients` : `${yes.length} of ${voted.length} clients`;
      const deals = dealsYes.length ? ` and ${dealsYes.length === yes.length ? "said" : `${dealsYes.length} said`} paid deals came in` : "";
      push("ask_for", `${share} would sign again${deals}. Ask to talk to one of them before you sign.`, cites(yes, dealsYes));
    } else if (no.length === 0) {
      push(
        "ask_for",
        `Clients are split: ${yes.length} would sign again and ${unsure.length} ${unsure.length === 1 ? "is" : "are"} unsure. Ask to talk to one of them before you sign.`,
        cites(voted),
      );
    } else {
      const lead = yes.length === 0 ? `None of the ${count(voted.length, "client")} would sign again` : `${no.length} of ${voted.length} clients would not sign again`;
      const deals = dealsNo.length ? `, and ${dealsNo.length} said no paid deals came in` : "";
      push("red_flag", `${lead}${deals}.`, cites(no, dealsNo));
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

/** Deterministic manager offer check (checkManagerOffer). Always returns at least one claim. */
export function demoCheckManagerOffer(input: CheckOfferInput): unknown {
  const text = input.offerText;
  const parts = sentences(text);
  const find = (re: RegExp) => parts.find((s) => re.test(s));
  const answers = input.answers;
  const claims: OfferClaim[] = [];
  const add = (claim: string, status: OfferClaim["status"], citations: string[], reason: string) =>
    claims.push({ claim: clip(claim, 200), status, citations: citations.slice(0, MAX_CITES), reason: clip(reason, 240) });

  const noFeeFact = factMatching(input.publicFacts, /never charge|no upfront|without an upfront/i);
  const termsFact = factMatching(input.publicFacts, /months?.*notice|no cut of deals/i);

  // 1. upfront fee
  const feeS = find(/\bfee\b|deposit|pay (us|to join)/i);
  if (feeS) {
    const amt = feeS.match(MONEY_RE)?.[0]?.replace(/\s/g, "");
    const claim = `${amt ? `A ${amt}` : "An"} upfront fee is part of signing`;
    const feeA = answers.filter((a) => FEE_RE.test(a.redFlags ?? ""));
    if (noFeeFact) {
      const regret = feeA.filter((a) => a.again === "no");
      const why = regret.length
        ? `, and ${count(regret.length, "client")} who paid one would not sign again`
        : feeA.length
          ? `, and ${count(feeA.length, "client")} reported paying one`
          : "";
      add(claim, "contradicted", cites([noFeeFact], feeA), `Good managers never charge an upfront fee${why}.`);
    } else {
      add(claim, "unverified", cites(feeA), "Nothing here says this manager is safe to pay; paying a manager first is a known scam pattern.");
    }
  }

  // 2. long exclusive contract
  const lenS = find(/\d+\s*-?\s*(month|year)/i);
  const months = contractMonths(lenS);
  if (lenS && months !== null) {
    const exclusive = /exclusive|lock/i.test(lenS);
    const standard = STANDARD_RE.test(lenS);
    const lockedA = answers.filter((a) => (contractMonths(a.contractLength) ?? 0) > LONG_MONTHS || LOCKED_EXIT_RE.test(a.exitTerms ?? ""));
    const claim = `A ${months}-month${exclusive ? " exclusive" : ""} contract${standard ? " is standard" : ""}`;
    const lockedWhy = lockedA.length ? `${count(lockedA.length, "client")} signed for over ${LONG_MONTHS} months or had to pay or wait to leave` : "";
    if (standard && termsFact && months > LONG_MONTHS) {
      add(claim, "contradicted", cites([termsFact], lockedA), `Common contracts run 6 to 12 months${lockedWhy ? `, and ${lockedWhy}` : ""}.`);
    } else if (months > LONG_MONTHS) {
      add(claim, "unverified", cites(lockedA), lockedWhy ? `${lockedWhy.charAt(0).toUpperCase()}${lockedWhy.slice(1)}. Ask for 12 months or less.` : "Nothing confirms this is fair. Ask for 12 months or less with a notice period.");
    } else {
      add(claim, "unverified", [], "Get the length and how to leave in writing.");
    }
  }

  // 3. a cut of deals the creator finds
  const cutS = find(CUT_RE) ?? find(/deals you find|your own deals/i);
  if (cutS) {
    const pct = cutS.match(/\d+(\.\d+)?\s*%/)?.[0]?.replace(/\s/g, "");
    const claim = `Takes ${pct ?? "a cut"} of all income, including deals you find yourself${STANDARD_RE.test(cutS) ? ", as is standard" : ""}`;
    const cutA = answers.filter((a) => CUT_RE.test(a.redFlags ?? ""));
    if (STANDARD_RE.test(cutS) && termsFact && /no cut/i.test(termsFact.fact)) {
      add(claim, "contradicted", cites([termsFact], cutA), `Managers usually take no cut of deals you find${cutA.length ? `, and ${count(cutA.length, "client")} flagged this cut` : ""}.`);
    } else {
      add(claim, "unverified", cites(cutA), cutA.length ? `${count(cutA.length, "client")} flagged this cut. Ask that commission apply only to deals they bring in.` : "Ask that commission apply only to deals they bring in.");
    }
  }

  // 4. promises about results
  const promiseS = find(/first month|month one|within \d+\s*(days|weeks)|guarantee/i);
  if (promiseS) {
    const noDeals = answers.filter((a) => a.dealsCameIn === "no");
    if (noDeals.length) {
      add("Most creators land a paid deal soon after signing", "contradicted", cites(noDeals), `${count(noDeals.length, "client")} said no paid deals came in.`);
    } else {
      add("Most creators land a paid deal soon after signing", "unverified", [], "Nothing confirms it. Ask to talk to two clients first.");
    }
  }

  if (claims.length === 0) {
    add("The terms in this offer", "unverified", [], "Nothing in clients' answers settles this. Get every term in writing.");
  }
  return { claims: claims.slice(0, 10) };
}

// ------------------------------------------------------------------ referral intro

/** Deterministic referral note (draftReferralIntro). Direct note when the mutual is the client. */
export function demoDraftReferralIntro(input: ReferralIntroInput): unknown {
  const [requester, mutual, client] = distinctShortNames([input.requester.name, input.mutual.name, input.client.name]).map((n) => clip(n, 60));
  const manager = clip(input.manager.name, 100);
  const direct = input.mutual.name.trim().toLowerCase() === input.client.name.trim().toLowerCase();
  const full = direct
    ? {
        subject: "Intro to your manager?",
        body: `Hi ${client}, could you introduce me to your manager at ${manager}? I'm ${requester}, a creator looking for a manager, and I'd love to hear how it has gone for you first. No pressure at all, thanks either way. ${requester}`,
      }
    : {
        subject: clip(`Intro to ${client}?`, 100),
        body: `Hi ${mutual}, could you pass this to ${client}? I'm ${requester}, a creator looking for a manager, and ${client} works with ${manager}. I'd love to hear how it has gone and, if ${client} is happy to, get an intro to the manager there. No pressure at all, thanks either way. ${requester}`,
      };
  if (wordCount(full.body) < INTRO_MAX_WORDS) return full;
  return {
    subject: full.subject,
    body: direct
      ? `Hi ${client}, could you introduce me to your manager at ${manager}? Thanks either way. ${requester}`
      : `Hi ${mutual}, could you ask ${client} for an intro to ${manager}? Thanks either way. ${requester}`,
  };
}

