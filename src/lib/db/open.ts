// Guard-free DB opener. App code imports `@/lib/db` or `./connection` (both start with
// `import "server-only"`). CLI scripts that run under tsx, outside Next (scripts/seed.ts,
// src/lib/llm/warm-cli.ts), import this file directly, because the server-only package
// throws when resolved without the `react-server` export condition.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { migrate } from "./migrations";

export type Db = Database.Database;

export const DEFAULT_DATABASE_PATH = "data/app.db";

/** Resolved DB file path: env DATABASE_PATH, else data/app.db relative to cwd. */
export function resolveDatabasePath(): string {
  const p = process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH;
  // Runtime path from env: tell Turbopack not to trace the whole project for it.
  return p === ":memory:" ? p : path.resolve(/*turbopackIgnore: true*/ process.cwd(), p);
}

/**
 * Opens a SQLite file (creating its folder), sets pragmas and runs pending migrations.
 * Use directly in tests with a temp path; app code should call getDb().
 */
export function openDb(filePath: string = resolveDatabasePath()): Db {
  if (filePath !== ":memory:") fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}
