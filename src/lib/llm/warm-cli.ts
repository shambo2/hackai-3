/**
 * Pre-fill the SQLite llm_cache with real model output for the rehearsed demo inputs.
 *
 *   npx tsx --conditions=react-server src/lib/llm/warm-cli.ts [--db path/to/app.db] [--judge-a "Name"] [--judge-b "Name"]
 *
 * Inputs are built from a fresh seeded in-memory DB (see warm.ts), never from --db;
 * --db only receives the llm_cache rows. --judge-a/--judge-b are optional and no longer
 * needed: judge names are swapped for "Judge A"/"Judge B" before hashing (aliases.ts), so a
 * default warm is hit whatever names the judges join with.
 *
 * `--conditions=react-server` lets the `server-only` guards (llm/config.ts, client.ts)
 * resolve to their no-op export outside Next; plain `tsx` throws on them.
 * Needs OPENROUTER_API_KEY (read from .env.local if present) and DEMO_MODE off.
 * Prints only call names and ok/error codes.
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { SqliteLlmCache } from "./cache";
import { readLlmConfig } from "./config";
import { configureLlm } from "./engine";
import { warmDemoCache, type WarmResult } from "./warm";

/** Creates the parent folder of a SQLite file path (no-op for ":memory:"). */
export function ensureDbDir(dbPath: string): void {
  if (dbPath !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
}

/**
 * One clean line for a CLI failure: first line of the message only (no stack), with the
 * API key value and anything key-shaped redacted.
 */
export function formatCliError(err: unknown, env: Record<string, string | undefined> = process.env): string {
  const raw = err instanceof Error ? err.message : String(err);
  let line = (raw.split(/\r?\n/)[0] ?? "").trim() || "unknown error";
  const key = env.OPENROUTER_API_KEY?.trim();
  if (key) line = line.split(key).join("[redacted]");
  line = line.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[redacted]").replace(/(Bearer\s+)\S+/gi, "$1[redacted]");
  const name = err instanceof Error && err.name && err.name !== "Error" ? `${err.name}: ` : "";
  return `[llm:warm] failed: ${name}${line.slice(0, 300)}`;
}

/** One result line: call, ok/error, and whether it came from the cache or a fresh model call. */
export function formatWarmLine(r: WarmResult): string {
  const status = r.ok ? `ok (${r.cached ? "cache hit" : "new"})` : `error (${r.errorCode})`;
  return `[llm:warm] ${r.call}: ${status}${r.note ? ` (note: ${r.note})` : ""}`;
}

/** Runs the CLI body; any failure prints one line to stderr and sets exit code 1. */
export async function runCli(body: () => Promise<void>, log: (line: string) => void = console.error): Promise<void> {
  try {
    await body();
  } catch (err) {
    log(formatCliError(err));
    process.exitCode = 1;
  }
}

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
  ensureDbDir(dbPath);
  const db = new Database(dbPath);
  try {
    configureLlm({ cache: new SqliteLlmCache(db), config });
    console.info(`[llm:warm] db=${dbPath} model=${config.model} fast=${config.modelFast}`);
    const results = await warmDemoCache({ judgeAName: arg("--judge-a"), judgeBName: arg("--judge-b") });
    for (const r of results) console.info(formatWarmLine(r));
    const ok = results.filter((r) => r.ok);
    console.info(`[llm:warm] ${ok.length}/${results.length} ok, ${ok.filter((r) => r.cached).length} already cached, ${ok.filter((r) => !r.cached).length} new`);
    if (results.some((r) => !r.ok)) process.exitCode = 1;
  } finally {
    db.close();
  }
}

// Run only when executed directly (tsx), not when imported by tests.
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(path.resolve(entry)).href) void runCli(main);
