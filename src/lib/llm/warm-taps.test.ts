/**
 * The warmed brief is only hit from the phone if /a offers the rehearsed taps. The cached
 * designQuestions output decides what /a shows, so the warmer checks it (missingRehearsedTaps).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { designQuestionsPrompt } from "./prompts/designQuestions";
import type { Question } from "./schemas";
import { missingRehearsedTaps, REHEARSED_JUDGE_B_ANSWER } from "./warm";

const fixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, "demo-fixtures", "designQuestions.json"), "utf8"),
) as { entries: Array<{ output: { questions: Question[] } }> };

const modelLike: Question[] = [
  { id: "rate", field: "rate_range", label: "What did Lumen pay?", options: ["Under $300", "$300-$700", "$700-$1,500", "$1,500+"] },
  { id: "pay", field: "days_to_pay", label: "Days to pay?", options: ["Under 30 days", "30-45 days", "46-75 days", "75+ days"] },
  { id: "contact", field: "contact", label: "Who?", options: ["Brand team directly", "Glow Agency"] },
  { id: "again", field: "again", label: "Again?", options: ["yes", "no", "unsure"] },
];

describe("missingRehearsedTaps", () => {
  it("passes for the demo fixture questions", () => {
    expect(missingRehearsedTaps(fixture.entries[0].output.questions)).toEqual({ required: [], optional: [] });
  });

  it("flags a rate band the page would not show as required, a missing contact as optional", () => {
    expect(missingRehearsedTaps(modelLike)).toEqual({
      required: [REHEARSED_JUDGE_B_ANSWER.rateRange],
      optional: [REHEARSED_JUDGE_B_ANSWER.contact],
    });
  });

  it("the designQuestions prompt pins the rehearsed rate and days labels verbatim", () => {
    const sys = designQuestionsPrompt.system;
    expect(sys).toContain(`'${REHEARSED_JUDGE_B_ANSWER.rateRange}'`);
    expect(sys).toContain(`'${REHEARSED_JUDGE_B_ANSWER.daysToPayLabel}'`);
  });
});
