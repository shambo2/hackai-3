import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Brief } from "@/lib/api/contracts";
import { BriefList, REMOVED_LINE_LABEL } from "./BriefList";

const brief: Brief = {
  ready: true,
  items: [{ id: "b1", kind: "ask_for", text: "Ask for $1,800", citations: [{ id: "ans_b", kind: "answer", label: "Judge B" }] }] as Brief["items"],
  droppedCount: 2,
  dropped: [
    { kind: "ask_for", text: "Lumen pays bonuses", reason: "no_source" },
    { kind: "opener", text: "Lumen loves you", reason: "unknown_source" },
  ],
};

describe("BriefList removed lines", () => {
  it("labels every removed line 'removed: no source', whatever the reason", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief, animate: false }));
    expect(REMOVED_LINE_LABEL).toBe("removed: no source");
    expect(out.split(REMOVED_LINE_LABEL).length - 1).toBe(2);
    expect(out).not.toMatch(/Cited a source/i);
  });

  it("compact (board close) keeps the talking points one line each and does not repeat removed lines", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief, animate: false, density: "compact" }));
    expect(out).toContain('data-density="compact"');
    expect(out).toContain("Ask for $1,800");
    expect(out).not.toContain(REMOVED_LINE_LABEL);
  });

  it("compact with showRemoved (1920 x 1080 close) adds one struck line, not the full list", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief, animate: false, density: "compact", showRemoved: true }));
    expect(out).toContain('aria-label="Removed line"');
    expect(out.match(/<s /g)?.length).toBe(1);
    expect(out).toContain("Lumen pays bonuses");
    expect(out).not.toContain("Lumen loves you");
    expect(out).toContain(">no source<");
    expect(out).not.toContain("Lines removed because they had no source");
  });
});
