/**
 * The structured-call engine shared by all 6 calls:
 *   validate input -> cache -> (DEMO_MODE: fixture or demo_miss) ->
 *   provider (timeout + retry on 429/5xx/timeout/network) -> JSON + zod ->
 *   one schema-repair retry -> optional Ollama fallback -> cache write.
 */
import { z } from "zod";
import {
  hasActiveAlias,
  judgeAliasesFromDb,
  maskNames,
  restoreNames,
  tokensInInput,
  type NameAlias,
} from "./aliases";
import { cacheKey, MemoryLlmCache, SqliteLlmCache, type LlmCache } from "./cache";
import {
  createOllamaTransport,
  createOpenRouterTransport,
  TransportError,
  type ChatMessage,
  type ChatTransport,
  type ChatUsage,
} from "./client";
import { readLlmConfig, type LlmConfig } from "./config";
import { LlmError } from "./errors";
import { consoleLlmLogger, type LlmLogger } from "./logger";
import type { PromptDef } from "./prompts/shared";

export type CallName =
  | "parseTarget"
  | "designQuestions"
  | "matchEvidence"
  | "synthesizeBrief"
  | "checkOffer"
  | "draftIntro"
  // Managers feature: own call names, so manager keys never collide with brand keys.
  | "synthesizeManagerBrief"
  | "checkManagerOffer"
  | "draftReferralIntro"
  | "draftManagerIntro";

export interface CallSpec<I, O> {
  name: CallName;
  tier: "quality" | "fast";
  prompt: PromptDef<I>;
  inputSchema: z.ZodType<I>;
  outputSchema: z.ZodType<O>;
  /** Input-dependent checks (e.g. ids must exist). Return a problem string to trigger repair. */
  validate?: (output: O, input: I) => string | null;
  /** DEMO_MODE fixture resolver; undefined result = miss. */
  demo: (input: I) => unknown;
  /** Mask judge display names in the input (cache key + prompt) and restore them in the
   *  output (see aliases.ts). `addressed` gets the masked input and returns the token of the
   *  person a bare first name refers to ("Hi Judge,"); default: the only token in the input. */
  names?: { addressed?: (input: I) => string | null | undefined };
}

export interface LlmRuntime {
  cache: LlmCache;
  logger: LlmLogger;
  /** Override env config (tests, scripts). */
  config?: LlmConfig;
  /** Override transports (tests). When unset they are built from config. */
  transports?: { primary?: ChatTransport; fallback?: ChatTransport };
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  /** Current judge names for `spec.names` calls. Unset: read from the SqliteLlmCache's DB
   *  (creators table), or none for an in-memory cache. */
  nameAliases?: () => NameAlias[];
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function defaultRuntime(): LlmRuntime {
  return { cache: new MemoryLlmCache(), logger: consoleLlmLogger, sleep: realSleep, now: () => Date.now() };
}

let runtime: LlmRuntime = defaultRuntime();

/** Patch the runtime, e.g. `configureLlm({ cache: new SqliteLlmCache(db) })` at server start. */
export function configureLlm(patch: Partial<LlmRuntime>): void {
  runtime = { ...runtime, ...patch };
}

/** Restore defaults (fresh in-memory cache, env config, real transports). */
export function resetLlmRuntime(): void {
  runtime = defaultRuntime();
}

export function getLlmRuntime(): Readonly<LlmRuntime> {
  return runtime;
}

const jsonSchemaCache = new WeakMap<object, Record<string, unknown>>();

export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  let js = jsonSchemaCache.get(schema);
  if (!js) {
    js = z.toJSONSchema(schema, { unrepresentable: "any" }) as Record<string, unknown>;
    delete js.$schema;
    jsonSchemaCache.set(schema, js);
  }
  return js;
}

/** Strip optional ```json fences and surrounding prose before JSON.parse. */
export function extractJson(content: string): unknown {
  let t = content.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) t = fence[1].trim();
  if (!t.startsWith("{") && !t.startsWith("[")) {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) t = t.slice(start, end + 1);
  }
  return JSON.parse(t) as unknown;
}

function summarizeIssues(err: z.ZodError): string {
  return err.issues
    .slice(0, 10)
    .map((i) => `- ${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`)
    .join("\n");
}

type CheckResult<O> = { ok: true; value: O } | { ok: false; problems: string };

function checkOutput<I, O>(spec: CallSpec<I, O>, raw: unknown, input: I): CheckResult<O> {
  const parsed = spec.outputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: summarizeIssues(parsed.error) };
  const extra = spec.validate?.(parsed.data, input) ?? null;
  if (extra) return { ok: false, problems: `- ${extra}` };
  return { ok: true, value: parsed.data };
}

