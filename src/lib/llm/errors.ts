/**
 * Typed errors for the LLM layer. Callers branch on `code`, never on message text.
 * Messages never contain secrets, prompts or user answers.
 */

export type LlmErrorCode =
  /** Missing/invalid configuration (e.g. OPENROUTER_API_KEY not set outside DEMO_MODE). */
  | "config"
  /** The caller passed input that fails the call's input schema. */
  | "invalid_input"
  /** The provider did not answer within the per-call timeout (after retries). */
  | "timeout"
  /** The provider kept returning 429 (after retries). */
  | "rate_limited"
  /** Any other provider/network failure (5xx, 4xx, connection). */
  | "upstream"
  /** The model's output failed the zod schema even after one repair retry. */
  | "schema"
  /** DEMO_MODE is on and there is no cached output or fixture for this input. */
  | "demo_miss";

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly call: string | undefined;
  readonly status: number | undefined;

  constructor(
    code: LlmErrorCode,
    message: string,
    opts: { call?: string; status?: number; cause?: unknown } = {},
  ) {
    super(message, opts.cause !== undefined ? { cause: opts.cause } : undefined);
    this.name = "LlmError";
    this.code = code;
    this.call = opts.call;
    this.status = opts.status;
  }
}

export function isLlmError(err: unknown): err is LlmError {
  return err instanceof LlmError;
}
