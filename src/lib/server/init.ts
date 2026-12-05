import "server-only";
import { configureLlm, getLlmRuntime, readLlmConfig, SqliteLlmCache } from "@/lib/llm";
import { getDb, type Db } from "@/lib/db/connection";
import { startScheduler } from "./scheduler";

// One-time server wiring, called at the top of every API route handler.
// Idempotent: cheap after the first call.
//
// The guard lives on globalThis (survives Next dev HMR). Because the LLM runtime is a
// module-level variable that HMR can reset, we also re-check that the runtime's cache
// is still the one we installed, and that the DB singleton has not been reopened.
// The /admin DEMO_MODE override is kept on globalThis too and re-applied here.

interface InitState {
  db: Db;
  cache: SqliteLlmCache;
}

const g = globalThis as unknown as { __witnessInit?: InitState; __witnessDemoMode?: boolean };

function demoModeMatches(): boolean {
  const want = g.__witnessDemoMode;
  return want === undefined || getLlmRuntime().config?.demoMode === want;
}

export function initServer(): Db {
  const db = getDb();
  const s = g.__witnessInit;
  if (s && s.db === db && getLlmRuntime().cache === s.cache && demoModeMatches()) {
    startScheduler(db);
    return db;
  }

  const cache = s && s.db === db ? s.cache : new SqliteLlmCache(db);
  configureLlm({ cache });
  if (g.__witnessDemoMode !== undefined) configureLlm({ config: { ...readLlmConfig(), demoMode: g.__witnessDemoMode } });
  g.__witnessInit = { db, cache };
  startScheduler(db);
  return db;
}

/** /admin demo-mode: serve cached/fixture LLM output only (on) or allow live calls (off). */
export function setDemoMode(on: boolean): boolean {
  g.__witnessDemoMode = on;
  configureLlm({ config: { ...(getLlmRuntime().config ?? readLlmConfig()), demoMode: on } });
  return on;
}

export function isDemoMode(): boolean {
  return getLlmRuntime().config?.demoMode ?? readLlmConfig().demoMode;
}

/** Test hook: forget the init state so the next initServer() reconfigures. */
export function resetServerInitForTests(): void {
  g.__witnessInit = undefined;
  g.__witnessDemoMode = undefined;
}
