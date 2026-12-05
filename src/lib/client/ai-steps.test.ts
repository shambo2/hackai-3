import { describe, expect, it } from "vitest";
import type { AiStep } from "@/lib/api/contracts";
import { DEMO_EVENTS } from "@/lib/api/demo-fixture";
import { withAiSource } from "./fixture";
import { aiSourceSummary, aiStepLabel, isDemoOnly, orderedSteps, sharedSource, showsStepDemoTag } from "./ai-steps";

const at = "2026-12-06T15:00:00.000Z";
const step = (p: Partial<AiStep> & Pick<AiStep, "step">): AiStep => ({
  id: `ai_${p.step}`,
  source: "cache",
  summary: "x",
  details: [],
  at,
  ...p,
});
const d = (text: string, reason: string | null = null) => ({ text, reason });

describe("ai-steps", () => {
  it("labels each step in plain words with its count", () => {
    expect(aiStepLabel(step({ step: "parseTarget" }))).toBe("Read the brand");
    expect(aiStepLabel(step({ step: "matchEvidence", details: [d("Invoice to Lumen Beauty Inc.", "same brand"), d("Invoice #2"), d("invoice 3")] }))).toBe("Matched 3 invoices");
    expect(aiStepLabel(step({ step: "matchEvidence", details: [d("Invoice to Lumen"), d("Email from Dana")] }))).toBe("Matched 2 records");
    expect(aiStepLabel(step({ step: "matchEvidence", details: [d("Post for Lumen")] }))).toBe("Matched 1 post");
    expect(aiStepLabel(step({ step: "designQuestions", details: [d("a"), d("b"), d("c"), d("d")] }))).toBe("Wrote 4 questions");
    expect(aiStepLabel(step({ step: "synthesizeBrief", summary: "Drafted 6 lines" }))).toBe("Drafted 6 lines");
    expect(aiStepLabel(step({ step: "grounding", source: "code", details: [d("Lumen loves you", "No source")] }))).toBe("Dropped 1 line with no source");
    expect(aiStepLabel(step({ step: "grounding", source: "code", summary: "Checked every citation: all 6 lines cite a real answer or record" }))).toBe("Every line cited");
    expect(aiStepLabel(step({ step: "checkOffer", details: [d("1"), d("2"), d("3"), d("4"), d("5"), d("6")] }))).toBe("Checked 6 claims");
  });

  it("orders steps by the pipeline and keeps the latest of each kind", () => {
    const steps = [
      step({ step: "checkOffer", id: "o1", summary: "Checked 2 claims" }),
      step({ step: "parseTarget" }),
      step({ step: "checkOffer", id: "o2", summary: "Checked 6 claims" }),
      step({ step: "matchEvidence" }),
    ];
    const out = orderedSteps(steps);
    expect(out.map((s) => s.step)).toEqual(["parseTarget", "matchEvidence", "checkOffer"]);
    expect(out[2].id).toBe("o2");
  });

  it("one honest source label when the model steps agree; code steps never count", () => {
    expect(sharedSource([step({ step: "parseTarget", source: "cache" }), step({ step: "grounding", source: "code" })])).toBe("cached");
    expect(sharedSource([step({ step: "parseTarget", source: "model" })])).toBe("live");
    expect(sharedSource([step({ step: "parseTarget", source: "demo" }), step({ step: "matchEvidence", source: "model" })])).toBeNull();
    expect(sharedSource([])).toBeNull();
  });
});

describe("aiSourceSummary (/admin)", () => {
  it("says where the AI output came from", () => {
    expect(aiSourceSummary([])).toBe("No AI steps yet");
    expect(aiSourceSummary([step({ step: "parseTarget" }), step({ step: "matchEvidence" }), step({ step: "grounding", source: "code" })])).toBe("All cached (2 steps)");
    expect(aiSourceSummary([step({ step: "parseTarget", source: "demo" }), step({ step: "matchEvidence", source: "model" }), step({ step: "checkOffer", source: "model" })])).toBe("1 demo, 2 live");
  });
});

describe("isDemoOnly (visible '(demo)' tag)", () => {
  it("is true only when every model step is a demo template", () => {
    expect(isDemoOnly([step({ step: "parseTarget", source: "demo" }), step({ step: "grounding", source: "code" })])).toBe(true);
    expect(isDemoOnly([step({ step: "parseTarget", source: "demo" }), step({ step: "matchEvidence", source: "cache" })])).toBe(false);
    expect(isDemoOnly([step({ step: "parseTarget", source: "cache" })])).toBe(false);
    expect(isDemoOnly([step({ step: "parseTarget", source: "model" })])).toBe(false);
    expect(isDemoOnly([])).toBe(false);
  });
});

describe("showsStepDemoTag (brief fell back to demo)", () => {
  it("tags the brief step only when sources are mixed", () => {
    const brief = step({ step: "synthesizeBrief", source: "demo" });
    const mixed = [step({ step: "parseTarget", source: "cache" }), step({ step: "matchEvidence", source: "cache" }), brief];
    expect(showsStepDemoTag(brief, mixed)).toBe(true);
    expect(showsStepDemoTag(mixed[0], mixed)).toBe(false);
    const allDemo = [step({ step: "parseTarget", source: "demo" }), brief, step({ step: "grounding", source: "code" })];
    expect(showsStepDemoTag(brief, allDemo)).toBe(false);
    expect(isDemoOnly(allDemo)).toBe(true);
    const cachedBrief = step({ step: "synthesizeBrief", source: "cache" });
    expect(showsStepDemoTag(cachedBrief, [step({ step: "parseTarget", source: "demo" }), cachedBrief])).toBe(false);
  });
});

describe("short labels (below 1400 px, one line at 1280)", () => {
  it("shortens the long steps", () => {
    expect(aiStepLabel(step({ step: "parseTarget" }), true)).toBe("Read brand");
    expect(aiStepLabel(step({ step: "synthesizeBrief", summary: "Drafted 7 lines" }), true)).toBe("Drafted 7");
    expect(aiStepLabel(step({ step: "grounding", source: "code", details: [d("x", "No source")] }), true)).toBe("Dropped 1 unsourced");
    expect(aiStepLabel(step({ step: "grounding", source: "code" }), true)).toBe("All cited");
  });
});

describe("fixture ?aiSource hook", () => {
  const sources = (mode: Parameters<typeof withAiSource>[1]) =>
    withAiSource(DEMO_EVENTS, mode).flatMap((e) => (e.type === "ai.step" ? [[e.payload.step.step, e.payload.step.source]] : []));
  it("demo turns every model step into a demo template; code stays code", () => {
    const s = sources("demo");
    expect(s.filter(([n]) => n !== "grounding").every(([, src]) => src === "demo")).toBe(true);
    expect(s.find(([n]) => n === "grounding")?.[1]).toBe("code");
  });
  it("demo-brief changes only the brief step", () => {
    const s = sources("demo-brief");
    expect(s.find(([n]) => n === "synthesizeBrief")?.[1]).toBe("demo");
    expect(s.find(([n]) => n === "parseTarget")?.[1]).toBe("cache");
  });
  it("no mode leaves the fixture alone", () => {
    expect(withAiSource(DEMO_EVENTS, null)).toEqual(DEMO_EVENTS);
  });
});
