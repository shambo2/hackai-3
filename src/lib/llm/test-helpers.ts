/** Test-only helpers: a scripted mock transport and a fixed config. No network. */
import type { ChatRequest, ChatResponse, ChatTransport } from "./client";
import type { LlmConfig } from "./config";
import { MemoryLlmCache } from "./cache";
import { configureLlm } from "./engine";
import type { LlmLogEvent } from "./logger";

export type Scripted = string | object | Error | ((req: ChatRequest) => Promise<ChatResponse>);

export interface MockTransport extends ChatTransport {
  requests: ChatRequest[];
}

export function mockTransport(script: Scripted[], provider = "mock"): MockTransport {
  const requests: ChatRequest[] = [];
  let i = 0;
  return {
    provider,
    requests,
    modelFor: (tier, c) => (provider === "ollama" ? c.ollamaModel : tier === "fast" ? c.modelFast : c.model),
    async chat(req) {
      requests.push(req);
      const step = script[Math.min(i++, script.length - 1)];
      if (step === undefined) throw new Error("mock transport: empty script");
      if (step instanceof Error) throw step;
      if (typeof step === "function") return step(req);
      const content = typeof step === "string" ? step : JSON.stringify(step);
      return { content, usage: { promptTokens: 10, completionTokens: 5 } };
    },
  };
}

export const TEST_CONFIG: LlmConfig = {
  demoMode: false,
  apiKey: "test-key-not-real",
  model: "test/quality",
  modelFast: "test/fast",
  timeoutMs: 1000,
  retries: 1,
  ollamaBaseUrl: undefined,
  ollamaModel: "test-local",
};

export function setupRuntime(opts: {
  config?: Partial<LlmConfig>;
  primary?: ChatTransport;
  fallback?: ChatTransport;
} = {}) {
  const cache = new MemoryLlmCache();
  const logs: LlmLogEvent[] = [];
  const sleeps: number[] = [];
  configureLlm({
    cache,
    config: { ...TEST_CONFIG, ...opts.config },
    transports: { primary: opts.primary, fallback: opts.fallback },
    logger: (e) => logs.push(e),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { cache, logs, sleeps };
}
