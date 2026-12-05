import "server-only";
import { openDb, type Db } from "./open";

export { openDb, resolveDatabasePath, DEFAULT_DATABASE_PATH, type Db } from "./open";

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
