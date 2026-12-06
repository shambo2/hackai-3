/**
 * cite-support: code links a brief line to every answer that states the same figure.
 * Pure helper tests plus the wired synthesizeBrief path (cache, DEMO_MODE, live). No network.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { CitationSource } from "@/lib/api/contracts";
import { indexSources } from "@/lib/client/citations";
import { synthesizeBrief } from "./calls";
import { attachMatchingAnswers, MAX_CITATIONS } from "./cite-support";
import { configureLlm, resetLlmRuntime } from "./engine";
import { judgeAliases } from "./aliases";
import { BriefOutputSchema, type AnswerForLlm, type BriefItem } from "./schemas";
import { mockTransport, setupRuntime } from "./test-helpers";
import { buildRehearsedInputs } from "./warm";

const seedOk: AnswerForLlm = {
  id: "ans_seed_ok",
  insiderName: "Amara Nwosu",
  rateRange: "$1,500-$2,000 per reel",
  daysToPay: 42,
  note: "Booked direct with Lumen. Clear brief, paid in 42 days (net-45).",
  live: false,
};
const seedLate: AnswerForLlm = {
  id: "ans_seed_late",
  insiderName: "Tessa Okafor",
  rateRange: "$900-$1,100 per post",
  daysToPay: 97,
  redFlags: "Late payment through the agency",
  live: false,
};
const judgeB: AnswerForLlm = { id: "ans_judgeB", insiderName: "Judge B", rateRange: "$1,500-$2,000", daysToPay: null, live: true };
const ANSWERS = [seedOk, seedLate, judgeB];

/** synthesizeBrief@3 output cached for the rehearsed rate-only tap (key prefix 01153f1c0d). */
const CACHED_RATE_ONLY: BriefItem[] = [
  {
    kind: "ask_for",
    text: "Ask for $1,500–$2,000 for one reel. Lumen paid $1,500 for a standalone reel.",
    citations: ["ans_seed_ok", "ev_03"],
  },
  {
    kind: "ask_for",
    text: "If Lumen wants stories too, price them into the package. Use the $1,800 invoice for one reel and three stories as a benchmark.",
    citations: ["ev_lumen_invoice_1"],
  },
  {
    kind: "contact",
    text: "Contact Lumen’s brand partnerships team directly at dana@lumenskincare.example.",
    citations: ["ans_seed_ok", "ev_lumen_email_1"],
  },
  {
    kind: "ask_for",
    text: "Ask for net-45 in writing. Lumen has agreed to net-45 on a direct deal, though another direct deal was net-60.",
    citations: ["ans_seed_ok", "ev_lumen_invoice_1"],
  },
  {
    kind: "red_flag",
    text: "Watch for different payment outcomes: Lumen paid a direct invoice on time at net-60, while Glow Agency took 97 days and paid only after three reminders.",
    citations: ["ev_lumen_invoice_1", "ev_glow_invoice_1"],
  },
];

const line = (text: string, citations: string[] = ["ev_x"]): BriefItem => ({ kind: "ask_for", text, citations });