function transportToLlmError(err: TransportError, call: string): LlmError {
  switch (err.kind) {
    case "timeout":
      return new LlmError("timeout", `${call}: model did not answer in time`, { call });
    case "rate_limit":
      return new LlmError("rate_limited", `${call}: rate limited by provider`, { call, status: err.status });
    default:
      return new LlmError("upstream", `${call}: provider error (${err.kind}${err.status ? ` ${err.status}` : ""})`, {
        call,
        status: err.status,
      });
  }
}

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      ctrl.abort();
      reject(new TransportError("timeout", "request timed out"));
    }, ms);
  });
  try {
    return await Promise.race([run(ctrl.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface Attempt {
  content: string;
  usage?: ChatUsage;
}

async function chatWithRetry(
  rt: LlmRuntime,
  cfg: LlmConfig,
  transport: ChatTransport,
  model: string,
  spec: CallSpec<unknown, unknown>,
  messages: ChatMessage[],
  keyPrefix: string,
): Promise<Attempt> {
  const attempts = 1 + cfg.retries;
  let last: TransportError | undefined;
  for (let i = 0; i < attempts; i++) {
    const started = rt.now();
    try {
      return await withTimeout(
        (signal) =>
          transport.chat({
            model,
            messages,
            schemaName: spec.name,
            jsonSchema: toJsonSchema(spec.outputSchema),
            timeoutMs: cfg.timeoutMs,
            signal,
          }),
        cfg.timeoutMs,
      );
    } catch (err) {
      last = err instanceof TransportError ? err : new TransportError("network", "transport failure");
      const willRetry = last.retryable && i < attempts - 1;
      rt.logger({
        call: spec.name,
        model,
        provider: transport.provider,
        keyPrefix,
        latencyMs: rt.now() - started,
        cacheHit: false,
        outcome: willRetry ? "retry" : "error",
        errorCode: last.kind,
      });
      if (!willRetry) break;
      const backoff = last.kind === "rate_limit" ? 1500 * (i + 1) : 400 * (i + 1);
      await rt.sleep(backoff);
    }
  }
  throw transportToLlmError(last ?? new TransportError("network", "no attempt"), spec.name);
}

async function callProvider<I, O>(
  rt: LlmRuntime,
  cfg: LlmConfig,
  transport: ChatTransport,
  spec: CallSpec<I, O>,
  input: I,
  keyPrefix: string,
): Promise<O> {
  const model = transport.modelFor(spec.tier, cfg);
  const messages: ChatMessage[] = [
    { role: "system", content: spec.prompt.system },
    { role: "user", content: spec.prompt.user(input) },
  ];
  const genericSpec = spec as unknown as CallSpec<unknown, unknown>;
  for (let repair = 0; repair < 2; repair++) {
    const started = rt.now();
    const res = await chatWithRetry(rt, cfg, transport, model, genericSpec, messages, keyPrefix);
    let check: CheckResult<O>;
    try {
      check = checkOutput(spec, extractJson(res.content), input);
    } catch {
      check = { ok: false, problems: "- (root): reply was not valid JSON" };
    }
    rt.logger({
      call: spec.name,
      model,
      provider: transport.provider,
      keyPrefix,
      latencyMs: rt.now() - started,
      cacheHit: false,
      outcome: check.ok ? "ok" : repair === 0 ? "repair" : "error",
      errorCode: check.ok ? undefined : "schema",
      promptTokens: res.usage?.promptTokens,
      completionTokens: res.usage?.completionTokens,
    });
    if (check.ok) return check.value;
    if (repair === 0) {
      messages.push(
        { role: "assistant", content: res.content },
        {
          role: "user",
          content: [
            "Your reply did not match the required JSON schema. Problems:",
            check.problems,
            "Reply again with only the corrected JSON object. Keep everything that was already correct.",
          ].join("\n"),
        },
      );
    }
  }
  throw new LlmError("schema", `${spec.name}: model output failed validation after one repair retry`, {
    call: spec.name,
  });
}

/** The judge aliases in force for this runtime (see `LlmRuntime.nameAliases`). */
export function currentNameAliases(rt: Readonly<LlmRuntime> = runtime): NameAlias[] {
  if (rt.nameAliases) return rt.nameAliases();
  return rt.cache instanceof SqliteLlmCache ? judgeAliasesFromDb(rt.cache.db) : [];
}

/**
 * The input actually hashed and sent to the model, plus the function that maps an output
 * back to real names. Identity for calls without `spec.names` or when no judge is renamed.
 */
export function prepareInput<I, O>(
  spec: CallSpec<I, O>,
  input: I,
  aliases: readonly NameAlias[],
): { input: I; restore: (out: O) => O } {
  if (!spec.names || !hasActiveAlias(aliases)) return { input, restore: (o) => o };
  const masked = maskNames(input, aliases);
  const present = tokensInInput(masked, aliases);
  const addressed = spec.names.addressed?.(masked) ?? (present.length === 1 ? present[0] : undefined);
  return {
    input: masked,
    restore: (o) => fitToSchema(spec.outputSchema, restoreNames(o, aliases, { addressed: addressed ?? undefined }), o),
  };
}

/**
 * Restoring a long name in place of a 7-character token can push a string past its schema cap
 * (and break the event payload downstream). Clip each over-long string to its max and re-check;
 * if it still does not fit, keep the validated token output. Never throws.
 */
export function fitToSchema<O>(schema: z.ZodType<O>, restored: O, fallback: O): O {
  let value: unknown = restored;
  for (let pass = 0; pass < 3; pass++) {
    const parsed = schema.safeParse(value);
    if (parsed.success) return parsed.data;
    const tooLong = parsed.error.issues.filter(
      (i): i is typeof i & { maximum: number | bigint } => i.code === "too_big" && i.origin === "string",
    );
    if (tooLong.length !== parsed.error.issues.length) break;
    value = structuredClone(value);
    for (const issue of tooLong) clipAt(value, issue.path, Number(issue.maximum));
  }
  return fallback;
}

function clipAt(root: unknown, path: readonly PropertyKey[], max: number): void {
  if (path.length === 0) return;
  let parent = root as Record<PropertyKey, unknown>;
  for (const key of path.slice(0, -1)) {
    const next = parent?.[key];
    if (next === null || typeof next !== "object") return;
    parent = next as Record<PropertyKey, unknown>;
  }
  const last = path[path.length - 1] as PropertyKey;
  const s = parent?.[last];
  if (typeof s !== "string" || s.length <= max) return;
  // Cut at the last space that fits, then add an ellipsis, so no word is chopped mid-way.
  const room = Math.max(1, max - 1);
  const cut = s.slice(0, room);
  const space = cut.lastIndexOf(" ");
  parent[last] = `${(space > room * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Run one structured call. Returns the validated (wrapped) output object. */
export async function runStructured<I, O>(spec: CallSpec<I, O>, rawInput: unknown): Promise<O> {
  const rt = runtime;
  const parsedInput = spec.inputSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    throw new LlmError("invalid_input", `${spec.name}: invalid input\n${summarizeIssues(parsedInput.error)}`, {
      call: spec.name,
    });
  }
  // Judge names are swapped for fixed tokens before hashing and restored on every return path.
  const { input, restore } = prepareInput(spec, parsedInput.data, spec.names ? currentNameAliases(rt) : []);
  const cfg = rt.config ?? readLlmConfig();
  const model = spec.tier === "fast" ? cfg.modelFast : cfg.model;
  const key = cacheKey(spec.name, model, spec.prompt.version, input);
  const keyPrefix = key.slice(0, 10);
  const started = rt.now();

  // 1. cache (works in DEMO_MODE too: `llm:warm` pre-fills it with real model output)
  const cached = await rt.cache.get(key);
  if (cached !== undefined) {
    const check = checkOutput(spec, cached, input);
    if (check.ok) {
      rt.logger({ call: spec.name, model, provider: "cache", keyPrefix, latencyMs: rt.now() - started, cacheHit: true, outcome: "ok" });
      return restore(check.value);
    }
  }

  // 2. DEMO_MODE: fixtures only, never the network
  if (cfg.demoMode) {
    const fx = spec.demo(input);
    const check = fx === undefined ? undefined : checkOutput(spec, fx, input);
    if (!check || !check.ok) {
      rt.logger({
        call: spec.name, model, provider: "demo", keyPrefix, latencyMs: rt.now() - started, cacheHit: false,
        outcome: "error", errorCode: check ? "demo_fixture_invalid" : "demo_miss",
      });
      throw new LlmError(
        "demo_miss",
        check
          ? `${spec.name}: demo fixture failed validation\n${check.problems}`
          : `${spec.name}: DEMO_MODE is on and there is no cached output or fixture for this input`,
        { call: spec.name },
      );
    }
    rt.logger({ call: spec.name, model, provider: "demo", keyPrefix, latencyMs: rt.now() - started, cacheHit: false, outcome: "ok" });
    return restore(check.value);
  }

  // 3. network: OpenRouter, then optional Ollama fallback
  const primary = rt.transports?.primary ?? (cfg.apiKey ? createOpenRouterTransport(cfg) : undefined);
  const fallback = rt.transports?.fallback ?? createOllamaTransport(cfg);
  if (!primary && !fallback) createOpenRouterTransport(cfg); // throws LlmError("config") naming the variable

  let lastErr: unknown;
  if (primary) {
    try {
      const out = await callProvider(rt, cfg, primary, spec, input, keyPrefix);
      await rt.cache.set(key, out, { call: spec.name, model });
      return restore(out);
    } catch (err) {
      lastErr = err;
      if (!fallback) throw err;
    }
  }
  if (fallback) {
    try {
      // Fallback output is not cached under the primary model's key.
      return restore(await callProvider(rt, cfg, fallback, spec, input, keyPrefix));
    } catch (err) {
      throw lastErr ?? err;
    }
  }
  throw lastErr;
}
