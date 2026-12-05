/**
 * Pre-fill the SQLite llm_cache with real model output for the rehearsed demo inputs.
 *
 *   npx tsx src/lib/llm/warm-cli.ts [--db path/to/app.db]
 *
 * Needs OPENROUTER_API_KEY (read from .env.local if present) and DEMO_MODE off.
 * Prints only call names and ok/error codes.
 */
import Database from "better-sqlite3";
import { SqliteLlmCache } from "./cache";
import { readLlmConfig } from "./config";
import { configureLlm } from "./engine";
import { warmDemoCache } from "./warm";

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // no .env.local; rely on the process env
  }
  const argIdx = process.argv.indexOf("--db");
  const dbPath = (argIdx >= 0 ? process.argv[argIdx + 1] : undefined) ?? process.env.DATABASE_PATH ?? "data/app.db";
  const config = { ...readLlmConfig(), demoMode: false };
  const db = new Database(dbPath);
  configureLlm({ cache: new SqliteLlmCache(db), config });
  console.info(`[llm:warm] db=${dbPath} model=${config.model} fast=${config.modelFast}`);
  const results = await warmDemoCache();
  for (const r of results) console.info(`[llm:warm] ${r.call}: ${r.ok ? "ok" : `error (${r.errorCode})`}`);
  db.close();
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

void main();
