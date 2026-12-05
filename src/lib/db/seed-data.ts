// Demo network (PRD F2). Every name, handle, brand and domain here is invented.
// Handles end in `.demo` so they can never be mistaken for real accounts.
// Domains use the reserved .example TLD only.
//
// Deterministic: buildSeedData() uses a fixed-seed PRNG and dates relative to DEMO_NOW,
// so two runs produce identical rows (route tokens are the only random values and are
// generated at insert time, never stored here).

import type {
  AgainValue,
  BrandKind,
  BrandRow,
  CheckRow,
  CreatorRow,
  EvidenceRow,
  EvidenceType,
  Niche,
  TieRow,
  TieType,
} from "./types";

/** Fixed "now" for the demo so recency decay is stable. */
export const DEMO_NOW = "2026-12-05T17:00:00.000Z";
export const SEED_RNG_SEED = 20261205;

export const SEED_IDS = {
  requester: "cr_you",
  judgeA: "cr_judge_a",
  judgeB: "cr_judge_b",
  lumen: "br_lumen",
  glow: "br_glow",
  backgroundCheck: "chk_seed_bg",
  /**
   * Seeded creator whose background answer is positive (Lumen direct, paid ~on time).
   * Amara is on no live route (no Lumen evidence rows, so never a ranked insider, mutual
   * or reroute replacement): the brief can cite her without contradicting the board.
   */
  insiderOnTime: "cr_15",
  /** Live demo insider whose route stalls and reroutes (Noor via Maya). */
  insiderStall: "cr_01",
  /** Seeded insider whose background answer contradicts: agency paid 97 days late. */
  insiderLate: "cr_02",
} as const;

export function daysAgo(days: number, now: string = DEMO_NOW): string {
  return new Date(Date.parse(now) - days * 86_400_000).toISOString();
}

