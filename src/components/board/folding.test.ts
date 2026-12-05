/**
 * QA: the glass redesign folds secondary content on the board.
 * - News column: only the newest answer (or a fresh one) is open; older answers fold to one
 *   line of numbers ("$1,800 · 60d to pay") behind a native <details> "Show answer".
 * - Warm paths (detailed): only the best open path shows its "why"; the others fold it under
 *   "Why this path". The "Why <name>" label must survive folding (e2e core-flow relies on it).
 * - AnswerCard: empty fields are left out instead of printing an em dash.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Answer } from "@/lib/api/contracts";
import { applyEvents } from "@/lib/api/board-reducer";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import type { BoardNewsEntry } from "@/lib/client/news";
import { AnswerCard } from "@/components/ui";
import { NewsFeed } from "./FeedPanel";
import { RoutesPanelBody } from "./RoutesPanel";

const full = applyEvents(null, DEMO_EVENTS)!;
const now = Date.parse("2026-12-06T15:00:00.000Z");

function answer(id: string, over: Partial<Answer> = {}): Answer {
  const base = full.answers[0];
  return { ...base, id, ...over } as Answer;
}

function answerEntries(...answers: Answer[]): BoardNewsEntry[] {
  // Newest first, as boardNewsEntries returns them.
  return answers.map((a, i) => ({ kind: "answer", key: a.id, at: now - i * 1000, answer: a }));
}

const detailsCount = (html: string) => (html.match(/<details/g) ?? []).length;

describe("NewsFeed answer folding", () => {
  it("one answer: open, no 'Show answer' fold", () => {
    const html = renderToStaticMarkup(h(NewsFeed, { entries: answerEntries(answer("a1")), fresh: [], now }));
    expect(html).not.toContain("Show answer");
    expect(detailsCount(html)).toBe(0);
  });

  it("two answers: the newest is open, the older folds behind 'Show answer' with a numeric gist", () => {
    const older = answer("a_old", { daysToPay: 60, rateRange: "$1,500-2,000", note: null });
    const html = renderToStaticMarkup(h(NewsFeed, { entries: answerEntries(answer("a_new"), older), fresh: [], now }));
    expect(html.match(/Show answer/g)?.length).toBe(1);
    expect(detailsCount(html)).toBe(1);
    // The gist sits in the summary, so the folded row still says the numbers.
    const summary = html.slice(html.indexOf("<summary"), html.indexOf("</summary>"));
    expect(summary).toContain("60d to pay");
    expect(summary).toContain("$1,500-2,000");
  });

  it("a fresh older answer is not folded (it just landed)", () => {
    const html = renderToStaticMarkup(h(NewsFeed, { entries: answerEntries(answer("a_new"), answer("a_old")), fresh: ["a_old"], now }));
    expect(html).not.toContain("Show answer");
  });
});

describe("RoutesPanelBody 'why this path' folding", () => {
  // Every path still open (as before any answer), so more than one path has a why.
  const early = { ...full, answers: [], routes: full.routes.map((r) => ({ ...r, status: "pending" as const })) };
  const open = early.routes.filter((r) => r.status === "pending" || r.status === "forwarded");

  it("detailed: only the first open path shows its why; the rest fold under 'Why this path'", () => {
    const html = renderToStaticMarkup(h(RoutesPanelBody, { snapshot: early, now, variant: "detailed" }));
    const whyLabels = html.match(/aria-label="Why [^"]+"/g) ?? [];
    expect(whyLabels.length).toBeGreaterThan(0);
    // Every open path with ties/evidence keeps its "Why <name>" group (folded or not).
    const folds = (html.match(/Why this path/g) ?? []).length;
    expect(folds).toBeGreaterThan(0);
    expect(folds).toBe(whyLabels.length - 1);
    // The first "Why" group comes before any fold (best path open).
    expect(html.indexOf(whyLabels[0] ?? "")).toBeLessThan(html.indexOf("Why this path"));
    expect(open.length).toBeGreaterThan(1);
  });

  it("compact and full variants have no why and no folds", () => {
    for (const variant of ["compact", "full"] as const) {
      const html = renderToStaticMarkup(h(RoutesPanelBody, { snapshot: early, now, variant }));
      expect(html).not.toContain("Why this path");
      expect(html).not.toMatch(/aria-label="Why /);
    }
  });
});

describe("AnswerCard empty fields", () => {
  it("leaves out Paid / days / Ask for when missing instead of printing a dash", () => {
    const html = renderToStaticMarkup(h(AnswerCard, { id: "a1", note: "Would not work with them again." }));
    expect(html).not.toContain(">Paid<");
    expect(html).not.toContain(">Ask for<");
    expect(html).not.toContain("—");
    expect(html).toContain("Would not work with them again.");
  });

  it("shows the fields that are present", () => {
    const html = renderToStaticMarkup(h(AnswerCard, { id: "a1", rate: "$1,800", daysToPay: 60, contact: "Dana" }));
    expect(html).toContain(">Paid<");
    expect(html).toContain("$1,800");
    expect(html).toContain("60d");
    expect(html).toContain(">Ask for<");
    expect(html).toContain("Dana");
  });
});