describe("attachMatchingAnswers", () => {
  it("links the cached rate-only brief to Judge B's band and Tessa's 97 days", () => {
    const out = attachMatchingAnswers(CACHED_RATE_ONLY, ANSWERS, ["ans_judgeB"]);
    expect(out.map((i) => i.citations)).toEqual([
      ["ans_judgeB", "ans_seed_ok", "ev_03"],
      ["ev_lumen_invoice_1"],
      ["ans_seed_ok", "ev_lumen_email_1"],
      ["ans_seed_ok", "ev_lumen_invoice_1"],
      ["ev_lumen_invoice_1", "ev_glow_invoice_1", "ans_seed_late"],
    ]);
    expect(out.map((i) => i.text)).toEqual(CACHED_RATE_ONLY.map((i) => i.text));
    expect(BriefOutputSchema.safeParse({ items: out }).success).toBe(true);
  });

  it("puts Judge B's answer first in the Sources list (real numbering)", () => {
    const out = attachMatchingAnswers(CACHED_RATE_ONLY, ANSWERS, ["ans_judgeB"]);
    const kindOf = (id: string): CitationSource["kind"] => (id.startsWith("ans_") ? "answer" : "invoice");
    const idx = indexSources(out.map((i) => ({ citations: i.citations.map((id) => ({ id, kind: kindOf(id) })) })));
    expect(idx.sources[0].id).toBe("ans_judgeB");
    expect(ANSWERS.find((a) => a.id === idx.sources[0].id)?.insiderName).toBe("Judge B");
    expect(idx.numberOf.get("ans_judgeB")).toBe(1);
    expect(idx.sources.map((s) => s.id)).toContain("ans_seed_late");
  });

  it("uses answers[].live when no live id list is given", () => {
    const out = attachMatchingAnswers([CACHED_RATE_ONLY[0]], ANSWERS);
    expect(out[0].citations).toEqual(["ans_judgeB", "ans_seed_ok", "ev_03"]);
  });

  it.each([
    "$1,500-$2,000",
    "$1,500 - $2,000",
    "$1,500–$2,000",
    "$1,500 — $2,000",
    "$1,500-2,000",
    "$1500-$2000",
  ])("matches the band written as %s", (band) => {
    const out = attachMatchingAnswers([line(`Ask for ${band} per reel.`)], [judgeB], ["ans_judgeB"]);
    expect(out[0].citations).toEqual(["ans_judgeB", "ev_x"]);
  });

  it("matches '97-day' and '97 days'", () => {
    for (const text of ["A 97-day wait through the agency.", "The agency paid in 97 days."]) {
      expect(attachMatchingAnswers([line(text)], [seedLate])[0].citations).toEqual(["ev_x", "ans_seed_late"]);
    }
  });

  it("makes no false matches", () => {
    const texts = [
      "Ask for net-45 in writing.", // seedOk is 42 days; net-45 is not "45 days" either
      "Lumen paid $1,500 for a standalone reel.", // a single amount is not a band
      "Ask for $1,500-$2,500.", // different band
      "It took 197 days.", // not 97
      "Paid in 4.97 days.",
      "Ask for $11,500-$2,000.",
    ];
    for (const text of texts) {
      expect(attachMatchingAnswers([line(text)], ANSWERS, ["ans_judgeB"])[0].citations).toEqual(["ev_x"]);
    }
    const net45: AnswerForLlm = { id: "ans_45", daysToPay: 45 };
    expect(attachMatchingAnswers([line("Ask for net-45.")], [net45])[0].citations).toEqual(["ev_x"]);
  });

  it("ignores non-numeric daysToPay labels", () => {
    const labelled: AnswerForLlm = { id: "ans_lbl", daysToPay: "46-75 days (net-60)" };
    expect(attachMatchingAnswers([line("Paid in 46 days.")], [labelled])[0].citations).toEqual(["ev_x"]);
  });

  it("never removes a model citation and stops at the cap", () => {
    const full = Array.from({ length: MAX_CITATIONS }, (_, i) => `ev_${i}`);
    const atCap = attachMatchingAnswers([line("Ask for $1,500-$2,000.", full)], ANSWERS, ["ans_judgeB"]);
    expect(atCap[0].citations).toEqual(full);

    const oneSlot = full.slice(1);
    const near = attachMatchingAnswers([line("Ask for $1,500-$2,000.", oneSlot)], ANSWERS, ["ans_judgeB"]);
    expect(near[0].citations).toEqual(["ans_judgeB", ...oneSlot]);
    expect(near[0].citations).toHaveLength(MAX_CITATIONS);
  });

  it("does not duplicate an answer the model already cited, nor move it", () => {
    const out = attachMatchingAnswers([line("Ask for $1,500-$2,000.", ["ev_03", "ans_judgeB"])], ANSWERS, ["ans_judgeB"]);
    expect(out[0].citations).toEqual(["ev_03", "ans_judgeB", "ans_seed_ok"]);
  });

  it("only adds answer ids from the input, never evidence ids", () => {
    const out = attachMatchingAnswers(CACHED_RATE_ONLY, ANSWERS, ["ans_judgeB"]);
    const answerIds = new Set(ANSWERS.map((a) => a.id));
    out.forEach((item, i) => {
      const added = item.citations.filter((c) => !CACHED_RATE_ONLY[i].citations.includes(c));
      for (const id of added) expect(answerIds.has(id)).toBe(true);
    });
  });

  it("leaves text with restored names untouched", () => {
    const named = line("Priya says ask for $1,500-$2,000 for one reel.");
    const out = attachMatchingAnswers([named], [{ ...judgeB, insiderName: "Priya Shah" }]);
    expect(out[0].text).toBe(named.text);
    expect(out[0].citations).toEqual(["ans_judgeB", "ev_x"]);
  });
});

describe("synthesizeBrief wires cite-support", () => {
  afterEach(() => resetLlmRuntime());

  const inputs = () => buildRehearsedInputs({ answer: "rateOnly" }).synthesis;

  it("adds the live answer to a model reply (live and then cached)", async () => {
    const transport = mockTransport([{ items: CACHED_RATE_ONLY }]);
    setupRuntime({ primary: transport });
    const { answers, evidence, context } = inputs();
    const first = await synthesizeBrief(answers, evidence, context);
    const second = await synthesizeBrief(answers, evidence, context);
    expect(transport.requests).toHaveLength(1);
    for (const items of [first, second]) {
      expect(items[0].citations).toEqual(["ans_judgeB", "ans_seed_ok", "ev_03"]);
      expect(items[4].citations).toEqual(["ev_lumen_invoice_1", "ev_glow_invoice_1", "ans_seed_late"]);
    }
  });

  it("keeps names restored when judges are renamed", async () => {
    const transport = mockTransport([{ items: [line("Judge B says ask for $1,500-$2,000.", ["ans_seed_ok"])] }]);
    setupRuntime({ primary: transport });
    configureLlm({ nameAliases: () => judgeAliases({ a: "Priya Shah", b: "Marcus Lee" }) });
    const { answers, evidence, context } = buildRehearsedInputs({ answer: "rateOnly", judgeBName: "Marcus Lee" }).synthesis;
    const items = await synthesizeBrief(answers, evidence, context);
    expect(items[0].text).toContain("Marcus");
    expect(items[0].text).not.toContain("Judge B");
    expect(items[0].citations[0]).toBe("ans_judgeB");
  });

  it("DEMO_MODE fixture output only gains answer ids", async () => {
    const transport = mockTransport([new Error("no network in DEMO_MODE")]);
    setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } });
    const { answers, evidence, context } = inputs();
    const items = await synthesizeBrief(answers, evidence, context);
    expect(transport.requests).toHaveLength(0);

    setupRuntime({ primary: transport, config: { demoMode: true, apiKey: undefined } });
    const { demoSynthesizeBrief } = await import("./demo");
    const raw = BriefOutputSchema.parse(demoSynthesizeBrief({ answers, evidence, context })).items;
    const answerIds = new Set(answers.map((a) => a.id));
    expect(items).toHaveLength(raw.length);
    items.forEach((item, i) => {
      expect(item.text).toBe(raw[i].text);
      for (const c of raw[i].citations) expect(item.citations).toContain(c);
      for (const c of item.citations.filter((c) => !raw[i].citations.includes(c))) expect(answerIds.has(c)).toBe(true);
    });
  });
});