/** mulberry32: tiny deterministic PRNG, returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- creators

type CreatorSpec = [id: string, name: string, handle: string, niche: Niche, followers: number, city: string];

const CREATOR_SPECS: CreatorSpec[] = [
  ["cr_you", "Riley Moreau", "riley.moreau.makes.demo", "beauty", 6200, "Toronto"],
  ["cr_judge_a", "Judge A", "judge.a.demo", "beauty", 12400, "Toronto"],
  ["cr_judge_b", "Judge B", "judge.b.demo", "beauty", 38000, "Toronto"],
  ["cr_01", "Noor Haddad", "noorglows.demo", "beauty", 54200, "Toronto"],
  ["cr_02", "Tessa Okafor", "tessa.skin.demo", "beauty", 22800, "Toronto"],
  ["cr_03", "Mira Castell", "miracastell.demo", "beauty", 9400, "Mississauga"],
  ["cr_04", "Dev Arora", "devlifts.demo", "fitness", 31000, "Toronto"],
  ["cr_05", "Maya Lindqvist", "maya.makes.demo", "beauty", 17600, "Toronto"],
  ["cr_06", "Kofi Mensah", "kofikooks.demo", "food", 12300, "Toronto"],
  ["cr_07", "Lena Brooks", "lenabrooks.tech.demo", "tech", 8100, "Toronto"],
  ["cr_08", "Owen Takahashi", "owen.trains.demo", "fitness", 4500, "Toronto"],
  ["cr_09", "Priya Sandhu", "priyaplates.demo", "food", 26400, "Brampton"],
  ["cr_10", "Ines Duarte", "ines.dewy.demo", "beauty", 41000, "Toronto"],
  ["cr_11", "Marcus Bell", "marcusbuilds.demo", "tech", 66000, "Toronto"],
  ["cr_12", "Sofia Reyes", "sofiaeats.to.demo", "food", 19800, "Toronto"],
  ["cr_13", "Hana Yoon", "hana.hydrates.demo", "beauty", 7300, "Toronto"],
  ["cr_14", "Theo Lambert", "theo.lifts.demo", "fitness", 2900, "Hamilton"],
  ["cr_15", "Amara Nwosu", "amaraglow.demo", "beauty", 88000, "Toronto"],
  ["cr_16", "Callum Fraser", "callumcodes.demo", "tech", 14200, "Waterloo"],
  ["cr_17", "Yasmin Farah", "yasminbakes.demo", "food", 5600, "Toronto"],
  ["cr_18", "Ravi Menon", "ravirunsto.demo", "fitness", 23400, "Toronto"],
  ["cr_19", "Elodie Martin", "elodie.mtl.demo", "beauty", 31500, "Montreal"],
  ["cr_20", "Jonah Weiss", "jonahgadgets.demo", "tech", 47300, "Toronto"],
  ["cr_21", "Bea Santos", "bea.bowls.demo", "food", 3800, "Toronto"],
  ["cr_22", "Kai Nakamura", "kai.mobility.demo", "fitness", 11200, "Vancouver"],
  ["cr_23", "Zara Qureshi", "zaraskinlab.demo", "beauty", 15900, "Mississauga"],
  ["cr_24", "Felix Osei", "felixferments.demo", "food", 6700, "Toronto"],
  ["cr_25", "Lucia Romano", "luciapasta.demo", "food", 72000, "Toronto"],
  ["cr_26", "Arjun Pillai", "arjun.reviews.demo", "tech", 9100, "Ottawa"],
  ["cr_27", "Chloe Dubois", "chloe.pilates.demo", "fitness", 28700, "Toronto"],
  ["cr_28", "Nadia Petrov", "nadia.nails.demo", "beauty", 4200, "Toronto"],
  ["cr_29", "Ezra Cohen", "ezra.eats.demo", "food", 13500, "Toronto"],
  ["cr_30", "Maren Holt", "marenhiit.demo", "fitness", 1800, "Toronto"],
  ["cr_31", "Tariq Aziz", "tariq.tests.demo", "tech", 38400, "Mississauga"],
  ["cr_32", "Gemma Park", "gemmaglowsup.demo", "beauty", 2400, "Toronto"],
  ["cr_33", "Diego Alvarez", "diego.grills.demo", "food", 21000, "Hamilton"],
  ["cr_34", "Ivy Chen", "ivy.stretch.demo", "fitness", 56000, "Toronto"],
  ["cr_35", "Rowan Kelly", "rowanunboxes.demo", "tech", 3300, "Toronto"],
  ["cr_36", "Ada Mwangi", "ada.spice.demo", "food", 9800, "Toronto"],
  ["cr_37", "Simone Laurent", "simone.serum.demo", "beauty", 12700, "Toronto"],
  ["cr_38", "Ben Adeyemi", "benbench.demo", "fitness", 7700, "Toronto"],
];

// ---------------------------------------------------------------- brands

type BrandSpec = [id: string, name: string, domain: string, kind: BrandKind, parent: string | null];

const BRAND_SPECS: BrandSpec[] = [
  ["br_lumen", "Lumen Skincare", "lumenskincare.example", "brand", null],
  ["br_glow", "Glow Agency", "glowagency.example", "agency", "br_lumen"],
  ["br_kettle", "Kettle & Crumb", "kettleandcrumb.example", "brand", null],
  ["br_ironleaf", "Ironleaf Athletics", "ironleaf.example", "brand", null],
  ["br_northwave", "Northwave Talent", "northwavetalent.example", "agency", "br_ironleaf"],
  ["br_pixelpine", "Pixelpine Audio", "pixelpine.example", "brand", null],
  ["br_saltbloom", "Saltbloom Pantry", "saltbloom.example", "brand", null],
  ["br_relay", "Relay Collective", "relaycollective.example", "agency", null],
];

// ---------------------------------------------------------------- evidence

// evidence.weight is the per-item strength (0..1): invoice certainty, email thread
// depth, post prominence. The per-type multiplier (invoice 1.0, email 0.7, post 0.5,
// answer 0.4) lives in src/lib/graph TYPE_WEIGHTS and is applied by insiderScores.
// lastAt spans 0-2 years before DEMO_NOW so the 180-day half-life visibly reorders.

type EvidenceSpec = {
  id: string;
  creator: string;
  brand: string;
  type: EvidenceType;
  weight: number;
  detail: string;
  firstDaysAgo: number;
  lastDaysAgo: number;
  amountUsd?: number;
  daysToPay?: number;
};

const EVIDENCE_SPECS: EvidenceSpec[] = [
  // Lumen family (brand + Glow Agency): 9 items across 5 insiders.
  { id: "ev_lumen_invoice_1", creator: "cr_judge_b", brand: "br_lumen", type: "invoice", weight: 1.0, detail: "Invoice to Lumen Skincare for 1 reel + 3 stories, paid net-60", firstDaysAgo: 98, lastDaysAgo: 40, amountUsd: 1800, daysToPay: 58 },
  { id: "ev_lumen_email_1", creator: "cr_judge_b", brand: "br_lumen", type: "email", weight: 0.9, detail: "Email thread with dana@lumenskincare.example, Lumen brand partnerships (11 messages)", firstDaysAgo: 120, lastDaysAgo: 18 },
  { id: "ev_03", creator: "cr_01", brand: "br_lumen", type: "invoice", weight: 1.0, detail: "Invoice to Lumen Skincare for a paid reel", firstDaysAgo: 194, lastDaysAgo: 150, amountUsd: 1500, daysToPay: 44 },
  { id: "ev_lumen_post_1", creator: "cr_01", brand: "br_lumen", type: "post", weight: 0.7, detail: "Sponsored reel tagged #lumenpartner", firstDaysAgo: 140, lastDaysAgo: 140 },
  { id: "ev_glow_invoice_1", creator: "cr_02", brand: "br_glow", type: "invoice", weight: 1.0, detail: "Invoice to Glow Agency for a Lumen campaign post, paid after 3 reminders", firstDaysAgo: 192, lastDaysAgo: 95, amountUsd: 1000, daysToPay: 97 },
  { id: "ev_06", creator: "cr_02", brand: "br_glow", type: "email", weight: 0.6, detail: "Email thread with talent@glowagency.example (6 messages)", firstDaysAgo: 210, lastDaysAgo: 100 },
  { id: "ev_07", creator: "cr_03", brand: "br_glow", type: "email", weight: 0.5, detail: "Email thread with talent@glowagency.example (4 messages)", firstDaysAgo: 75, lastDaysAgo: 60 },
  { id: "ev_08", creator: "cr_03", brand: "br_lumen", type: "post", weight: 0.6, detail: "Gifted-product post tagging @lumenskincare", firstDaysAgo: 55, lastDaysAgo: 55 },
  { id: "ev_09", creator: "cr_04", brand: "br_lumen", type: "invoice", weight: 0.9, detail: "Invoice to Lumen Skincare for a post-workout skincare reel", firstDaysAgo: 540, lastDaysAgo: 480, amountUsd: 700, daysToPay: 30 },
  // Other brands: 16 items.
  { id: "ev_10", creator: "cr_06", brand: "br_kettle", type: "invoice", weight: 1.0, detail: "Invoice to Kettle & Crumb for a recipe video", firstDaysAgo: 110, lastDaysAgo: 80, amountUsd: 650, daysToPay: 30 },
  { id: "ev_11", creator: "cr_09", brand: "br_kettle", type: "post", weight: 0.7, detail: "Sponsored post tagged #kettlepartner", firstDaysAgo: 45, lastDaysAgo: 45 },
  { id: "ev_12", creator: "cr_25", brand: "br_saltbloom", type: "invoice", weight: 1.0, detail: "Invoice to Saltbloom Pantry for a 3-post series", firstDaysAgo: 81, lastDaysAgo: 60, amountUsd: 2400, daysToPay: 21 },
  { id: "ev_13", creator: "cr_12", brand: "br_saltbloom", type: "email", weight: 0.5, detail: "Email thread with creators@saltbloom.example (5 messages)", firstDaysAgo: 40, lastDaysAgo: 25 },
  { id: "ev_14", creator: "cr_04", brand: "br_ironleaf", type: "invoice", weight: 1.0, detail: "Invoice to Ironleaf Athletics for a training reel", firstDaysAgo: 145, lastDaysAgo: 110, amountUsd: 1200, daysToPay: 35 },
  { id: "ev_15", creator: "cr_18", brand: "br_northwave", type: "email", weight: 0.6, detail: "Email thread with bookings@northwavetalent.example (7 messages)", firstDaysAgo: 65, lastDaysAgo: 30 },
  { id: "ev_16", creator: "cr_34", brand: "br_northwave", type: "invoice", weight: 1.0, detail: "Invoice to Northwave Talent for an Ironleaf campaign", firstDaysAgo: 470, lastDaysAgo: 410, amountUsd: 3100, daysToPay: 62 },
  { id: "ev_17", creator: "cr_27", brand: "br_ironleaf", type: "post", weight: 0.5, detail: "Gifted-gear post tagging @ironleaf", firstDaysAgo: 3, lastDaysAgo: 3 },
  { id: "ev_18", creator: "cr_11", brand: "br_pixelpine", type: "invoice", weight: 1.0, detail: "Invoice to Pixelpine Audio for a headphone review", firstDaysAgo: 118, lastDaysAgo: 90, amountUsd: 2800, daysToPay: 28 },
  { id: "ev_19", creator: "cr_20", brand: "br_pixelpine", type: "email", weight: 0.4, detail: "Email thread with press@pixelpine.example (3 messages)", firstDaysAgo: 20, lastDaysAgo: 12 },
  { id: "ev_20", creator: "cr_31", brand: "br_relay", type: "invoice", weight: 1.0, detail: "Invoice to Relay Collective for a sponsored tutorial", firstDaysAgo: 600, lastDaysAgo: 540, amountUsd: 1900, daysToPay: 75 },
  { id: "ev_21", creator: "cr_16", brand: "br_relay", type: "email", weight: 0.5, detail: "Email thread with hello@relaycollective.example (4 messages)", firstDaysAgo: 52, lastDaysAgo: 40 },
  { id: "ev_22", creator: "cr_26", brand: "br_pixelpine", type: "post", weight: 0.6, detail: "Unboxing post tagging @pixelpine", firstDaysAgo: 250, lastDaysAgo: 250 },
  { id: "ev_23", creator: "cr_29", brand: "br_kettle", type: "post", weight: 0.4, detail: "Bakery haul post tagging @kettleandcrumb", firstDaysAgo: 330, lastDaysAgo: 330 },
  { id: "ev_24", creator: "cr_22", brand: "br_ironleaf", type: "invoice", weight: 1.0, detail: "Invoice to Ironleaf Athletics for a mobility series", firstDaysAgo: 725, lastDaysAgo: 690, amountUsd: 800, daysToPay: 41 },
  { id: "ev_25", creator: "cr_36", brand: "br_saltbloom", type: "email", weight: 0.3, detail: "Email thread with creators@saltbloom.example (2 messages)", firstDaysAgo: 58, lastDaysAgo: 50 },
];

// ---------------------------------------------------------------- ties

type TieSpec = [a: string, b: string, type: TieType, weight: number, detail: string];

/**
 * Hand-placed ties that shape the demo. Warmest path to any Lumen insider is
 * you -> Judge A (0.92) -> Judge B (0.90) = 0.828; every other insider is reached
 * through a different first hop with a lower product:
 *   Noor  (cr_01) via Maya (0.72 x 0.78)            strong tie, no bonus
 *   Tessa (cr_02) via Kofi (0.50 x 0.70, x1.1 bonus) beats her 0.12 direct tie
 *   Mira  (cr_03) via Lena (0.45 x 0.45, x1.1 bonus) beats her 0.15 direct tie
 *   Dev   (cr_04) via Owen (0.45 x 0.40) / Priya (0.50 x 0.35), old evidence only
 * So rankRoutes selects Judge B (mutual Judge A), Noor, Tessa; Mira and Dev are the
 * reroute queue.
 */
