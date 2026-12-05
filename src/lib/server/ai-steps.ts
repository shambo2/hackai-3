// "What the AI did" (ai.step events, Block 3). Runs an LLM call and reports honestly where
// its output came from: the LLM engine logs one metadata event per call (provider "cache",
// "demo", or the live transport), so we tap the configured logger and read the provider of
// the call's final "ok" log inside an AsyncLocalStorage scope. Nothing in src/lib/llm changes.
import { AsyncLocalStorage } from "node:async_hooks";
import type { AiStep, AiStepDetail, AiStepName, AiStepSource } from "@/lib/api/contracts";
import { clipText } from "@/lib/db/field-caps";
import type { Db } from "@/lib/db/open";
import { configureLlm, getLlmRuntime } from "@/lib/llm";
import { emit } from "./emit";

type LogFn = ReturnType<typeof getLlmRuntime>["logger"];
type Tapped = LogFn & { __aiStepTap?: true };

interface Scope {
  sources: AiStepSource[];
}

const als = new AsyncLocalStorage<Scope>();

function sourceOf(provider: string): AiStepSource {
  if (provider === "cache") return "cache";
  if (provider === "demo") return "demo";
  return "model";
}

/** Wrap the current LLM logger once (re-wraps if something replaced it, e.g. tests). */
function ensureTap(): void {
  const current = getLlmRuntime().logger as Tapped;
  if (current.__aiStepTap) return;
  const inner = current;
  const tapped: Tapped = (event) => {
    const scope = als.getStore();
    if (scope && event.outcome === "ok") scope.sources.push(sourceOf(event.provider));
    inner(event);
  };
  tapped.__aiStepTap = true;
  configureLlm({ logger: tapped });
}

/**
 * Run one LLM call and return its value plus the source of its output. When the engine
 * logged nothing (should not happen), the source is null and callers skip the step rather
 * than guess.
 */
export async function withAiSource<T>(run: () => Promise<T>): Promise<{ value: T; source: AiStepSource | null }> {
  ensureTap();
  const scope: Scope = { sources: [] };
  const value = await als.run(scope, run);
  return { value, source: scope.sources.at(-1) ?? null };
}

const clip = (s: string, max: number) => clipText(s, max) ?? "";

/** Build + emit one ai.step. `id` must be unique within the check (upsert key). */
export function emitAiStep(
  db: Db,
  checkId: string,
  step: { id: string; step: AiStepName; source: AiStepSource; summary: string; details?: AiStepDetail[] },
  at: Date = new Date(),
): AiStep {
  const payload: AiStep = {
    id: step.id,
    step: step.step,
    source: step.source,
    summary: clip(step.summary, 200) || step.step,
    details: (step.details ?? [])
      .filter((d) => d.text.trim())
      .slice(0, 12)
      .map((d) => ({ text: clip(d.text, 200), reason: d.reason == null ? null : clip(d.reason, 200) })),
    at: at.toISOString(),
  };
  emit(db, checkId, "ai.step", { step: payload }, payload.at);
  return payload;
}

/** True once this check has an ai.step with this id (steps emitted once per check, e.g. designQuestions). */
export function hasAiStep(db: Db, checkId: string, id: string): boolean {
  return Boolean(
    db
      .prepare("SELECT 1 FROM events WHERE check_id = ? AND type = 'ai.step' AND json_extract(payload_json, '$.step.id') = ? LIMIT 1")
      .get(checkId, id),
  );
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
