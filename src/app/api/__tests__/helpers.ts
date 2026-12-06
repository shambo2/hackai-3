// Shared setup for route-level tests: a temp SQLite file per test, DEMO_MODE on with no
// API key, the scheduler off unless a test turns it on, and small Request builders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDb } from "@/lib/db/connection";
import { resetAndSeed } from "@/lib/db/seed";
import type { Db } from "@/lib/db/open";
import { configureLlm, resetLlmRuntime } from "@/lib/llm";
import { forgetBriefsInFlight, settleBriefs } from "@/lib/server/brief";
import { stopReplays } from "@/lib/server/admin";
import { initServer, resetServerInitForTests } from "@/lib/server/init";
import { stopScheduler } from "@/lib/server/scheduler";
import { stopPendingReroutes } from "@/lib/server/route-flow";
import { resetAllLimitsForTests } from "@/lib/server/limits";
import { resetSseCountsForTests } from "@/lib/events/sse";

export const ADMIN = "test-admin-secret-not-real";

const ENV_KEYS = [
  "DATABASE_PATH",
  "DEMO_MODE",
  "OPENROUTER_API_KEY",
  "ADMIN_SECRET",
  "SCHEDULER_TICK_MS",
  "SSE_HEARTBEAT_MS",
  "DEMO_STALL_AFTER_MS",
  "DEMO_LATE_ANSWER_AFTER_MS",
  "DEMO_BRIEF_SETTLE_MS",
  "JUDGE_ROUTE_TIMEOUT_MS",
  "DEMO_REROUTE_GAP_MS",
  "DEMO_GOLDEN_PATH",
  "OPENROUTER_MODEL",
  "OPENROUTER_MODEL_FAST",
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
  "LLM_RETRIES",
  "LLM_TIMEOUT_MS",
  "EMAIL_HASH_SALT",
  "DOMAIN_LOOKUP",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
] as const;

export interface TestEnv {
  db: Db;
  dir: string;
  restore: () => Promise<void>;
}

export function setupApiTest(env: Partial<Record<(typeof ENV_KEYS)[number], string>> = {}): TestEnv {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-api-"));
  // Hermetic: nothing from the shell (CI sets DEMO_MODE, a dev shell may set a key, Ollama or
  // demo timers) leaks in. Every variable the server reads starts unset, then gets the test value.
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, {
    DATABASE_PATH: path.join(dir, "app.db"),
    DEMO_MODE: "true",
    OPENROUTER_API_KEY: "",
    ADMIN_SECRET: ADMIN,
    SCHEDULER_TICK_MS: "0",
    SSE_HEARTBEAT_MS: "0",
    // Immediate reroute unless a test sets the gap; the gap has its own tests.
    DEMO_REROUTE_GAP_MS: "0",
    DEMO_GOLDEN_PATH: path.join(dir, "demo", "golden.json"),
    ...env,
  });
  closeDb();
  resetServerInitForTests();
  resetLlmRuntime();
  configureLlm({ logger: () => {} });
  resetAllLimitsForTests();
  resetSseCountsForTests();
  const db = initServer();
  resetAndSeed(db);
  return {
    db,
    dir,
    restore: async () => {
      stopScheduler();
      stopReplays();
      stopPendingReroutes();
      await settleBriefs();
      forgetBriefsInFlight();
      closeDb();
      resetServerInitForTests();
      resetLlmRuntime();
      for (const k of ENV_KEYS) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const ctx = <P extends Record<string, string>>(params: P) => ({ params: Promise.resolve(params) });

export function postReq(url: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`http://test.local${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function getReq(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Request {
  return new Request(`http://test.local${url}`, { method: "GET", headers, signal });
}

export const adminHeaders = { "x-admin-secret": ADMIN };
/** Presenter auth for POST /api/checks and /offer in tests (the admin header also counts). */
export const presenter = adminHeaders;

export async function body<T = unknown>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** The one-tap answer Judge B gives in rehearsal (labels from the designQuestions fixture). */
export const REHEARSED_TAPS = {
  rateRange: "$1,500-$2,000",
  daysToPay: "46-75 days (net-60)",
  contact: "Dana, brand partnerships",
  again: "yes",
  redFlags: "None",
} as const;

/** Read an SSE response into parsed events until `until` returns true or the stream ends. */
export async function readSse(
  res: Response,
  until: (events: { id: number; type: string; data: unknown }[], raw: string) => boolean,
  maxChunks = 200,
): Promise<{ events: { id: number; type: string; data: unknown }[]; raw: string }> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let raw = "";
  const events: { id: number; type: string; data: unknown }[] = [];
  for (let i = 0; i < maxChunks; i++) {
    const { value, done } = await reader.read();
    if (done) break;
    raw += dec.decode(value);
    events.length = 0;
    for (const block of raw.split("\n\n")) {
      const id = block.match(/^id: (\d+)$/m);
      const data = block.match(/^data: (.*)$/m);
      if (id && data) {
        const parsed = JSON.parse(data[1]) as { type: string };
        events.push({ id: Number(id[1]), type: parsed.type, data: parsed });
      }
    }
    if (until(events, raw)) break;
  }
  reader.releaseLock();
  return { events, raw };
}

/** All route tokens and creator tokens in the DB (to prove none leak into bodies or events). */
export function allTokens(db: Db): string[] {
  const r = db.prepare("SELECT token_mutual AS a, token_insider AS b FROM routes").all() as { a: string; b: string }[];
  const c = db.prepare("SELECT token FROM creators WHERE token IS NOT NULL").all() as { token: string }[];
  return [...r.flatMap((x) => [x.a, x.b]), ...c.map((x) => x.token)];
}