const HAND_TIES: TieSpec[] = [
  ["cr_you", "cr_judge_a", "met", 0.92, "Met at a Toronto creator brunch; text most weeks"],
  ["cr_you", "cr_05", "shared_buyers", 0.72, "Share 14 buyers"],
  ["cr_you", "cr_06", "community", 0.5, "Both mods of the Toronto Creators Collective Discord"],
  ["cr_you", "cr_07", "email", 0.45, "Emailed 9 times since March"],
  ["cr_you", "cr_08", "contact", 0.45, "In each other's phone contacts"],
  ["cr_you", "cr_09", "met", 0.5, "Met at a Kensington Market pop-up"],
  ["cr_you", "cr_03", "community", 0.15, "Both in the Glow-Up Creators Discord, never talked"],
  ["cr_you", "cr_02", "contact", 0.12, "Saved contact from a 2023 event, no messages since"],
  ["cr_judge_a", "cr_judge_b", "email", 0.9, "Co-hosted 3 lives; email most weeks"],
  ["cr_judge_a", "cr_13", "community", 0.5, "Same skincare creators group chat"],
  ["cr_judge_a", "cr_37", "met", 0.55, "Met at a Queen West product launch"],
  ["cr_05", "cr_01", "met", 0.78, "Studio-mates at a Queen West co-working space"],
  ["cr_06", "cr_02", "shared_buyers", 0.7, "Share 22 buyers"],
  ["cr_07", "cr_03", "email", 0.45, "Emailed 12 times this year"],
  ["cr_09", "cr_04", "community", 0.35, "Same Sunday run club"],
  ["cr_08", "cr_04", "met", 0.4, "Train at the same Leslieville gym"],
  // Background check paths (Ines asked about Lumen a month ago; Amara answered direct).
  ["cr_10", "cr_15", "met", 0.6, "Met at a Toronto beauty meetup"],
  ["cr_15", "cr_01", "community", 0.55, "Both in the Toronto Beauty Collabs Slack"],
  ["cr_10", "cr_23", "email", 0.5, "Emailed 6 times since June"],
  ["cr_23", "cr_02", "met", 0.6, "Met at a skincare brand mixer"],
];

