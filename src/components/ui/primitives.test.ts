import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AnswerCard,
  Avatar,
  BriefItem,
  Button,
  CitationMark,
  EmptyState,
  ErrorState,
  EvidenceChip,
  FlagRow,
  PathTrail,
  QuestionOption,
  Stat,
  StatusPill,
  TieBadge,
  avatarHue,
  formatAge,
  initials,
} from "./index";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("primitives render", () => {
  it("Button: loading disables and marks busy; tap size is 56px", () => {
    const out = html(h(Button, { loading: true, loadingLabel: "Sending", size: "tap" }, "Send"));
    expect(out).toContain("disabled");
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("Sending");
    expect(out).toContain("min-h-14");
  });

  it("StatusPill: always prints a word, not colour alone", () => {
    for (const status of ["pending", "forwarded", "answered", "stalled", "rerouted"] as const) {
      const out = html(h(StatusPill, { status }));
      expect(out).toMatch(/>(Pending|Forwarded|Answered|Stalled|Rerouted)</);
      expect(out).toContain(`var(--route-${status})`);
    }
    expect(html(h(StatusPill, { kind: "claim", status: "contradicted" }))).toContain("Contradicted");
  });

  it("EvidenceChip: type label, age and strength meter", () => {
    const out = html(h(EvidenceChip, { type: "invoice", ageDays: 120, score: 0.9 }));
    expect(out).toContain("Invoice");
    expect(out).toContain("4mo");
    expect(out).toContain("Strength 4 of 4");
  });

  it("TieBadge maps underscores to the css token", () => {
    expect(html(h(TieBadge, { type: "shared_buyers" }))).toContain("var(--tie-shared-buyers)");
  });

  it("Avatar: initials and a stable colour", () => {
    expect(initials("Sam Okafor")).toBe("SO");
    expect(initials("@rin")).toBe("RI");
    expect(avatarHue("sam")).toBe(avatarHue("sam"));
    expect(html(h(Avatar, { name: "Sam Okafor" }))).toContain('aria-label="Sam Okafor"');
  });

  it("formatAge buckets", () => {
    expect(formatAge(0)).toBe("today");
    expect(formatAge(5)).toBe("5d");
    expect(formatAge(21)).toBe("3w");
    expect(formatAge(400)).toBe("1.1y");
  });

  it("CitationMark renders an accessible trigger with the source hidden until opened", () => {
    const out = html(h(CitationMark, { source: { id: "ans_7", kind: "answer", author: "Sam" }, index: 1 }));
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain("Source 1: Answer from Sam");
    expect(out).toContain("hidden");
  });

  it("BriefItem renders each citation", () => {
    const out = html(
      h(BriefItem, {
        kind: "ask_for",
        citations: [
          { id: "ans_7", kind: "answer" },
          { id: "ev_14", kind: "invoice" },
        ],
        children: "Ask for $1,800",
      }),
    );
    expect(out).toContain("Ask for");
    expect(out.match(/aria-expanded/g)).toHaveLength(2);
  });

  it("FlagRow shows claim status in words", () => {
    expect(html(h(FlagRow, { claim: "Pay a fee", status: "contradicted" }))).toContain("Contradicted");
  });

  it("AnswerCard flags late payment and supports loading", () => {
    expect(html(h(AnswerCard, { answerId: "ans_3", daysToPay: 97 }))).toContain("text-danger");
    expect(html(h(AnswerCard, { answerId: "ans_3", loading: true }))).toContain('aria-busy="true"');
  });

  it("Stat: loading, empty and value", () => {
    expect(html(h(Stat, { label: "Rate", loading: true }))).toContain("skeleton");
    expect(html(h(Stat, { label: "Rate", emptyText: "Not yet" }))).toContain("Not yet");
    expect(html(h(Stat, { label: "Rate", value: "$1,800" }))).toContain("tabular");
  });

  it("QuestionOption is a native radio inside a label", () => {
    const out = html(h(QuestionOption, { name: "q", value: "a", label: "A" }));
    expect(out).toContain('type="radio"');
    expect(out).toMatch(/^<label/);
  });

  it("PathTrail labels the whole path for screen readers", () => {
    const out = html(h(PathTrail, { status: "stalled", hops: [{ id: "a", name: "Ava", tie: "met" }, { id: "b", name: "Sam" }] }));
    expect(out).toContain("Path: Ava to Sam. Status stalled.");
    expect(out).toContain("dashed");
  });

  it("Empty and Error states render; error is an alert", () => {
    expect(html(h(EmptyState, { title: "No insiders yet" }))).toContain("No insiders yet");
    expect(html(h(ErrorState, { title: "Lost connection" }))).toContain('role="alert"');
  });
});
