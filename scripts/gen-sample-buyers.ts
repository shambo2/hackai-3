// Regenerate public/sample-buyers.csv from the deterministic seed (F14). Fictional .example
// addresses only. `npx tsx scripts/gen-sample-buyers.ts`; a test fails if the file drifts.
import fs from "node:fs";
import path from "node:path";
import { buildSampleBuyersCsv, buildSeedBuyerLists } from "../src/lib/db/seed-customers";
import { buildSeedData } from "../src/lib/db/seed-data";

const out = path.join(process.cwd(), "public", "sample-buyers.csv");
fs.writeFileSync(out, buildSampleBuyersCsv(buildSeedBuyerLists(buildSeedData())), "utf8");
console.log(`Wrote ${out}`);
