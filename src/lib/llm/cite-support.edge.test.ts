/**
 * QA edge cases for cite-support (attachMatchingAnswers): unicode dashes on both sides,
 * thousands commas, string daysToPay, no-op on non-matching briefs, idempotence, and the
 * F9 boundary (an added answer id never rescues a line that grounding must drop).
 */
import { describe, expect, it } from "vitest";
import { groundBrief } from "@/lib/graph/grounding";
import { attachMatchingAnswers } from "./cite-support";
import type { AnswerForLlm, BriefItem } from "./schemas";

const line = (text: string, citations: string[] = ["ev_x"]): BriefItem => ({ kind: "ask_for", text, citations });
const band = (id: string, rateRange: string): AnswerForLlm => ({ id, rateRange });
const days = (id: string, daysToPay: number | string): AnswerForLlm => ({ id, daysToPay });

describe("cite-support edge cases (QA)", () => {
  it.each([
    ["hyphen-minus", "$1,500-$2,000"],
    ["U+2010 hyphen", "$1,500‐$2,000"],
    ["U+2011 non-breaking hyphen", "$1,500‑$2,000"],
    ["U+2012 figure dash", "$1,500‒$2,000"],
    ["U+2013 en dash", "$1,500–$2,000"],
    ["U+2014 em dash", "$1,500—$2,000"],
    ["U+2015 horizontal bar", "$1,500―$2,000"],
    ["U+2212 minus", "$1,500−$2,000"],
    ["no second $", "$1,500-2,000"],
    ["no commas", "$1500 – $2000"],
  ])("line band with %s matches an answer band written differently", (_label, written) => {
    const ans = band("ans_1", "$1,500–$2,000 per reel");
    expect(attachMatchingAnswers([line(`Ask for ${written}.`)], [ans])[0].citations).toEqual(["ev_x", "ans_1"]);
  });

  it("answer rateRange without commas and with spaces matches the comma'd line", () => {
    const ans = band("ans_1", "$1500 - 2000");
    expect(attachMatchingAnswers([line("Ask for $1,500-$2,000.")], [ans])[0].citations).toEqual(["ev_x", "ans_1"]);
  });

  it("partial or shifted figures do not match", () => {
    const ans = band("ans_1", "$1,500-$2,000");
    for (const text of [
      "Ask for $1,500-$20,000.",
      "Ask for $1,500-$2,0000.",
      "Ask for $500-$2,000.",
      "Ask for 1,500-2,000 dollars.", // no $ anchor
      "Ask for $2,000-$1,500.", // reversed band is a different statement
    ]) {
      expect(attachMatchingAnswers([line(text)], [ans])[0].citations).toEqual(["ev_x"]);
    }
  });

  it("non-band answer rates are ignored", () => {
    for (const r of ["Under $500", "$1,800", "about 1.5k-2k", ""]) {
      expect(attachMatchingAnswers([line("Ask for $1,500-$2,000.")], [band("ans_1", r)])[0].citations).toEqual(["ev_x"]);
    }
  });

  it("string daysToPay '97' matches; U+2011 '97‑day' matches; '97–day' does not", () => {
    const ans = days("ans_d", " 97 ");
    expect(attachMatchingAnswers([line("Glow took 97 days.")], [ans])[0].citations).toEqual(["ev_x", "ans_d"]);
    expect(attachMatchingAnswers([line("A 97‑day wait.")], [ans])[0].citations).toEqual(["ev_x", "ans_d"]);
    expect(attachMatchingAnswers([line("A 97–day wait.")], [ans])[0].citations).toEqual(["ev_x"]);
  });

  it("days: comma-thousands, decimals, zero and non-integer answers do not match", () => {
    expect(attachMatchingAnswers([line("It took 1,097 days.")], [days("a", 97)])[0].citations).toEqual(["ev_x"]);
    expect(attachMatchingAnswers([line("It took 0.97 days.")], [days("a", 97)])[0].citations).toEqual(["ev_x"]);
    expect(attachMatchingAnswers([line("Paid in 0 days.")], [days("a", 0)])[0].citations).toEqual(["ev_x"]);
    expect(attachMatchingAnswers([line("Paid in 42.5 days.")], [days("a", 42.5)])[0].citations).toEqual(["ev_x"]);
  });

  it("a brief with no matching figures comes back deep-equal and with the same item objects", () => {
    const items = [line("Contact the partnerships team."), line("Ask for net-45 in writing.", ["ans_1", "ev_2"])];
    const answers = [band("ans_1", "$1,500-$2,000"), days("ans_2", 97)];
    const out = attachMatchingAnswers(items, answers, ["ans_1"]);
    expect(out).toEqual(items);
    out.forEach((item, i) => expect(item).toBe(items[i]));
  });

  it("is idempotent and does not mutate its input", () => {
    const items = [line("Ask for $1,500-$2,000; Glow took 97 days.")];
    const snapshot = JSON.parse(JSON.stringify(items)) as BriefItem[];
    const answers: AnswerForLlm[] = [
      { id: "ans_live", rateRange: "$1,500-$2,000", live: true },
      { id: "ans_late", daysToPay: 97 },
    ];
    const once = attachMatchingAnswers(items, answers);
    expect(items).toEqual(snapshot);
    expect(once[0].citations).toEqual(["ans_live", "ev_x", "ans_late"]);
    expect(attachMatchingAnswers(once, answers)).toEqual(once);
  });

  it("an answer id is added only if that answer states the line's figure", () => {
    const answers: AnswerForLlm[] = [
      { id: "ans_band", rateRange: "$1,500-$2,000" },
      { id: "ans_other_band", rateRange: "$900-$1,100" },
      { id: "ans_days", daysToPay: 97 },
      { id: "ans_empty" },
    ];
    const out = attachMatchingAnswers([line("Ask for $1,500-$2,000.")], answers);
    expect(out[0].citations).toEqual(["ev_x", "ans_band"]);
  });

  it("F9 still drops a line with an unknown citation even after an answer id is added", () => {
    const items = [line("Ask for $1,500-$2,000.", ["ev_made_up"])];
    const answers = [band("ans_1", "$1,500-$2,000")];
    const attached = attachMatchingAnswers(items, answers);
    expect(attached[0].citations).toEqual(["ev_made_up", "ans_1"]);
    const { kept, dropped } = groundBrief(attached, ["ans_1"], ["ev_real"]);
    expect(kept).toHaveLength(0);
    expect(dropped[0].reason).toBe("unknown_citation");
    expect(dropped[0].unknownIds).toEqual(["ev_made_up"]);
  });

  it("live ids passed in but absent from answers are never added", () => {
    const out = attachMatchingAnswers([line("Ask for $1,500-$2,000.")], [band("ans_1", "$1,500-$2,000")], ["ans_ghost"]);
    expect(out[0].citations).toEqual(["ev_x", "ans_1"]);
  });
});
