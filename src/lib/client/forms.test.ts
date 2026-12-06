import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnswerCard } from "@/components/ui";
import type { Question } from "@/lib/llm/schemas";
import { AnswerRequestSchema, JoinRequestSchema } from "@/lib/api/contracts";
import { DEMO_INSIDER_PAGE } from "@/lib/api/demo-fixture";
import { validateStart } from "@/components/home/StartForm";
import { UPFRONT_FIELDS, buildAnswer, requiredFieldsFor } from "./answer-form";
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

describe("manager insider answer form", () => {
  const managerQuestions: Question[] = [
    { id: "commission", field: "commission_range", label: "What cut did Starpath Talent Group take?", options: ["Under 15%", "30%+"] },
    { id: "length", field: "contract_length", label: "How long was the contract?", options: ["12 months", "24 months or more"] },
    { id: "deals", field: "deals_came_in", label: "Did they bring you paid deals?", options: ["yes", "no", "unsure"] },
    { id: "again", field: "again", label: "Would you sign with them again?", options: ["yes", "no", "unsure"] },
  ];

  it("commission is the one required tap; the rate is not asked", () => {
    expect(requiredFieldsFor(managerQuestions)).toEqual(["commission_range"]);
    expect(requiredFieldsFor(questions)).toEqual(["rate_range"]);
    expect(buildAnswer(managerQuestions, { again: "no" }, "")).toEqual({ ok: false, missing: "commission_range" });
  });

  it("maps manager taps to their AnswerRequest keys", () => {
    const r = buildAnswer(managerQuestions, { commission_range: "30%+", contract_length: "24 months or more", deals_came_in: "no", again: "no" }, "");
    expect(r).toEqual({ ok: true, body: { commissionRange: "30%+", contractLength: "24 months or more", dealsCameIn: "no", again: "no" } });
    if (r.ok) expect(AnswerRequestSchema.safeParse(r.body).success).toBe(true);
  });
});

describe("AnswerCard manager fields", () => {
  it("shows cut, contract and deals when present; brand cards are unchanged", () => {
    const mgr = renderToStaticMarkup(
      createElement(AnswerCard, { commission: "30%+", contractLength: "24 months or more", exitTerms: "Had to pay to leave", dealsCameIn: "no", again: "no" }),
    );
    for (const s of ["Cut", "30%+", "Contract", "24 months or more", "Leaving", "Had to pay to leave", "Brought no paid deals", "Would not sign again"]) {
      expect(mgr).toContain(s);
    }
    const brand = renderToStaticMarkup(createElement(AnswerCard, { rate: "$1,800", daysToPay: 60, again: "yes" }));
    expect(brand).toContain("Would work with again");
    expect(brand).not.toMatch(/Cut|Contract|Leaving|deals/);
  });
});
