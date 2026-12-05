/**
 * Privacy-safe logging for LLM calls. Only metadata: call name, model, provider,
 * cache key prefix, latency, cache hit, token counts, outcome/error code.
 * Never keys, headers, prompts, answers or model output.
 */

export interface LlmLogEvent {
  call: string;
  model: string;
  provider: "cache" | "demo" | string;
  keyPrefix: string;
  latencyMs: number;
  cacheHit: boolean;
  outcome: "ok" | "error" | "retry" | "repair";
  errorCode?: string;
  promptTokens?: number;
  completionTokens?: number;
}

export type LlmLogger = (event: LlmLogEvent) => void;

export const consoleLlmLogger: LlmLogger = (event) => {
  if (process.env.NODE_ENV === "test") return;
  console.info(`[llm] ${JSON.stringify(event)}`);
};
