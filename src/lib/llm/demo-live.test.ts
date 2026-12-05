/**
 * DEMO_MODE robustness for the live insider answer (Judge B): whatever she taps, the brief
 * and offer check are filled from her actual answer, cite her live answer id, and survive
 * the deterministic grounding check. No network.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/connection";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { insertAnswer, insertCheck, insertRoute, listCitableIdsForCheck } from "@/lib/db/queries";
import { groundBrief } from "@/lib/graph";
import { buildCheckOfferInput, buildDraftIntroInput, buildSynthesisInput } from "@/lib/server/synthesis-input";
import { checkOffer, draftIntro, synthesizeBrief } from "./calls";
import { distinctShortNames, shortName } from "./demo";
import designQuestionsFx from "./demo-fixtures/designQuestions.json";
import { DEMO_IDS, DEMO_OFFER_TEXT, DEMO_UNSOURCED_ID } from "./demo-ids";
import { resetLlmRuntime } from "./engine";
import { INTRO_MAX_WORDS, wordCount, type AnswerForLlm, type BriefItem, type Again } from "./schemas";
import { mockTransport, setupRuntime } from "./test-helpers";
import { REHEARSED_ANSWER_VARIANTS } from "./warm";

const QUESTIONS = designQuestionsFx.entries[0].output.questions;
const options = (field: string) => QUESTIONS.find((q) => q.field === field)?.options ?? [];
const RATES = options("rate_range");
const DAYS = options("days_to_pay");
const CONTACTS = options("contact");
const AGAINS = options("again") as Again[];
const FLAGS = options("red_flags");

let db: Db;
let cleanup: () => void;
let transport: ReturnType<typeof mockTransport>;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  transport = mockTransport([new Error("network must not be used in DEMO_MODE")]);
  setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } });
});

afterEach(() => {
  expect(transport.requests).toHaveLength(0);
  resetLlmRuntime();
  cleanup();
});

function newCheck(offerText: string | null = null): string {
  return insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal", offerText }).id;
}

function routeToJudgeB(checkId: string): string {
  return insertRoute(db, {
    checkId,
    insiderId: SEED_IDS.judgeB,
    path: [SEED_IDS.requester, SEED_IDS.judgeA, SEED_IDS.judgeB],
    score: 0.9,
    status: "answered",
  }).id;
}

function contactLine(items: BriefItem[]): BriefItem {
  const c = items.find((i) => i.kind === "contact");
  expect(c).toBeDefined();
  return c as BriefItem;
}

/**
 * Grounding removes exactly the one deliberately unsourced line (cites DEMO_UNSOURCED_ID,
 * the "$500 bonus" claim) as an unknown source, and keeps every other line.
 */
function expectOnlyUnsourcedDropped(items: BriefItem[], citable: Set<string>) {
  expect(citable.has(DEMO_UNSOURCED_ID)).toBe(false);
  const { kept, dropped } = groundBrief(items, citable);
  expect(dropped).toHaveLength(1);
  expect(dropped[0]).toMatchObject({ reason: "unknown_citation", unknownIds: [DEMO_UNSOURCED_ID] });
  expect(dropped[0].item.text).toMatch(/\$500 bonus/);
  expect(kept).toEqual(items.filter((i) => !i.citations.includes(DEMO_UNSOURCED_ID)));
}

/** Checks one brief against the live answer the judge gave. */
function expectBriefFollowsAnswer(items: BriefItem[], live: AnswerForLlm, citable: Set<string>) {
  expectOnlyUnsourcedDropped(items, citable);
  for (const i of items) expect(i.citations.length).toBeGreaterThan(0);
  expect(items.some((i) => i.citations.includes(live.id))).toBe(true);
  if (live.id !== DEMO_IDS.answers.judgeB) {
    expect(items.flatMap((i) => i.citations)).not.toContain(DEMO_IDS.answers.judgeB);
  }

  // The 97-days conflict line is always there and cites both sides.
  const conflict = items.find((i) => i.kind === "red_flag");
  expect(conflict?.text).toMatch(/97 days late/);
  expect(conflict?.citations).toEqual(expect.arrayContaining([live.id, DEMO_IDS.answers.seedLate]));

  // Again: never claim she'd work with them again unless she said so.
  if (live.again === "yes") expect(conflict?.text).toMatch(/would work with Lumen again/);
  if (live.again === "no") expect(conflict?.text).toMatch(/would not work with Lumen again/);
  if (live.again === "unsure") expect(conflict?.text).toMatch(/unsure/);

  // Contact line follows her tap.
  const contact = contactLine(items);
  expect(contact.citations).toContain(live.id);
  const c = String(live.contact).toLowerCase();
  if (c.startsWith("dana")) expect(contact.text).toMatch(/Ask for Dana/);
  else expect(contact.text).not.toMatch(/Ask for Dana/);
  if (c === "glow agency") expect(contact.text).toMatch(/go through Glow Agency/);
  if (c.includes("affiliate")) expect(contact.text).toMatch(/affiliate platform/);
  if (c === "not sure") expect(contact.text).toMatch(/not sure/);

  // Her rate and days appear verbatim when she gave them.
  const all = items.map((i) => i.text).join("\n");
  if (live.rateRange && live.rateRange !== "$1,500-$2,000") expect(all).toContain(live.rateRange);
  if (typeof live.daysToPay === "string") expect(all.toLowerCase()).toContain(live.daysToPay.toLowerCase());

  // Her red flags appear only when she flagged something.
  const flagLines = items.filter((i) => i.kind === "red_flag" && i !== conflict);
  expect(flagLines).toHaveLength(live.redFlags && live.redFlags !== "None" ? 1 : 0);

  expect(items.some((i) => (i.kind as string) === "opener")).toBe(false);
  for (const i of items) expect(i.text).not.toMatch(/\{\{|\}\}/);
}

