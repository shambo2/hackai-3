// SQLite online backup of the demo DB (safe while the server is running).
//   node scripts/demo/golden-save.cjs <db> <dest>
// Prints the newest non-background check id (the run to replay).
const Database = require("better-sqlite3");

const [src, dest] = process.argv.slice(2);
if (!src || !dest) {
  console.error("usage: node scripts/demo/golden-save.cjs <db> <dest>");
  process.exit(1);
}
const db = new Database(src, { readonly: true, fileMustExist: true });
let checkId = "";
try {
  const row = db.prepare("select id from checks where id <> 'chk_seed_bg' order by created_at desc limit 1").get();
  checkId = row ? row.id : "";
} catch {
  // no checks table yet
}
db.backup(dest)
  .then(() => {
    console.log(checkId);
    db.close();
  })
  .catch((e) => {
    console.error(e.message);
    db.close();
    process.exit(1);
  });
