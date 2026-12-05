/**
 * "What the AI did" strip (board and /admin): short plain-word labels for each ai.step, in
 * pipeline order, and honest source words for each step's popover card. Pure; unit-tested.
 */
import type { AiStep, AiStepName, AiStepSource } from "@/lib/api/contracts";

/** Pipeline order on screen, whatever order the events arrived in. */
const ORDER: readonly AiStepName[] = ["parseTarget", "matchEvidence", "designQuestions", "synthesizeBrief", "grounding", "checkOffer"];

/** Honest source words: a live call, real model output from the cache, a demo template, or plain code. */
export const AI_SOURCE_LABEL: Record<AiStepSource, string> = {
  model: "live",
  cache: "cached",
  demo: "demo",
  code: "code",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The step's count: its details, else the first number in its summary ("Drafted 6 lines"). */
function count(s: AiStep): number {
  if (s.details.length) return s.details.length;
  const m = s.summary.match(/\d+/);
  return m ? Number(m[0]) : 0;
}

/** "invoices" when every matched record is an invoice, else "records". */
function recordNoun(s: AiStep): [string, string] {
  const kinds = ["invoice", "email", "post"] as const;
  const kind = kinds.find((k) => s.details.length > 0 && s.details.every((d) => d.text.toLowerCase().startsWith(k)));
  return kind ? [kind, `${kind}s`] : ["record", "records"];
}

/**
 * One short label per step for the strip. `short` is the narrow-projector form (below 1400 px)
 * that keeps the whole row on one line at 1280 even with a "(demo)" tag. The board's strip
 * keeps the full "Drafted N lines" at every width (it fits at 1280), so only the other steps
 * use their short form there.
 */
export function aiStepLabel(s: AiStep, short = false): string {
  const n = count(s);
  switch (s.step) {
    case "parseTarget":
      return short ? "Read brand" : "Read the brand";
    case "matchEvidence": {
      const [one, many] = recordNoun(s);
      return `Matched ${plural(n, one, many)}`;
    }
    case "designQuestions":
      return `Wrote ${plural(n, "question")}`;
    case "synthesizeBrief":
      // The strip shows the full label at every width (see above); the short form is not on screen.
      return short ? `Drafted ${n}` : `Drafted ${plural(n, "line")}`;
    case "grounding":
      // Only the listed lines count: the summary also mentions how many were kept.
      if (!s.details.length) return short ? "All cited" : "Every line cited";
      return short ? `Dropped ${s.details.length} unsourced` : `Dropped ${plural(s.details.length, "line")} with no source`;
    case "checkOffer":
      return `Checked ${plural(n, "claim")}`;
  }
}

/** Where a step's output came from, in plain words (the step's popover card on the board and /admin). */
export const AI_SOURCE_DETAIL: Record<AiStepSource, string> = {
  model: "Live: the model ran just now.",
  cache: "Cached: real model output, saved earlier.",
  demo: "Demo: a prepared answer, no model call.",
  code: "Checked by code, not the model.",
};

/** Latest step of each kind, in pipeline order. */
export function orderedSteps(steps: readonly AiStep[]): AiStep[] {
  const latest = new Map<AiStepName, AiStep>();
  for (const s of steps) latest.set(s.step, s);
  return ORDER.flatMap((name) => {
    const s = latest.get(name);
    return s ? [s] : [];
  });
}

/** One label for the whole strip when every step shares a source, else null (label each step). */
export function sharedSource(steps: readonly AiStep[]): string | null {
  const sources = new Set(steps.filter((s) => s.source !== "code").map((s) => s.source));
  if (sources.size !== 1) return null;
  return AI_SOURCE_LABEL[[...sources][0]];
}

/** One line for /admin: where this check's AI output came from ("All cached (5 steps)", "3 cached, 2 live"). */
export function aiSourceSummary(steps: readonly AiStep[]): string {
  const model = orderedSteps(steps).filter((s) => s.source !== "code");
  if (!model.length) return "No AI steps yet";
  const shared = sharedSource(model);
  if (shared) return `All ${shared} (${model.length} ${model.length === 1 ? "step" : "steps"})`;
  const counts = new Map<string, number>();
  for (const s of model) counts.set(AI_SOURCE_LABEL[s.source], (counts.get(AI_SOURCE_LABEL[s.source]) ?? 0) + 1);
  return [...counts].map(([label, n]) => `${n} ${label}`).join(", ");
}

/** True when every model step came from demo templates: the board then says "(demo)" out loud. */
export function isDemoOnly(steps: readonly AiStep[]): boolean {
  return sharedSource(steps) === AI_SOURCE_LABEL.demo;
}

/**
 * Mixed sources: the brief step says "(demo)" right after itself when it fell back to a demo
 * template. When every step is demo, only the strip's own label says so ("AI (demo):"), never both.
 */
export function showsStepDemoTag(step: AiStep, steps: readonly AiStep[]): boolean {
  return step.step === "synthesizeBrief" && step.source === "demo" && !isDemoOnly(steps);
}