describe("DEMO_MODE brief: every designQuestions option combination", () => {
  it("contact x again through the real DB path (insert answer -> buildSynthesisInput -> grounding)", async () => {
    for (const contact of CONTACTS) {
      for (const again of AGAINS) {
        resetAndSeed(db);
        const checkId = newCheck();
        const routeId = routeToJudgeB(checkId);
        const liveId = insertAnswer(db, {
          routeId,
          rateRange: "$1,500-$2,000",
          daysToPayLabel: "46-75 days (net-60)",
          contact,
          again,
          redFlags: "None",
        }).id;
        const input = buildSynthesisInput(db, checkId);
        expect(input).not.toBeNull();
        const { answers, evidence, context } = input as NonNullable<typeof input>;
        expect(context.liveAnswerIds).toEqual([liveId]);
        const items = await synthesizeBrief(answers, evidence, context);
        const live = answers.find((a) => a.id === liveId) as AnswerForLlm;
        expectBriefFollowsAnswer(items, live, listCitableIdsForCheck(db, checkId));
      }
    }
  });

  it("all rate x days x contact x again x red-flag taps, with and without explicit live flags", async () => {
    const checkId = newCheck();
    const base = buildSynthesisInput(db, checkId);
    const { answers: seeded, evidence } = base as NonNullable<typeof base>;
    expect(seeded.every((a) => a.live === false)).toBe(true);
    const liveId = "ans_live_combo";
    const citable = new Set([...listCitableIdsForCheck(db, checkId), liveId]);
    const strip = (a: AnswerForLlm): AnswerForLlm => {
      const { live: _l, ...rest } = a;
      void _l;
      return rest;
    };
    let runs = 0;
    for (const rateRange of RATES)
      for (const daysToPay of DAYS)
        for (const contact of CONTACTS)
          for (const again of AGAINS)
            for (const redFlags of FLAGS) {
              const live: AnswerForLlm = { id: liveId, insiderName: "Judge B", rateRange, daysToPay, contact, again, redFlags, note: null, live: true };
              const explicit = await synthesizeBrief([...seeded, live], evidence, {
                brand: "Lumen Skincare",
                mutualName: "Judge A",
                liveAnswerIds: [liveId],
              });
              expectBriefFollowsAnswer(explicit, live, citable);
              // No flags at all (older callers): resolved as the newest unclaimed answer.
              const implicit = await synthesizeBrief([...seeded, live].map(strip), evidence, {
                brand: "Lumen Skincare",
                mutualName: "Judge A",
              });
              expectBriefFollowsAnswer(implicit, live, citable);
              runs++;
            }
    expect(runs).toBe(RATES.length * DAYS.length * CONTACTS.length * AGAINS.length * FLAGS.length);
  });

  it("numeric days and a missing again still produce a grounded brief", async () => {
    const checkId = newCheck();
    const { answers, evidence } = buildSynthesisInput(db, checkId) as NonNullable<ReturnType<typeof buildSynthesisInput>>;
    const live: AnswerForLlm = { id: "ans_live_num", daysToPay: 60, contact: null, again: null, live: true };
    const items = await synthesizeBrief([...answers, live], evidence, { mutualName: "Judge A", liveAnswerIds: [live.id] });
    expectOnlyUnsourcedDropped(items, new Set([...listCitableIdsForCheck(db, checkId), live.id]));
    expect(items.find((i) => i.kind === "red_flag")?.text).toContain("in 60 days");
    // No contact tap: point at the email thread, never claim she was unsure.
    expect(contactLine(items).text).toMatch(/past email thread/);
    expect(contactLine(items).text).not.toMatch(/not sure/);
    expect(contactLine(items).citations).toEqual([DEMO_IDS.evidence.lumenEmail]);
  });

  it("partial /a answers (no again; rate+contact; rate only) via submitAnswer's storage: grounded, nothing invented", async () => {
    for (const [variant, tap] of Object.entries(REHEARSED_ANSWER_VARIANTS)) {
      resetAndSeed(db);
      const checkId = newCheck();
      const routeId = routeToJudgeB(checkId);
      const liveId = insertAnswer(db, { ...tap, routeId }).id;
      const input = buildSynthesisInput(db, checkId) as NonNullable<ReturnType<typeof buildSynthesisInput>>;
      const live = input.answers.find((a) => a.id === liveId) as AnswerForLlm;
      if (variant !== "full") expect(live.again ?? null).toBeNull();
      const items = await synthesizeBrief(input.answers, input.evidence, input.context);
      expectOnlyUnsourcedDropped(items, listCitableIdsForCheck(db, checkId));
      const text = items.map((i) => i.text).join("\n");
      for (const i of items) expect(i.text).not.toMatch(/\{\{|\}\}|undefined|null/);

      // Her rate line always cites her answer.
      const rate = items.find((i) => i.kind === "ask_for" && /\$1,800; Lumen paid that on a recent invoice for 1 reel \+ 3 stories/.test(i.text));
      expect(rate?.citations).toContain(liveId);

      // The 97-days conflict is always there; with no `again` it never says she would (not) work with them again.
      const conflict = items.find((i) => i.kind === "red_flag");
      expect(conflict?.text).toMatch(/97 days late/);
      expect(conflict?.citations).toContain(DEMO_IDS.answers.seedLate);
      if (live.again == null) expect(conflict?.text).not.toMatch(/work with Lumen again|unsure/);

      const contact = contactLine(items);
      if (live.contact) {
        expect(contact.text).toMatch(/Ask for Dana/);
        expect(contact.citations).toContain(liveId);
      } else {
        expect(contact.text).toMatch(/past email thread/);
        expect(contact.citations).not.toContain(liveId);
      }
      // Lines citing her answer only when they use something she said.
      if (!live.daysToPay) expect(items.find((i) => /net-30 or 50% upfront/.test(i.text))?.citations).not.toContain(liveId);
      // No opener line (synthesizeBrief@3): the brief does not name the mutual.
      expect(text).not.toContain("Judge A");

      const offer = buildCheckOfferInput(db, checkId, { offerText: DEMO_OFFER_TEXT }) as NonNullable<ReturnType<typeof buildCheckOfferInput>>;
      const claims = await checkOffer(offer.offerText, offer.answers, offer.publicFacts);
      for (const c of claims) expect(c.reason).not.toMatch(/\{\{|\}\}/);
      expect(claims.find((c) => c.claim.startsWith("Dana"))?.citations.includes(liveId)).toBe(Boolean(live.contact));
    }
  });
});

