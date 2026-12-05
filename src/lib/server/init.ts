import "server-only";
import { configureLlm, getLlmRuntime, SqliteLlmCache } from "@/lib/llm";
import { getDb, type Db } from "@/lib/db/connection";

// One-time server wiring, called at the top of every API route handler.
// Idempotent: cheap after the first call.
//
// The guard lives on globalThis (survives Next dev HMR). Because the LLM runtime is a
// module-level variable that HMR can reset, we also re-check that the runtime's cache
// is still the one we installed, and that the DB singleton has not been reopened.

interface InitState {
  db: Db;
  cache: SqliteLlmCache;
}

const g = globalThis as unknown as { __witnessInit?: InitState };

export function initServer(): Db {
  const db = getDb();
  const s = g.__witnessInit;
  if (s && s.db === db && getLlmRuntime().cache === s.cache) return db;

  const cache = s && s.db === db ? s.cache : new SqliteLlmCache(db);
  configureLlm({ cache });
  g.__witnessInit = { db, cache };
  return db;
}

/** Test hook: forget the init state so the next initServer() reconfigures. */
export function resetServerInitForTests(): void {
  g.__witnessInit = undefined;
}
