/**
 * Response cache for LLM calls. Key = sha256(call + model + promptVersion + canonical JSON input).
 * Two implementations: in-memory (default, tests) and SQLite (takes a better-sqlite3 Database).
 */
import { createHash } from "node:crypto";
import type BetterSqlite3 from "better-sqlite3";

export interface LlmCacheMeta {
  call: string;
  model: string;
}

export interface LlmCache {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown, meta?: LlmCacheMeta): Promise<void>;
}

/** Deterministic JSON: object keys sorted recursively, `undefined` fields dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : sortDeep(v)));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = sortDeep(v);
    }
    return out;
  }
  return value;
}

export function cacheKey(call: string, model: string, promptVersion: string, input: unknown): string {
  return createHash("sha256")
    .update(call)
    .update("\u0000")
    .update(model)
    .update("\u0000")
    .update(promptVersion)
    .update("\u0000")
    .update(canonicalJson(input))
    .digest("hex");
}

export class MemoryLlmCache implements LlmCache {
  private readonly map = new Map<string, string>();

  async get(key: string): Promise<unknown | undefined> {
    const raw = this.map.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as unknown);
  }

  async set(key: string, value: unknown): Promise<void> {
    // Store serialized so callers can't mutate cached values by reference.
    this.map.set(key, JSON.stringify(value));
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

export const LLM_CACHE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS llm_cache(
  key TEXT PRIMARY KEY,
  call TEXT,
  model TEXT,
  value_json TEXT,
  created_at TEXT
)`;

export class SqliteLlmCache implements LlmCache {
  private readonly getStmt: BetterSqlite3.Statement<[string], { value_json: string }>;
  private readonly setStmt: BetterSqlite3.Statement<[string, string | null, string | null, string, string]>;

  /** The app DB; the engine also reads the judges' current names from it (aliases.ts). */
  readonly db: BetterSqlite3.Database;

  constructor(db: BetterSqlite3.Database) {
    this.db = db;
    db.exec(LLM_CACHE_TABLE_SQL);
    this.getStmt = db.prepare<[string], { value_json: string }>("SELECT value_json FROM llm_cache WHERE key = ?");
    this.setStmt = db.prepare<[string, string | null, string | null, string, string]>(
      `INSERT INTO llm_cache(key, call, model, value_json, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET call = excluded.call, model = excluded.model,
         value_json = excluded.value_json, created_at = excluded.created_at`,
    );
  }

  async get(key: string): Promise<unknown | undefined> {
    const row = this.getStmt.get(key);
    if (!row) return undefined;
    try {
      return JSON.parse(row.value_json) as unknown;
    } catch {
      return undefined;
    }
  }

  async set(key: string, value: unknown, meta?: LlmCacheMeta): Promise<void> {
    this.setStmt.run(key, meta?.call ?? null, meta?.model ?? null, JSON.stringify(value), new Date().toISOString());
  }
}