describe("DEMO_MODE live answer resolution", () => {
  const seedOk: AnswerForLlm = { id: DEMO_IDS.answers.seedOk, rateRange: "$1,500-$2,000 per reel", again: "yes", live: false };
  const seedLate: AnswerForLlm = { id: DEMO_IDS.answers.seedLate, note: "Agency paid 97 days late", again: "no", live: false };

  it("an explicit live flag beats a keyword match on an older answer", async () => {
    const decoy: AnswerForLlm = { id: "ans_old_dana", contact: "Dana, brand partnerships", again: "yes", live: false };
    const live: AnswerForLlm = { id: "ans_new", contact: "Glow Agency", again: "no", live: true };
    const items = await synthesizeBrief([seedOk, seedLate, decoy, live], [], { brand: "Lumen Skincare" });
    const cited = items.flatMap((i) => i.citations);
    expect(cited).toContain("ans_new");
    expect(cited).not.toContain("ans_old_dana");
    expect(contactLine(items).text).toMatch(/Glow Agency/);
  });

  it("context.liveAnswerIds alone is enough", async () => {
    const live: AnswerForLlm = { id: "ans_ctx", contact: "Affiliate platform", again: "unsure" };
    const items = await synthesizeBrief([seedOk, seedLate, live], [], { brand: "Lumen Skincare", liveAnswerIds: ["ans_ctx"] });
    expect(contactLine(items).citations).toContain("ans_ctx");
    expect(contactLine(items).text).toMatch(/affiliate/);
  });

  it("explicit empty liveAnswerIds: no guessing, live lines keep the placeholder (grounding drops them)", async () => {
    const other: AnswerForLlm = { id: "ans_someone", contact: "Dana", again: "yes" };
    const items = await synthesizeBrief([seedOk, seedLate, other], [], { brand: "Lumen Skincare", liveAnswerIds: [] });
    const cited = items.flatMap((i) => i.citations);
    expect(cited).toContain(DEMO_IDS.answers.judgeB);
    expect(cited).not.toContain("ans_someone");
  });

  it("no flags: the newest unclaimed answer is the live one", async () => {
    const older: AnswerForLlm = { id: "ans_a", contact: "Not sure", again: "yes" };
    const newest: AnswerForLlm = { id: "ans_b", contact: "Glow Agency", again: "no" };
    const unflagged = [seedOk, seedLate].map(({ live: _l, ...rest }) => (void _l, rest));
    const items = await synthesizeBrief([...unflagged, older, newest], [], { brand: "Lumen Skincare" });
    expect(contactLine(items).citations).toEqual(["ans_b"]);
  });
});

