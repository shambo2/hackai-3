import "server-only";
/**
 * LLM configuration, read lazily from env at call time (never at import time,
 * so `next build` works without a key). The API key value is never logged or
 * included in error messages.
 */

/** Default quality model (synthesis, offer check, intro). Override with OPENROUTER_MODEL. */
export const DEFAULT_MODEL = "openai/gpt-6.2-sol";
/** Default cheap/fast model (parse, questions, evidence matching). Override with OPENROUTER_MODEL_FAST. */
export const DEFAULT_MODEL_FAST = "openai/gpt-6-luna";
/** Default local model when OLLAMA_BASE_URL is set. Override with OLLAMA_MODEL. */
export const DEFAULT_OLLAMA_MODEL = "qwen3:8b";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export interface LlmConfig {
  demoMode: boolean;
  /** Present only if OPENROUTER_API_KEY is set. Never log this. */
  apiKey: string | undefined;
  model: string;
  modelFast: string;
  /** Per-attempt timeout in ms. */
  timeoutMs: number;
  /** Extra attempts after the first on 429/5xx/timeout/network errors. */
  retries: number;
  /** OpenAI-compatible Ollama endpoint, e.g. http://localhost:11434/v1. Enables fallback when set. */
  ollamaBaseUrl: string | undefined;
  ollamaModel: string;
}

type Env = Record<string, string | undefined>;

function nonEmpty(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

export function isTruthyFlag(v: string | undefined): boolean {
  const t = v?.trim().toLowerCase();
  return t === "1" || t === "true" || t === "yes" || t === "on";
}

function intFrom(v: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number.parseInt(v ?? "", 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function readLlmConfig(env: Env = process.env): LlmConfig {
  return {
    demoMode: isTruthyFlag(env.DEMO_MODE),
    apiKey: nonEmpty(env.OPENROUTER_API_KEY),
    model: nonEmpty(env.OPENROUTER_MODEL) ?? DEFAULT_MODEL,
    modelFast: nonEmpty(env.OPENROUTER_MODEL_FAST) ?? nonEmpty(env.OPENROUTER_MODEL) ?? DEFAULT_MODEL_FAST,
    timeoutMs: intFrom(env.LLM_TIMEOUT_MS, 20_000, 1_000, 120_000),
    retries: intFrom(env.LLM_RETRIES, 1, 0, 3),
    ollamaBaseUrl: nonEmpty(env.OLLAMA_BASE_URL),
    ollamaModel: nonEmpty(env.OLLAMA_MODEL) ?? DEFAULT_OLLAMA_MODEL,
  };
}
