import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { OPEN_ENDED_DAYS_PAD, parseDaysToPayOption, parseRateRangeOption } from "./answer-options";

describe("parseDaysToPayOption", () => {
  it.each([
    ["Under 30 days", 15],
    ["30-45 days", 38], // (30+45)/2 = 37.5 -> 38
    ["46-75 days (net-60)", 60], // net-N wins over the range midpoint
    ["75+ days", 75 + OPEN_ENDED_DAYS_PAD],
    ["net 30", 30],
    ["Net-45", 45],
    ["30 to 60 days", 45],
    ["30–60 days", 45], // en dash
    ["less than 14 days", 7],
    ["over 90 days", 105],
    ["more than 60 days", 75],
    ["42 days", 42],
    ["97", 97],
  ])("%s -> %d", (label, days) => {
    expect(parseDaysToPayOption(label)).toBe(days);
  });

  it.each(["Not paid yet", "Not sure", "", "   ", null, undefined])("%s -> null", (label) => {
    expect(parseDaysToPayOption(label)).toBeNull();
  });

  it("maps every days_to_pay option in the designQuestions fixture to a number", () => {
    const fx = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, "../llm/demo-fixtures/designQuestions.json"), "utf8"),
    ) as { entries: { output: { questions: { field: string; options: string[] }[] } }[] };
    const options = fx.entries.flatMap((e) => e.output.questions.filter((q) => q.field === "days_to_pay").flatMap((q) => q.options));
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) expect(parseDaysToPayOption(o)).toEqual(expect.any(Number));
  });
});

describe("parseRateRangeOption", () => {
  it.each([
    ["$1,500-$2,000", { minUsd: 1500, maxUsd: 2000, midUsd: 1750 }],
    ["$1,500-$2,000 per reel", { minUsd: 1500, maxUsd: 2000, midUsd: 1750 }],
    ["$900-$1,100 per post", { minUsd: 900, maxUsd: 1100, midUsd: 1000 }],
    ["Under $500", { minUsd: 0, maxUsd: 500, midUsd: 250 }],
    ["$2,000+", { minUsd: 2000, maxUsd: null, midUsd: 2000 }],
    ["$1.8k", { minUsd: 1800, maxUsd: 1800, midUsd: 1800 }],
    ["$1,800", { minUsd: 1800, maxUsd: 1800, midUsd: 1800 }],
  ])("%s", (label, expected) => {
    expect(parseRateRangeOption(label)).toEqual(expected);
  });

  it.each(["Not sure", "", null])("%s -> null", (label) => {
    expect(parseRateRangeOption(label)).toBeNull();
  });
});
