import "server-only";
/**
 * Chat transport: a thin interface over an OpenAI-compatible chat endpoint
 * (OpenRouter primary, optional Ollama fallback). Tests inject a mock transport;
 * the engine never touches the SDK directly.
 */
import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
} from "openai";
import { OPENROUTER_BASE_URL, type LlmConfig } from "./config";
import { LlmError } from "./errors";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  /** response_format json_schema name (a-z, 0-9, _ -). */
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  timeoutMs: number;
  signal: AbortSignal;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
}

export interface ChatResponse {
  content: string;
  usage?: ChatUsage;
}

export interface ChatTransport {
  readonly provider: string;
  /** Model this transport should use for a given tier; lets Ollama ignore OpenRouter ids. */
  modelFor(tier: "quality" | "fast", config: LlmConfig): string;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

export type TransportErrorKind = "timeout" | "rate_limit" | "server" | "client" | "network";

/** Normalized transport failure. `retryable` drives the engine's retry loop. */
export class TransportError extends Error {
  readonly kind: TransportErrorKind;
  readonly status: number | undefined;

  constructor(kind: TransportErrorKind, message: string, status?: number) {
    super(message);
    this.name = "TransportError";
    this.kind = kind;
    this.status = status;
  }

  get retryable(): boolean {
    return this.kind !== "client";
  }
}

/** Map SDK errors to TransportError without copying response bodies (may echo prompts). */
export function toTransportError(err: unknown): TransportError {
  if (err instanceof TransportError) return err;
  if (err instanceof APIConnectionTimeoutError || err instanceof APIUserAbortError) {
    return new TransportError("timeout", "request timed out");
  }
  if (err instanceof APIConnectionError) return new TransportError("network", "connection error");
  if (err instanceof APIError) {
    const status = err.status;
    if (status === 429) return new TransportError("rate_limit", "rate limited", 429);
    if (typeof status === "number" && status >= 500) return new TransportError("server", `server error ${status}`, status);
    if (typeof status === "number" && (status === 408 || status === 409)) {
      return new TransportError("server", `retryable status ${status}`, status);
    }
    return new TransportError("client", `request rejected (${status ?? "unknown"})`, status);
  }
  if (err instanceof Error && err.name === "AbortError") return new TransportError("timeout", "request aborted");
  return new TransportError("network", "unknown transport failure");
}

function createOpenAiCompatibleTransport(opts: {
  provider: string;
  baseURL: string;
  apiKey: string;
  modelFor: ChatTransport["modelFor"];
}): ChatTransport {
  const client = new OpenAI({ baseURL: opts.baseURL, apiKey: opts.apiKey, maxRetries: 0 });
  return {
    provider: opts.provider,
    modelFor: opts.modelFor,
    async chat(req: ChatRequest): Promise<ChatResponse> {
      try {
        const res = await client.chat.completions.create(
          {
            model: req.model,
            messages: req.messages,
            temperature: 0.2,
            response_format: {
              type: "json_schema",
              json_schema: { name: req.schemaName, schema: req.jsonSchema, strict: false },
            },
          },
          { timeout: req.timeoutMs, signal: req.signal, maxRetries: 0 },
        );
        const content = res.choices[0]?.message?.content ?? "";
        return {
          content,
          usage: res.usage
            ? { promptTokens: res.usage.prompt_tokens, completionTokens: res.usage.completion_tokens }
            : undefined,
        };
      } catch (err) {
        throw toTransportError(err);
      }
    },
  };
}

/** OpenRouter via the OpenAI SDK. Throws LlmError("config") naming the variable if the key is missing. */
export function createOpenRouterTransport(config: LlmConfig): ChatTransport {
  if (!config.apiKey) {
    throw new LlmError(
      "config",
      "OPENROUTER_API_KEY is not set. Add it to .env.local, or set DEMO_MODE=true to serve cached demo outputs.",
    );
  }
  return createOpenAiCompatibleTransport({
    provider: "openrouter",
    baseURL: OPENROUTER_BASE_URL,
    apiKey: config.apiKey,
    modelFor: (tier, c) => (tier === "fast" ? c.modelFast : c.model),
  });
}

/** Local Ollama (OpenAI-compatible /v1). Returns undefined when OLLAMA_BASE_URL is unset. */
export function createOllamaTransport(config: LlmConfig): ChatTransport | undefined {
  if (!config.ollamaBaseUrl) return undefined;
  return createOpenAiCompatibleTransport({
    provider: "ollama",
    baseURL: config.ollamaBaseUrl,
    apiKey: "ollama", // Ollama ignores the key; the SDK requires a non-empty string.
    modelFor: (_tier, c) => c.ollamaModel,
  });
}
