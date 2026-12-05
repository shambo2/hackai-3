import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, type Db } from "./connection";

/** Opens a migrated SQLite DB in a fresh temp folder. Call cleanup() in afterEach. */
export function openTempDb(): { db: Db; file: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-db-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  return {
    db,
    file,
    cleanup: () => {
      if (db.open) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
