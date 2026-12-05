import "server-only";
import { openDb, type Db } from "./open";

export { openDb, resolveDatabasePath, DEFAULT_DATABASE_PATH, type Db } from "./open";

// Singleton survives Next dev HMR by living on globalThis.
const globalForDb = globalThis as unknown as { __appDb?: Db };

export function getDb(): Db {
  if (!globalForDb.__appDb || !globalForDb.__appDb.open) {
    globalForDb.__appDb = openDb();
  }
  return globalForDb.__appDb;
}

/** Closes and forgets the singleton (tests, scripts). */
export function closeDb(): void {
  const db = globalForDb.__appDb;
  if (db?.open) db.close();
  globalForDb.__appDb = undefined;
}
