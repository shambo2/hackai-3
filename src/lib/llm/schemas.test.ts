import { describe, expect, it } from "vitest";
import {
  BriefOutputSchema,
  CheckOfferOutputSchema,
  IntroSchema,
  MatchEvidenceOutputSchema,
  QuestionsOutputSchema,
  TargetSchema,
} from "./schemas";

const q = (id: string, field: string) => ({ id, field, label: "Label?", options: ["a", "b"] });

describe("output schemas", () => {
  it("parseTarget: accepts a valid target, rejects a bad kind", () => {
    const ok = { brand: "Acme Tea", domain: null, kind: "brand", category: "tea", goal: "paid video" };
    expect(TargetSchema.safeParse(ok).success).toBe(true);
    expect(TargetSchema.safeParse({ ...ok, kind: "person" }).success).toBe(false);
    expect(TargetSchema.safeParse({ ...ok, domain: undefined }).success).toBe(false);
  });

  it("designQuestions: requires 4-5 questions covering the core fields", () => {
    const base = [q("rate", "rate_range"), q("pay", "days_to_pay"), q("contact", "contact"), q("again", "again")];
    expect(QuestionsOutputSchema.safeParse({ questions: base }).success).toBe(true);
    expect(QuestionsOutputSchema.safeParse({ questions: [...base, q("rf", "red_flags")] }).success).toBe(true);
    // missing `again`
    expect(
      QuestionsOutputSchema.safeParse({ questions: [...base.slice(0, 3), q("rf", "red_flags")] }).success,
    ).toBe(false);
    // duplicate field
    expect(QuestionsOutputSchema.safeParse({ questions: [...base, q("rate2", "rate_range")] }).success).toBe(false);
    // too few options
    expect(
      QuestionsOutputSchema.safeParse({ questions: [{ ...base[0], options: ["only"] }, ...base.slice(1)] }).success,
    ).toBe(false);
  });

  it("matchEvidence: matches must agree with relation", () => {
    const m = { candidateId: "c1", matches: true, relation: "brand", reason: "domain" };
    expect(MatchEvidenceOutputSchema.safeParse({ matches: [m] }).success).toBe(true);
    expect(MatchEvidenceOutputSchema.safeParse({ matches: [{ ...m, relation: "none" }] }).success).toBe(false);
  });

  it("synthesizeBrief: an item without citations is rejected", () => {
    const item = { kind: "ask_for", text: "Ask for $1,000.", citations: ["a1"] };
    expect(BriefOutputSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(BriefOutputSchema.safeParse({ items: [{ ...item, citations: [] }] }).success).toBe(false);
    const { citations: _c, ...noCitations } = item;
    void _c;
    expect(BriefOutputSchema.safeParse({ items: [noCitations] }).success).toBe(false);
    expect(BriefOutputSchema.safeParse({ items: [{ ...item, kind: "praise" }] }).success).toBe(false);
    // synthesizeBrief@3: no opener lines (it could only cite an answer that did not support it).
    expect(BriefOutputSchema.safeParse({ items: [{ ...item, kind: "opener" }] }).success).toBe(false);
  });

  it("checkOffer: contradicted/consistent need citations; unverified may have none", () => {
    const c = { claim: "Net-15", status: "contradicted", citations: ["a1"], reason: "Insider got net-60." };
    expect(CheckOfferOutputSchema.safeParse({ claims: [c] }).success).toBe(true);
    expect(CheckOfferOutputSchema.safeParse({ claims: [{ ...c, citations: [] }] }).success).toBe(false);
    expect(CheckOfferOutputSchema.safeParse({ claims: [{ ...c, status: "unverified", citations: [] }] }).success).toBe(
      true,
    );
  });

  it("draftIntro: subject and body required", () => {
    expect(IntroSchema.safeParse({ subject: "Hi", body: "Hi Jun, ..." }).success).toBe(true);
    expect(IntroSchema.safeParse({ subject: "Hi" }).success).toBe(false);
  });
});
