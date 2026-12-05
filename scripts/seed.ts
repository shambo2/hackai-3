// `npm run seed`: drop all tables, migrate, insert the demo network.
// Reads DATABASE_PATH (default data/app.db). Prints counts only, never tokens.
// Imports the guard-free opener: connection.ts starts with `import "server-only"`,
// which throws outside Next (see src/lib/db/open.ts).
import { openDb, resolveDatabasePath } from "../src/lib/db/open";
import { resetAndSeed } from "../src/lib/db/seed";

function main(): void {
  const file = resolveDatabasePath();
  const db = openDb(file);
  try {
    const counts = resetAndSeed(db);
    console.log(`Seeded ${file}`);
    console.table(counts);
    if (counts.customers === 0) console.log("Buyer lists (F14) not hashed: EMAIL_HASH_SALT is not set here. The server builds them on the first upload.");
  } finally {
    db.close();
  }
}

main();
