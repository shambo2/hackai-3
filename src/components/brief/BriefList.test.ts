import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Brief, OfferFlag } from "@/lib/api/contracts";
import { CitationMark, claimTag } from "@/components/ui";
import { indexSources } from "@/lib/client/citations";
import { BriefList, COMPACT_CLAIM_WRAPS, FlagList, REMOVED_LINE_LABEL, droppedSummary } from "./BriefList";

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

  it("hidden (the board, where the AI strip shows them) leaves the removed lines out", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief, animate: false, removed: "hidden" }));
    expect(out).not.toContain(REMOVED_LINE_LABEL);
    expect(out).not.toMatch(/<s[ >]/);
    expect(out).toContain("Ask for $1,800");
  });

  it("fold (the share page) says how many lines were dropped and keeps them one tap away", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief, animate: false, removed: "fold" }));
    expect(out).toContain("<details");
    expect(out).toContain("Dropped 2 lines with no source");
    expect(out).toContain('aria-label="Lines removed because they had no source"');
    expect(out.match(/<s /g)?.length).toBe(2);
    expect(droppedSummary(1)).toBe("Dropped 1 line with no source");
  });
});

describe("BriefList and FlagList layout (r2 review)", () => {
  const many: Brief = {
    ready: true,
    items: [
      {
        id: "b1",
        kind: "contact",
        text: "Email scouts@starpathtalent.example",
        citations: [
          { id: "s4", kind: "answer" },
          { id: "s2", kind: "answer" },
          { id: "s3", kind: "email" },
          { id: "s1", kind: "post" },
        ],
      },
    ] as Brief["items"],
    droppedCount: 0,
    dropped: [],
  };
  // Page numbering where s1..s4 are 1..4.
  const sources = indexSources([{ citations: ["s1", "s2", "s3", "s4"].map((id) => ({ id, kind: "answer" as const })) }]);
  const order = (html: string) => [...html.matchAll(/aria-label="Source (\d+):/g)].map((m) => Number(m[1]));

  it("shows a line's marks in ascending number; the numbers themselves do not change", () => {
    for (const density of ["full", "compact"] as const) {
      const out = renderToStaticMarkup(h(BriefList, { brief: many, animate: false, sources, density }));
      expect(order(out)).toEqual([1, 2, 3, 4]);
    }
  });

  it("long unbroken text (an email) wraps inside its card", () => {
    const out = renderToStaticMarkup(h(BriefList, { brief: many, animate: false, sources }));
    expect(out).toMatch(/<li class="[^"]*wrap-anywhere/);
  });

  it("compact offer rows show their whole line (claim or reason), wrapping, never cut; marks ascend there too", () => {
    const flags = [
      {
        id: "f1",
        claim: "Exclusivity: no other manager for 3 years, and clients who left had to pay out the rest",
        status: "consistent",
        reason: "Matches what clients said.",
        citations: [
          { id: "s3", kind: "answer" },
          { id: "s1", kind: "answer" },
        ],
      },
    ] as OfferFlag[];
    const out = renderToStaticMarkup(h(FlagList, { flags, animate: false, sources, density: "compact" }));
    const html = (s: string) => s.replace(/&/g, "&amp;").replace(/>/g, "&gt;");
    expect(out).toContain(html(COMPACT_CLAIM_WRAPS));
    expect(COMPACT_CLAIM_WRAPS).toContain("whitespace-normal");
    expect(COMPACT_CLAIM_WRAPS).toContain("line-clamp-none");
    expect(order(out)).toEqual([1, 3]);
    const full = renderToStaticMarkup(h(FlagList, { flags, animate: false, sources }));
    expect(full).not.toContain(html(COMPACT_CLAIM_WRAPS));
    expect(full).not.toContain("line-clamp-none");
  });
});

describe("claimTag for the manager offer (exact offer words)", () => {
  it("names each Starpath claim; Lumen tags are unchanged", () => {
    expect(claimTag("we take 30% of all your brand income, including deals you find yourself, like every agency does")).toBe("Cut of your own deals");
    expect(claimTag("Most of our creators land a paid deal in their first month")).toBe("Paid deal in month one");
    expect(claimTag("A one-time $299 onboarding fee sets up your media kit")).toBe("Upfront fee");
    expect(claimTag("Our standard terms: a 24-month exclusive contract")).toBe("Exclusive contract");
    expect(claimTag("we take 30% of all your brand income")).toBe("Commission");
    expect(claimTag("I'm Jade, a talent scout at Starpath Talent Group")).toBe("Who sent it");
    // Lumen (brand) claims keep their tags.
    expect(claimTag("Hi! I'm with Lumen Skincare's official partner team, writing from lumen-skincare-partners.example")).toBe("Sender");
    expect(claimTag("Dana on the Lumen team approved you personally")).toBe("Approval");
    expect(claimTag("We pay $2,500 for one reel")).toBe("Rate");
    expect(claimTag("paid net-15")).toBe("Pay terms");
    expect(claimTag("A $149 starter-kit fee is required upfront to ship your products")).toBe("Upfront fee");
    expect(claimTag("Exclusive for 6 months")).toBe("Exclusivity");
  });
});

describe("CitationMark labels from the server", () => {
  it("uses kindLabel for the type and authorPhrase after the label", () => {
    const pub = renderToStaticMarkup(h(CitationMark, { source: { id: "p1", kind: "post", kindLabel: "Public source" }, index: 1 }));
    expect(pub).toContain('aria-label="Source 1: Public source"');
    expect(pub).not.toContain("Paid post");
    const ans = renderToStaticMarkup(
      h(CitationMark, {
        source: { id: "a1", kind: "answer", label: "Leah's answer", author: "Leah Ferreira", authorPhrase: "a client of Brightline Creator Management" },
        index: 2,
      }),
    );
    expect(ans).toContain('aria-label="Source 2: Leah&#x27;s answer, a client of Brightline Creator Management"');
    // Without the phrase it keeps "from <author>".
    const old = renderToStaticMarkup(h(CitationMark, { source: { id: "a2", kind: "answer", label: "Sam's answer", author: "Sam W." }, index: 3 }));
    expect(old).toContain('aria-label="Source 3: Sam&#x27;s answer from Sam W."');
  });
});
