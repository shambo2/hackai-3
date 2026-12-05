import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { migrate } from "./migrations";

export type Db = Database.Database;

export const DEFAULT_DATABASE_PATH = "data/app.db";

/** Resolved DB file path: env DATABASE_PATH, else data/app.db relative to cwd. */
export function resolveDatabasePath(): string {
  const p = process.env.DATABASE_PATH?.trim() || DEFAULT_DATABASE_PATH;
  return p === ":memory:" ? p : path.resolve(process.cwd(), p);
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

// Singleton survives Next dev HMR by living on globalThis.
const globalForDb = globalThis as unknown as { __witnessDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__witnessDb || !globalForDb.__witnessDb.open) {
    globalForDb.__witnessDb = openDb();
  }
  return globalForDb.__witnessDb;
}

/** Closes and forgets the singleton (tests, scripts). */
export function closeDb(): void {
  const db = globalForDb.__witnessDb;
  if (db?.open) db.close();
  globalForDb.__witnessDb = undefined;
}
