// QA: the offline demo fixture labels answer authors by role, the same way the live server
// does (views.ts: "Insider at <brand>"), and never by a person's name or "(insider)".
import { describe, expect, it } from "vitest";
import { DEMO_EVENTS } from "./demo-fixture";

type Cite = { id?: unknown; kind?: unknown; author?: unknown; authorPhrase?: unknown };

/** Every object with kind "answer" and an author anywhere under `v`. */
function answerCites(v: unknown, out: Cite[] = []): Cite[] {
  if (Array.isArray(v)) {
    for (const x of v) answerCites(x, out);
  } else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (o.kind === "answer" && typeof o.author === "string") out.push(o as Cite);
    for (const x of Object.values(o)) answerCites(x, out);
  }
  return out;
}

describe("demo fixture answer citations", () => {
  const cites = answerCites(DEMO_EVENTS);

  it("finds the brief and offer-flag answer citations", () => {
    expect(cites.length).toBeGreaterThanOrEqual(3);
  });

  it("use the role label and phrase, not a name", () => {
    for (const c of cites) {
      expect(c.author).toBe("Insider at Lumen Skincare");
      expect(c.authorPhrase).toBe("an insider at Lumen Skincare");
    }
  });

  it("no '(insider)' author label is left anywhere in the fixture events", () => {
    expect(JSON.stringify(DEMO_EVENTS)).not.toMatch(/\(insider\)/);
  });
});