/** Creators whose ties are hand-placed; random ties never connect two of them. */
const KEY_CREATORS = new Set([
  "cr_you", "cr_judge_a", "cr_judge_b",
  "cr_01", "cr_02", "cr_03", "cr_04", // Lumen insiders
  "cr_05", "cr_06", "cr_07", "cr_08", "cr_09", // requester's mutuals
]);

/** Random ties that touch a key creator are capped so they never beat the demo paths. */
const KEY_TIE_WEIGHT_CAP = 0.45;
export const TARGET_TIE_COUNT = 120;

const COMMUNITIES = [
  "Toronto Creators Collective Discord",
  "6ix Fitness Creators group chat",
  "Food Pics TO Slack",
  "Indie Tech Reviewers forum",
  "Toronto Beauty Collabs Slack",
];
const MEET_PLACES = [
  "a Toronto creator brunch",
  "a Distillery District pop-up",
  "a Waterloo tech meetup",
  "a run club social",
  "a food festival booth",
];

const TIE_WEIGHT_RANGE: Record<TieType, [number, number]> = {
  met: [0.45, 0.7],
  email: [0.35, 0.65],
  shared_buyers: [0.3, 0.6],
  contact: [0.2, 0.4],
  community: [0.15, 0.35],
};

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function makeTie(id: string, a: string, b: string, type: TieType, weight: number, detail: string): TieRow {
  const [x, y] = a < b ? [a, b] : [b, a];
  return { id, a_id: x, b_id: y, type, weight, detail };
}

