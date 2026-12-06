// Regenerate public/samples/stan-customers-sample.csv from the deterministic seed. Fictional
// .example addresses only. `npx tsx scripts/gen-sample-stan.ts`; a test fails if the file drifts.
import fs from "node:fs";
import path from "node:path";
import { buildSeedData } from "../src/lib/db/seed-data";
import { buildStanSampleFromSeed } from "../src/lib/db/seed-stan";

const out = path.join(process.cwd(), "public", "samples", "stan-customers-sample.csv");
fs.writeFileSync(out, buildStanSampleFromSeed(buildSeedData()), "utf8");
console.log(`Wrote ${out}`);
