import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AiStep } from "@/lib/api/contracts";
import { AiStrip, openedByPointer } from "./AiStrip";

const at = "2026-01-01T12:00:00.000Z";
const steps: AiStep[] = [
  { id: "a", step: "parseTarget", source: "cache", summary: "Read Lumen", details: [], at },
  { id: "b", step: "synthesizeBrief", source: "cache", summary: "Drafted 4 brief lines", details: [], at },
  { id: "c", step: "grounding", source: "code", summary: "Removed 1", details: [{ text: "Bonuses", reason: "no source" }], at },
];

describe("AiStrip", () => {
  const out = renderToStaticMarkup(h(AiStrip, { steps }));

  it("renders each step as a popover trigger, closed, with no title tooltip", () => {
    expect(out.match(/aria-haspopup="dialog"/g)?.length).toBe(3);
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain("title=");
    expect(out).not.toContain('id="ai-detail"');
  });

  it("keeps 'Drafted N lines' whole at every width (one label, no short twin)", () => {
    expect(out.match(/Drafted 4 lines/g)?.length).toBe(1);
    expect(out).not.toMatch(/>Drafted 4</);
    // Long labels still have a short form below 1400 px.
    expect(out).toContain("Read the brand");
    expect(out).toContain("Read brand");
  });

  it("gives the dropped step full-strength ink and a red shield, never muted grey, never the primary orange", () => {
    const buttons = [...out.matchAll(/<button[^>]*class="([^"]*)"[^>]*>/g)].map((m) => m[1]);
    const dropped = buttons.find((c) => c.includes("font-semibold"))!;
    expect(dropped).toBeDefined();
    expect(dropped.split(/\s+/)).toContain("text-ink");
    expect(dropped).not.toContain("text-ink-muted");
    expect(dropped).not.toContain("text-danger");
    expect(dropped).not.toContain("primary");
    // The red lives in the shield icon only.
    expect(out).toMatch(/<svg[^>]*class="[^"]*shrink-0 text-danger/);
    // The other steps stay muted.
    expect(buttons.filter((c) => c.includes("text-ink-muted")).length).toBe(2);
  });

  it("says Starting… before any step", () => {
    expect(renderToStaticMarkup(h(AiStrip, { steps: [] }))).toContain("Starting…");
  });

  it("wraps whole steps only on a phone (< 640 px); wider screens keep one row", () => {
    const section = out.slice(0, out.indexOf(">"));
    const ol = out.slice(out.indexOf("<ol"), out.indexOf(">", out.indexOf("<ol")));
    for (const tag of [section, ol]) {
      expect(tag).toContain("flex-nowrap");
      expect(tag).toContain("max-sm:flex-wrap");
      // No unprefixed wrap: from 640 px up the strip is unchanged.
      expect(tag).not.toMatch(/(^|\s)flex-wrap(\s|")/);
    }
    expect(ol).toContain("max-sm:overflow-visible");
    // Each step stays whole on its line.
    expect(out).toMatch(/<li class="[^"]*whitespace-nowrap/);
  });
});

describe("openedByPointer (where Escape sends focus)", () => {
  // Node has no MouseEvent: a plain Event with a detail field stands in for click events.
  const click = (detail: number) => Object.assign(new Event("click"), { detail });
  it("treats Tab focus and Enter/Space (a click with detail 0) as keyboard", () => {
    expect(openedByPointer(new Event("focus"), "focus")).toBe(false);
    expect(openedByPointer(click(0), "click")).toBe(false);
  });
  it("treats a mouse click, a tap and a hover as pointer", () => {
    expect(openedByPointer(click(1), "click")).toBe(true);
    expect(openedByPointer(new Event("mousemove"), "hover")).toBe(true);
    expect(openedByPointer(new Event("pointermove"), "safe-polygon")).toBe(true);
  });
});