function randomTieDetail(type: TieType, rng: () => number): string {
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  switch (type) {
    case "shared_buyers":
      return `Share ${3 + Math.floor(rng() * 20)} buyers`;
    case "email":
      return `Emailed ${2 + Math.floor(rng() * 12)} times this year`;
    case "community":
      return `Both in the ${pick(COMMUNITIES)}`;
    case "contact":
      return "In each other's phone contacts";
    case "met":
      return `Met at ${pick(MEET_PLACES)}`;
  }
}

function buildTies(creatorIds: readonly string[], rng: () => number): TieRow[] {
  const ties: TieRow[] = [];
  const seen = new Set<string>();
  const degree = new Map<string, number>(creatorIds.map((id) => [id, 0]));
  const nextId = () => `tie_${String(ties.length + 1).padStart(3, "0")}`;
  const add = (a: string, b: string, type: TieType, w: number, detail: string) => {
    ties.push(makeTie(nextId(), a, b, type, w, detail));
    seen.add(pairKey(a, b));
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  };

  for (const [a, b, type, w, detail] of HAND_TIES) add(a, b, type, w, detail);

  // The requester's network is entirely hand-placed.
  const pool = creatorIds.filter((id) => id !== "cr_you");
  const tieTypes: TieType[] = ["shared_buyers", "email", "community", "contact", "met"];

  const tryRandom = (a: string, b: string): boolean => {
    if (a === b || seen.has(pairKey(a, b))) return false;
    const aKey = KEY_CREATORS.has(a);
    const bKey = KEY_CREATORS.has(b);
    if (aKey && bKey) return false;
    const type = tieTypes[Math.floor(rng() * tieTypes.length)];
    const [lo, hi] = TIE_WEIGHT_RANGE[type];
    let w = round2(lo + rng() * (hi - lo));
    if (aKey || bKey) w = Math.min(w, KEY_TIE_WEIGHT_CAP);
    add(a, b, type, w, randomTieDetail(type, rng));
    return true;
  };

  // 1) No isolated creators.
  for (const id of pool) {
    let guard = 0;
    while ((degree.get(id) ?? 0) === 0 && guard++ < 100) {
      tryRandom(id, pool[Math.floor(rng() * pool.length)]);
    }
  }
  // 2) Fill to the target count.
  let guard = 0;
  while (ties.length < TARGET_TIE_COUNT && guard++ < 10_000) {
    tryRandom(pool[Math.floor(rng() * pool.length)], pool[Math.floor(rng() * pool.length)]);
  }
  return ties;
}

