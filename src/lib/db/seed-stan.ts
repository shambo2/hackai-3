// The committed Stan-style customer export (public/samples/stan-customers-sample.csv) for the
// optional Stan connector on /connect. Invented people, reserved .example addresses and
// 555-01xx phone numbers only. Deterministic: built from the seeded buyer lists.
//
// Shape: 24 distinct customers. A few are seeded buyers of the two Lumen insiders on the board's
// warm paths (Noor Haddad and Tessa Okafor), so the sample ties into the Lumen story: "You share
// 4 buyers with Noor H."; the rest appear in nobody's list. Display only: the Stan import never
// writes ties, customers rows or events (src/lib/server/stan.ts), so no Lumen route can move.
import { buildSeedBuyerLists, emailAt, type SeedBuyerLists } from "./seed-customers";
import { daysAgo, mulberry32, SEED_RNG_SEED, type SeedData } from "./seed-data";

/** Creators the Stan sample overlaps with, and how many of their buyers it holds. */
export const STAN_SAMPLE_OVERLAP: readonly { creatorId: string; shared: number }[] = [
  { creatorId: "cr_01", shared: 4 }, // Noor Haddad, Lumen insider (route via Maya)
  { creatorId: "cr_02", shared: 3 }, // Tessa Okafor, Lumen insider (route via Kofi)
];
/** Distinct customers in the sample file. */
export const STAN_SAMPLE_CUSTOMERS = 24;
/** First index of the sample's own addresses: beyond every seeded list and the buyers sample (5000+). */
const FRESH_BASE = 7000;

const PRODUCTS = ["Skin Routine Planner (PDF)", "Free Shade Match Guide", "1:1 Skin Call", "Mini Course: Makeup Basics"];

function titleCase(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function nameOf(email: string): string {
  const [first, lastNum] = email.split("@")[0].split(".");
  return `${titleCase(first)} ${titleCase(lastNum.replace(/\d+$/, ""))}`;
}

function csvField(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * Columns in a different order from the buyers sample (Name, Email, Phone, Product, Date) and a
 * BOM, so the parser's header lookup and BOM handling are exercised. Edge cases: a quoted
 * "Last, First" name and one repeat customer in different case (rows 25, customers 24, duplicates 1).
 */
export function buildStanSampleCsv(lists: SeedBuyerLists): string {
  const overlap = STAN_SAMPLE_OVERLAP.flatMap((o) => (lists.own.get(o.creatorId) ?? []).slice(0, o.shared));
  const freshCount = STAN_SAMPLE_CUSTOMERS - overlap.length;
  const fresh = Array.from({ length: freshCount }, (_, k) => emailAt(FRESH_BASE + k * 25)); // stride 25: first and last names both vary
  const emails = [...overlap, ...fresh];

  const rng = mulberry32(SEED_RNG_SEED + 16);
  for (let i = emails.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [emails[i], emails[j]] = [emails[j], emails[i]];
  }

  const phone = (i: number) => `+1 416 555 01${String(i % 100).padStart(2, "0")}`;
  const rows: string[][] = emails.map((e, i) => [nameOf(e), e, phone(i), PRODUCTS[i % PRODUCTS.length], daysAgo(2 + i * 3).slice(0, 10)]);
  const [first, last] = rows[5][0].split(" ");
  rows[5][0] = `${last}, ${first}`;
  rows.splice(12, 0, [rows[2][0], ` ${rows[2][1].toUpperCase()}`, phone(2), PRODUCTS[1], daysAgo(20).slice(0, 10)]);

  const header = ["Name", "Email", "Phone", "Product", "Date"];
  return "﻿" + [header, ...rows].map((r) => r.map(csvField).join(",")).join("\n") + "\n";
}

/** Convenience for the generator script and tests. */
export function buildStanSampleFromSeed(data: Pick<SeedData, "creators" | "ties">): string {
  return buildStanSampleCsv(buildSeedBuyerLists(data));
}
