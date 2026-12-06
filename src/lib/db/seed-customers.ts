// Fictional buyer lists for the seeded creators (F14) and the committed sample CSV
// (public/sample-buyers.csv). Every address uses a reserved .example domain and an invented
// name. Deterministic: its own fixed-seed PRNG, so the tie/evidence RNG stream is untouched.
//
// Raw addresses exist only here and in the sample file. The DB stores HMAC hashes
// (src/lib/db/customers.ts), never these strings.
//
// Shape of the seeded overlap: every seeded `shared_buyers` tie "Share N buyers" gets N
// addresses both creators sold to; every other buyer belongs to one creator only. So in
// the seed, "you" share buyers with Maya (14) and nobody else. The sample CSV is your store
// export plus 15 of Ravi Menon's buyers: uploading it adds a new you <-> Ravi tie, which gives
// a new, stronger path to the Lumen insider Dev Arora (Ravi and Dev train together).
import { daysAgo, mulberry32, SEED_IDS, SEED_RNG_SEED, type SeedData } from "./seed-data";

/** The creator the sample CSV connects you to. */
export const SAMPLE_MATCH_CREATOR = "cr_18"; // Ravi Menon
/** Buyers you share with SAMPLE_MATCH_CREATOR after uploading the sample. */
export const SAMPLE_MATCH_SHARED = 15;

const FIRST = [
  "nina", "omar", "lia", "jules", "tamsin", "rafi", "keira", "milo", "sana", "corin", "devi", "bram",
  "elif", "noa", "pax", "ruth", "soren", "talia", "uma", "vik", "wren", "xan", "yara", "zev",
];
const LAST = [
  "arkwell", "brennick", "calloway", "dunmore", "elsworth", "farrow", "galloway", "hartwell", "ivers",
  "jessop", "kestrel", "lowden", "marlow", "norwood", "oakes", "pellham", "quill", "rowntree",
  "selby", "thorne", "upton", "vance", "whitlock", "yardley",
];
const DOMAINS = ["mail.example", "inbox.example", "post.example", "shopper.example"];

/** Own (unshared) buyers per creator: fixed for the demo pair, random 12..35 otherwise. */
const OWN_BUYERS: Record<string, number> = { [SEED_IDS.requester]: 30, [SAMPLE_MATCH_CREATOR]: 26 };

export interface SeedBuyerLists {
  /** creatorId -> raw buyer addresses (lowercase, unique per creator), insertion order. */
  byCreator: Map<string, string[]>;
  /** creatorId -> that creator's own (unshared) buyers, in order. */
  own: Map<string, string[]>;
  /** "a|b" (a < b) -> the addresses that pair shares. */
  shared: Map<string, string[]>;
}

/** Fictional buyer address #i (reserved .example domains). Seeded lists use 100..~2000; samples use 5000+. */
export function emailAt(i: number): string {
  const first = FIRST[i % FIRST.length];
  const last = LAST[Math.floor(i / FIRST.length) % LAST.length];
  return `${first}.${last}${i}@${DOMAINS[i % DOMAINS.length]}`;
}

/** Count in a seeded shared_buyers detail ("Share 14 buyers"); 0 if none. */
export function sharedCountFromDetail(detail: string): number {
  const m = /(\d+)/.exec(detail);
  return m ? Number(m[1]) : 0;
}

/**
 * Pure and deterministic. Brand network only: manager-world creators (network "managers") and
 * their ties are skipped, so the lists (and the committed sample CSV) match the pre-managers seed.
 */
export function buildSeedBuyerLists(all: Pick<SeedData, "creators" | "ties">): SeedBuyerLists {
  const keep = new Set(all.creators.filter((c) => (c.network ?? "brands") === "brands").map((c) => c.id));
  const data = {
    creators: all.creators.filter((c) => keep.has(c.id)),
    ties: all.ties.filter((t) => keep.has(t.a_id) && keep.has(t.b_id)),
  };
  const rng = mulberry32(SEED_RNG_SEED + 14);
  let next = 100;
  const byCreator = new Map<string, string[]>(data.creators.map((c) => [c.id, []]));
  const own = new Map<string, string[]>();
  const shared = new Map<string, string[]>();

  for (const c of data.creators) {
    const n = OWN_BUYERS[c.id] ?? 12 + Math.floor(rng() * 24);
    const list: string[] = [];
    for (let k = 0; k < n; k++) list.push(emailAt(next++));
    own.set(c.id, list);
    byCreator.get(c.id)!.push(...list);
  }
  for (const t of data.ties) {
    if (t.type !== "shared_buyers") continue;
    const n = sharedCountFromDetail(t.detail);
    const list: string[] = [];
    for (let k = 0; k < n; k++) list.push(emailAt(next++));
    shared.set(`${t.a_id}|${t.b_id}`, list);
    byCreator.get(t.a_id)?.push(...list);
    byCreator.get(t.b_id)?.push(...list);
  }
  return { byCreator, own, shared };
}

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

const PRODUCTS = ["Glow Routine Guide (PDF)", "1:1 Skin Consult", "Reel Preset Pack", "Mini Course: Product Photos"];

/**
 * The committed sample export for "you" (public/sample-buyers.csv). It mixes in the edge
 * cases the parser handles: a quoted name with a comma, a repeat of an earlier buyer in
 * different case and spacing, a row with a broken address and a row with none.
 * Expected parse: rows 58, uniqueEmails 54, duplicates 2, invalid 2.
 */
export function buildSampleBuyersCsv(lists: SeedBuyerLists): string {
  const youOwn = lists.own.get(SEED_IDS.requester) ?? [];
  const maya = lists.shared.get(`${SEED_IDS.requester}|cr_05`) ?? lists.shared.get(`cr_05|${SEED_IDS.requester}`) ?? [];
  const ravi = (lists.own.get(SAMPLE_MATCH_CREATOR) ?? []).slice(0, SAMPLE_MATCH_SHARED);
  const fresh = Array.from({ length: 5 }, (_, k) => emailAt(5000 + k)); // beyond every seeded index: in nobody else's list
  const emails = [...youOwn.slice(0, 20), ...maya, ...ravi, ...fresh];

  const rng = mulberry32(SEED_RNG_SEED + 15);
  // Deterministic shuffle so the file reads like a real export, not grouped by source.
  for (let i = emails.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [emails[i], emails[j]] = [emails[j], emails[i]];
  }

  const rows: string[][] = emails.map((e, i) => [nameOf(e), e, PRODUCTS[i % PRODUCTS.length], daysAgo(3 + i * 4).slice(0, 10)]);
  // Edge cases.
  rows[3][0] = `${rows[3][0].split(" ")[1]}, ${rows[3][0].split(" ")[0]}`; // "Last, First" (quoted)
  rows.splice(10, 0, [nameOf(ravi[0]), `  ${ravi[0].toUpperCase()} `, PRODUCTS[1], daysAgo(9).slice(0, 10)]);
  rows.splice(25, 0, ["Test Order", "not-an-email", PRODUCTS[0], daysAgo(12).slice(0, 10)]);
  rows.splice(40, 0, [nameOf(youOwn[0]), youOwn[0], PRODUCTS[2], daysAgo(15).slice(0, 10)]);
  rows.splice(50, 0, ["Walk-in Sale", "", PRODUCTS[3], daysAgo(18).slice(0, 10)]);

  const header = ["Name", "Email", "Product", "Purchased at"];
  return [header, ...rows].map((r) => r.map(csvField).join(",")).join("\n") + "\n";
}