describe("DEMO_MODE checkOffer follows the live answer", () => {
  it("every contact x again x rate x days tap: citations are real ids, Dana only when she named Dana", async () => {
    const checkId = newCheck(DEMO_OFFER_TEXT);
    const base = buildCheckOfferInput(db, checkId);
    expect(base).not.toBeNull();
    const { offerText, answers, publicFacts } = base as NonNullable<typeof base>;
    const liveId = "ans_live_offer";
    const known = new Set([...answers.map((a) => a.id), ...publicFacts.map((f) => f.id), liveId]);
    for (const rateRange of RATES)
      for (const daysToPay of DAYS)
        for (const contact of CONTACTS)
          for (const again of AGAINS) {
            const live: AnswerForLlm = { id: liveId, rateRange, daysToPay, contact, again, live: true };
            const claims = await checkOffer(offerText, [...answers, live], publicFacts);
            for (const c of claims) for (const id of c.citations) expect(known).toContain(id);
            expect(claims.filter((c) => c.status === "contradicted")).toHaveLength(2);
            expect(claims.find((c) => c.claim.includes("net-15"))?.status).toBe("unverified");
            const approval = claims.find((c) => c.claim.startsWith("Dana"));
            expect(approval?.citations.includes(liveId)).toBe(contact.startsWith("Dana"));
            const rate = claims.find((c) => c.claim.includes("$2,500"));
            expect(rate?.citations).toContain(liveId);
            if (rateRange !== "$1,500-$2,000") expect(rate?.reason).toContain(rateRange);
            const terms = claims.find((c) => c.claim.includes("net-15"));
            expect(terms?.reason.toLowerCase()).toContain(daysToPay.toLowerCase());
            for (const c of claims) expect(c.reason).not.toMatch(/\{\{|\}\}/);
          }
  });
});

describe("DEMO_MODE draftIntro names", () => {
  it("keeps titled or initialed names whole (Judge A / Judge B), shortens normal ones", async () => {
    const checkId = newCheck();
    const routeId = routeToJudgeB(checkId);
    const input = buildDraftIntroInput(db, routeId);
    expect(input).not.toBeNull();
    const { requester, mutual, insider, goal } = input as NonNullable<typeof input>;
    const intro = await draftIntro(requester, mutual, insider, goal);
    expect(intro.body).toContain("Hi Judge A,");
    expect(intro.body).toContain("forward this to Judge B?");
    expect(intro.subject).toContain("Judge B");
    expect(wordCount(intro.body)).toBeLessThan(INTRO_MAX_WORDS);

    const plain = await draftIntro({ name: "Sam Rivera" }, { name: "Ana Ruiz" }, { name: "Lee Park" }, "paid reel deal with Lumen Skincare");
    expect(plain.body).toMatch(/^Hi Ana, could you forward this to Lee\?/);
  });

  it("name helpers: titles, initials and collisions", () => {
    expect(shortName("Judge A")).toBe("Judge A");
    expect(shortName("Dr. Lee")).toBe("Dr. Lee");
    expect(shortName("Sam Rivera")).toBe("Sam");
    expect(shortName("Ana B.")).toBe("Ana B.");
    expect(distinctShortNames(["Sam Rivera", "Sam Lee", "Ana Ruiz"])).toEqual(["Sam Rivera", "Sam Lee", "Ana"]);
  });

  it("very long names fall back to the short body, still under the word limit and naming the mutual", async () => {
    // A title keeps the whole name, so all three names stay 13 words long.
    const long = (s: string) => ["Dr", ...Array.from({ length: 12 }, (_, i) => `${s}${i}`)].join(" ");
    const intro = await draftIntro({ name: long("Req") }, { name: long("Mut") }, { name: long("Ins") }, "paid reel deal with Lumen Skincare");
    expect(wordCount(intro.body)).toBeLessThan(INTRO_MAX_WORDS);
    expect(intro.body).toContain("Mut0");
  });
});
