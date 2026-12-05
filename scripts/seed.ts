// `npm run seed`: drop all tables, migrate, insert the demo network.
// Reads DATABASE_PATH (default data/app.db). Prints counts only, never tokens.
import { openDb, resolveDatabasePath } from "../src/lib/db/connection";
import { resetAndSeed } from "../src/lib/db/seed";

function main(): void {
  const file = resolveDatabasePath();
  const db = openDb(file);
  try {
    const counts = resetAndSeed(db);
    console.log(`Seeded ${file}`);
    console.table(counts);
  } finally {
    db.close();
  }
}

main();
