/**
 * Pre-fill the SQLite llm_cache with real model output for the rehearsed demo inputs.
 *
 *   npx tsx --conditions=react-server src/lib/llm/warm-cli.ts [--db path/to/app.db] [--judge-a "Name"] [--judge-b "Name"]
 *
 * Inputs are built from a fresh seeded in-memory DB (see warm.ts), never from --db;
 * --db only receives the llm_cache rows. Pass the judges' join names so the warmed
 * synthesizeBrief/checkOffer/draftIntro keys match the live demo.
 *
 * `--conditions=react-server` lets the `server-only` guards (llm/config.ts, client.ts)
 * resolve to their no-op export outside Next; plain `tsx` throws on them.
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
  const arg = (flag: string): string | undefined => {
    const i = process.argv.indexOf(flag);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const dbPath = arg("--db") ?? process.env.DATABASE_PATH ?? "data/app.db";
  const config = { ...readLlmConfig(), demoMode: false };
  const db = new Database(dbPath);
  configureLlm({ cache: new SqliteLlmCache(db), config });
  console.info(`[llm:warm] db=${dbPath} model=${config.model} fast=${config.modelFast}`);
  const results = await warmDemoCache({ judgeAName: arg("--judge-a"), judgeBName: arg("--judge-b") });
  for (const r of results) console.info(`[llm:warm] ${r.call}: ${r.ok ? "ok" : `error (${r.errorCode})`}`);
  db.close();
  if (results.some((r) => !r.ok)) process.exitCode = 1;
}

void main();