// ---------------------------------------------------------------- background answers

export interface SeedRoute {
  id: string;
  check_id: string;
  insider_id: string;
  path: string[];
  score: number;
  status: "answered";
}

export interface SeedAnswer {
  id: string;
  route_id: string;
  rate_range: string | null;
  days_to_pay: number | null;
  contact: string | null;
  again: AgainValue;
  red_flags: string | null;
  note: string | null;
  created_at: string;
  days_to_pay_label: string | null;
}

export interface SeedData {
  creators: CreatorRow[];
  brands: BrandRow[];
  evidence: EvidenceRow[];
  ties: TieRow[];
  checks: CheckRow[];
  routes: SeedRoute[];
  answers: SeedAnswer[];
}

/** Builds the full demo dataset. Pure and deterministic. */
export function buildSeedData(): SeedData {
  const rng = mulberry32(SEED_RNG_SEED);

  const creators: CreatorRow[] = CREATOR_SPECS.map(([id, name, handle, niche, followers, city]) => ({
    id,
    name,
    handle,
    niche,
    followers,
    city,
    is_judge: id === SEED_IDS.judgeA || id === SEED_IDS.judgeB ? 1 : 0,
    token: null,
  }));

  const brands: BrandRow[] = BRAND_SPECS.map(([id, name, domain, kind, parent]) => ({
    id,
    name,
    domain,
    kind,
    parent_brand_id: parent,
  }));

  const evidence: EvidenceRow[] = EVIDENCE_SPECS.map((e) => ({
    id: e.id,
    creator_id: e.creator,
    brand_id: e.brand,
    type: e.type,
    detail: e.detail,
    first_at: daysAgo(e.firstDaysAgo),
    last_at: daysAgo(e.lastDaysAgo),
    amount_usd: e.amountUsd ?? null,
    days_to_pay: e.daysToPay ?? null,
    weight: e.weight,
  }));

  const ties = buildTies(
    creators.map((c) => c.id),
    rng,
  );

  const checks: CheckRow[] = [
    {
      id: SEED_IDS.backgroundCheck,
      requester_id: "cr_10",
      brand_id: SEED_IDS.lumen,
      goal: "paid post deal",
      offer_text: null,
      status: "complete",
      created_at: daysAgo(30),
    },
  ];

  const routes: SeedRoute[] = [
    { id: "rt_seed_bg_1", check_id: SEED_IDS.backgroundCheck, insider_id: SEED_IDS.insiderOnTime, path: ["cr_10", "cr_15"], score: 0.6, status: "answered" },
    { id: "rt_seed_bg_2", check_id: SEED_IDS.backgroundCheck, insider_id: SEED_IDS.insiderLate, path: ["cr_10", "cr_23", "cr_02"], score: 0.48, status: "answered" },
  ];

  const answers: SeedAnswer[] = [
    {
      id: "ans_seed_ok",
      route_id: "rt_seed_bg_1",
      rate_range: "$1,500-$2,000 per reel",
      days_to_pay: 42,
      contact: "Lumen partnerships team directly",
      again: "yes",
      red_flags: null,
      note: "Booked direct with Lumen. Clear brief, paid in 42 days (net-45).",
      created_at: daysAgo(29),
      days_to_pay_label: null, // background answers carry exact day counts
    },
    {
      id: "ans_seed_late",
      route_id: "rt_seed_bg_2",
      rate_range: "$900-$1,100 per post",
      days_to_pay: 97,
      contact: "Glow Agency account team",
      again: "no",
      red_flags: "Late payment through the agency",
      note: "Booked through Glow Agency. Agency paid 97 days late after three reminders.",
      created_at: daysAgo(28),
      days_to_pay_label: null,
    },
  ];

  return { creators, brands, evidence, ties, checks, routes, answers };
}
