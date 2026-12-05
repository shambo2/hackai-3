import { describe, expect, it } from "vitest";
import { AnswerRequestSchema, JoinRequestSchema } from "@/lib/api/contracts";
import { DEMO_INSIDER_PAGE } from "@/lib/api/demo-fixture";
import { validateStart } from "@/components/home/StartForm";
import { buildAnswer } from "./answer-form";
import { joinBody, parseSlot } from "./join";

const questions = DEMO_INSIDER_PAGE.state === "open" ? DEMO_INSIDER_PAGE.questions : [];

describe("insider answer form", () => {
  it("requires only `again`", () => {
    expect(buildAnswer(questions, {}, "")).toEqual({ ok: false, missing: "again" });
    const r = buildAnswer(questions, { again: "unsure" }, "  ");
    expect(r).toEqual({ ok: true, body: { again: "unsure" } });
  });

  it("maps every tapped label verbatim to its AnswerRequest key and trims the note", () => {
    const r = buildAnswer(
      questions,
      { rate_range: "$1,500-$2,000", days_to_pay: "46-75 days (net-60)", contact: "Dana, brand partnerships", again: "yes" },
      "  Ask for Dana, not the agency. ",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).toEqual({
      rateRange: "$1,500-$2,000",
      daysToPay: "46-75 days (net-60)",
      contact: "Dana, brand partnerships",
      again: "yes",
      note: "Ask for Dana, not the agency.",
    });
    expect(AnswerRequestSchema.safeParse(r.body).success).toBe(true);
  });

  it("rejects an `again` value outside the enum", () => {
    expect(buildAnswer(questions, { again: "maybe" }, "").ok).toBe(false);
  });
});

describe("join", () => {
  it("parses the slot from the QR link", () => {
    expect(parseSlot("a")).toBe("A");
    expect(parseSlot(["B"])).toBe("B");
    expect(parseSlot("c")).toBeNull();
    expect(parseSlot(undefined)).toBeNull();
  });

  it("a blank name becomes the slot's judge name; long names are capped", () => {
    expect(joinBody("A", "  ")).toEqual({ slot: "A", name: "Judge A" });
    expect(joinBody("B", "x".repeat(80)).name).toHaveLength(40);
    expect(JoinRequestSchema.safeParse(joinBody("B", "")).success).toBe(true);
  });
});

describe("start form", () => {
  it("needs a brand and a goal", () => {
    expect(validateStart("", "paid reel deal")).toEqual({ brand: "Type a brand or agency name." });
    expect(validateStart("Lumen", " ")?.goal).toBeTruthy();
    expect(validateStart("Lumen Skincare", "paid reel deal")).toBeNull();
  });
});
