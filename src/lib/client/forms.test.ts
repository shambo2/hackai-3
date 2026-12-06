import { describe, expect, it } from "vitest";
import { AnswerRequestSchema, JoinRequestSchema } from "@/lib/api/contracts";
import { DEMO_INSIDER_PAGE } from "@/lib/api/demo-fixture";
import { validateStart } from "@/components/home/StartForm";
import { UPFRONT_FIELDS, buildAnswer } from "./answer-form";
import { ApiRequestError } from "./api";
import { JOIN_NAME_FIELD, NAME_TAKEN_COPY, joinBody, joinNameError, nameFromForm, parseSlot } from "./join";

const questions = DEMO_INSIDER_PAGE.state === "open" ? DEMO_INSIDER_PAGE.questions : [];

describe("insider answer form", () => {
  it("requires only the rate; again is optional", () => {
    expect(buildAnswer(questions, {}, "")).toEqual({ ok: false, missing: "rate_range" });
    expect(buildAnswer(questions, { again: "yes" }, "")).toEqual({ ok: false, missing: "rate_range" });
    const r = buildAnswer(questions, { rate_range: "$1,500-$2,000" }, "  ");
    expect(r).toEqual({ ok: true, body: { rateRange: "$1,500-$2,000" } });
    if (r.ok) expect(AnswerRequestSchema.safeParse(r.body).success).toBe(true);
  });

  it("asks only the rate up front", () => {
    expect(UPFRONT_FIELDS).toEqual(["rate_range"]);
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

  it("drops an `again` value outside the enum", () => {
    expect(buildAnswer(questions, { rate_range: "Under $500", again: "maybe" }, "")).toEqual({ ok: true, body: { rateRange: "Under $500" } });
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

  it("reads the typed name from the form itself (text typed before hydration is kept)", () => {
    const form = new FormData();
    form.set(JOIN_NAME_FIELD, " Priya ");
    expect(nameFromForm(form)).toBe(" Priya ");
    expect(joinBody("A", nameFromForm(form))).toEqual({ slot: "A", name: "Priya" });
  });

  it("a missing or non-text name field reads as blank, so the judge keeps the seat name", () => {
    expect(nameFromForm(new FormData())).toBe("");
    const withFile = new FormData();
    withFile.set(JOIN_NAME_FIELD, new Blob(["x"]), "x.txt");
    expect(nameFromForm(withFile)).toBe("");
    expect(joinBody("B", nameFromForm(new FormData())).name).toBe("Judge B");
  });

  it("a name clash (400 on field name) maps to the field copy; other errors don't", () => {
    const clash = new ApiRequestError("invalid_input", "Please use a different name.", 400, "name");
    expect(joinNameError(clash)).toBe(NAME_TAKEN_COPY);
    expect(NAME_TAKEN_COPY).toBe("That name is taken. Try another, or leave it blank.");
    expect(joinNameError(new ApiRequestError("invalid_input", "Bad slot.", 400, "slot"))).toBeNull();
    expect(joinNameError(new ApiRequestError("conflict", "Taken.", 409))).toBeNull();
    expect(joinNameError(new Error("offline"))).toBeNull();
  });
});

describe("start form", () => {
  it("needs a brand and a goal", () => {
    expect(validateStart("", "paid reel deal")).toEqual({ brand: "Type a brand or agency name." });
    expect(validateStart("Lumen", " ")?.goal).toBeTruthy();
    expect(validateStart("Lumen Skincare", "paid reel deal")).toBeNull();
  });
});
