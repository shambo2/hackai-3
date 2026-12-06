/**
 * A realistic demo run as contract data: one full event sequence for a Lumen Skincare check
 * plus example request/response bodies. CLIENT-SAFE. Used by contracts/reducer tests, and
 * by pages to build and preview the board before the API routes exist:
 *   applyEvents(null, DEMO_EVENTS)  // the finished board
 *
 * Names and ids follow the seed (src/lib/db/seed-data.ts); tie ids, route ids and times
 * are illustrative. Invented data only (.example domains). No tokens in events.
 */
import type {
  AdminStateResponse,
  Answer,
  BoardEvent,
  BoardEventOf,
  CreateCheckRequest,
  EventPayloads,
  EventType,
  EvidenceChip,
  GraphLink,
  GraphNode,
  OfferFlag,
  InsiderPage,
  JoinResponse,
  MutualPage,
  Route,
  RouteHop,
} from "./contracts";

export const DEMO_CHECK_ID = "chk_demo0000001";
const T0 = Date.parse("2026-12-06T15:00:50.000Z");
const at = (sec: number) => new Date(T0 + sec * 1000).toISOString();

// ---------------------------------------------------------------- map

const node = (id: string, name: string, kind: GraphNode["kind"], niche: GraphNode["niche"], followers: number | null): GraphNode => ({
  id,
  name,
  kind,
  niche,
  followers,
});

export const DEMO_NODES: GraphNode[] = [
  node("cr_you", "Riley Moreau", "you", "beauty", 6200),
  node("cr_judge_a", "Judge A", "creator", "beauty", 12400),
  node("cr_judge_b", "Judge B", "creator", "beauty", 38000),
  node("cr_05", "Maya Lindqvist", "creator", "beauty", 17600),
  node("cr_01", "Noor Haddad", "creator", "beauty", 54200),
  node("cr_06", "Kofi Mensah", "creator", "food", 12300),
  node("cr_02", "Tessa Okafor", "creator", "beauty", 22800),
  node("cr_08", "Owen Takahashi", "creator", "fitness", 4500),
  node("cr_04", "Dev Arora", "creator", "fitness", 31000),
  node("br_lumen", "Lumen Skincare", "brand", null, null),
  node("br_glow", "Glow Agency", "brand", null, null),
];

const tie = (id: string, source: string, target: string, tieType: GraphLink["tieType"], weight: number): GraphLink => ({
  id,
  source,
  target,
  kind: "tie",
  tieType,
  weight,
});
const evl = (creatorId: string, brandId: string, weight: number): GraphLink => ({
  id: `evl:${creatorId}:${brandId}`,
  source: creatorId,
  target: brandId,
  kind: "evidence",
  tieType: null,
  weight,
});

export const DEMO_LINKS: GraphLink[] = [
  tie("tie_001", "cr_you", "cr_judge_a", "met", 0.92),
  tie("tie_009", "cr_judge_a", "cr_judge_b", "email", 0.9),
  tie("tie_002", "cr_you", "cr_05", "shared_buyers", 0.72),
  tie("tie_020", "cr_05", "cr_01", "community", 0.6),
  tie("tie_003", "cr_you", "cr_06", "community", 0.5),
  tie("tie_021", "cr_06", "cr_02", "met", 0.55),
  tie("tie_005", "cr_you", "cr_08", "contact", 0.45),
  tie("tie_022", "cr_08", "cr_04", "met", 0.7),
  evl("cr_judge_b", "br_lumen", 0.95),
  evl("cr_01", "br_lumen", 0.55),
  evl("cr_02", "br_glow", 0.5),
  evl("cr_04", "br_lumen", 0.2),
];

// ---------------------------------------------------------------- insiders

const chip = (c: Partial<EvidenceChip> & Pick<EvidenceChip, "id" | "type" | "detail" | "score">): EvidenceChip => ({
  brandId: "br_lumen",
  brandName: "Lumen Skincare",
  lastAt: at(-40 * 86400),
  amountUsd: null,
  daysToPay: null,
  redacted: false,
  ...c,
});

/** Before the insider answers (privacy): type + brand + recency only. */
const REDACTED_DETAIL: Record<EvidenceChip["type"], string> = {
  invoice: "Invoice to",
  email: "Email thread with",
  post: "Post for",
  answer: "Answer about",
  contract: "Contract with",
};
const redact = (c: EvidenceChip): EvidenceChip => ({
  ...c,
  detail: `${REDACTED_DETAIL[c.type]} ${c.brandName}`,
  amountUsd: null,
  daysToPay: null,
  redacted: true,
});
const redacted = <T extends { evidence: EvidenceChip[] }>(i: T): T => ({ ...i, evidence: i.evidence.map(redact) });

const insiders = {
  judgeB: {
    id: "cr_judge_b",
    name: "Judge B",
    handle: "judge.b.demo",
    niche: "beauty" as const,
    followers: 38000,
    score: 1,
    evidence: [
      chip({ id: "ev_lumen_invoice_1", type: "invoice", detail: "$1,800 · paid in 58 days", score: 0.86, amountUsd: 1800, daysToPay: 58 }),
      chip({ id: "ev_lumen_email_1", type: "email", detail: "11 emails with Lumen partnerships", score: 0.84, lastAt: at(-18 * 86400) }),
    ],
  },
  noor: {
    id: "cr_01",
    name: "Noor Haddad",
    handle: "noorglows.demo",
    niche: "beauty" as const,
    followers: 54200,
    score: 0.36,
    evidence: [chip({ id: "ev_03", type: "invoice", detail: "$1,500 · paid in 44 days", score: 0.56, amountUsd: 1500, daysToPay: 44, lastAt: at(-150 * 86400) })],
  },
  tessa: {
    id: "cr_02",
    name: "Tessa Okafor",
    handle: "tessa.skin.demo",
    niche: "beauty" as const,
    followers: 22800,
    score: 0.31,
    evidence: [
      chip({ id: "ev_glow_invoice_1", type: "invoice", brandId: "br_glow", brandName: "Glow Agency", detail: "$1,000 · paid in 97 days", score: 0.69, amountUsd: 1000, daysToPay: 97, lastAt: at(-95 * 86400) }),
    ],
  },
  dev: {
    id: "cr_04",
    name: "Dev Arora",
    handle: "devlifts.demo",
    niche: "fitness" as const,
    followers: 31000,
    score: 0.12,
    evidence: [chip({ id: "ev_09", type: "invoice", detail: "$700 · paid in 30 days", score: 0.13, amountUsd: 700, daysToPay: 30, lastAt: at(-480 * 86400) })],
  },
};

// ---------------------------------------------------------------- routes

const hop = (id: string, name: string, role: RouteHop["role"], tieType: RouteHop["tie"] = null, w: number | null = null, linkId: string | null = null): RouteHop => ({
  id,
  name,
  role,
  tie: tieType,
  tieWeight: w,
  linkId,
});

function route(r: Pick<Route, "id" | "rank" | "score" | "insiderId" | "insiderName" | "mutualId" | "mutualName" | "hops" | "deadlineAt"> & Partial<Route>): Route {
  return {
    status: "pending",
    linkIds: r.hops.map((h) => h.linkId).filter((x): x is string => x !== null),
    forwardedAt: null,
    answeredAt: null,
    stallReason: null,
    replacesRouteId: null,
    replacedByRouteId: null,
    intro: null,
    ...r,
  };
}

export const DEMO_ROUTES = {
  judgeB: route({
    id: "rt_demo_judgeb",
    rank: 1,
    score: 1.197,
    insiderId: "cr_judge_b",
    insiderName: "Judge B",
    mutualId: "cr_judge_a",
    mutualName: "Judge A",
    hops: [hop("cr_you", "Riley Moreau", "you", "met", 0.92, "tie_001"), hop("cr_judge_a", "Judge A", "mutual", "email", 0.9, "tie_009"), hop("cr_judge_b", "Judge B", "insider")],
    deadlineAt: null, // judge route: no timer
  }),
  noor: route({
    id: "rt_demo_noor",
    rank: 2,
    score: 0.43,
    insiderId: "cr_01",
    insiderName: "Noor Haddad",
    mutualId: "cr_05",
    mutualName: "Maya Lindqvist",
    hops: [hop("cr_you", "Riley Moreau", "you", "shared_buyers", 0.72, "tie_002"), hop("cr_05", "Maya Lindqvist", "mutual", "community", 0.6, "tie_020"), hop("cr_01", "Noor Haddad", "insider")],
    deadlineAt: at(100), // the stall target: DEMO_STALL_AFTER_MS
  }),
  tessa: route({
    id: "rt_demo_tessa",
    rank: 3,
    score: 0.377,
    insiderId: "cr_02",
    insiderName: "Tessa Okafor",
    mutualId: "cr_06",
    mutualName: "Kofi Mensah",
    hops: [hop("cr_you", "Riley Moreau", "you", "community", 0.5, "tie_003"), hop("cr_06", "Kofi Mensah", "mutual", "met", 0.55, "tie_021"), hop("cr_02", "Tessa Okafor", "insider")],
    deadlineAt: null, // answered by the late-answer timer
  }),
  dev: route({
    id: "rt_demo_dev",
    rank: 4,
    score: 0.2,
    insiderId: "cr_04",
    insiderName: "Dev Arora",
    mutualId: "cr_08",
    mutualName: "Owen Takahashi",
    hops: [hop("cr_you", "Riley Moreau", "you", "contact", 0.45, "tie_005"), hop("cr_08", "Owen Takahashi", "mutual", "met", 0.7, "tie_022"), hop("cr_04", "Dev Arora", "insider")],
    deadlineAt: null, // reroute replacement: no timer
    replacesRouteId: "rt_demo_noor",
  }),
};

// ---------------------------------------------------------------- answers

export const DEMO_ANSWERS: Record<"judgeB" | "late", Answer> = {
  judgeB: {
    id: "ans_judgeB",
    routeId: "rt_demo_judgeb",
    insiderId: "cr_judge_b",
    insiderName: "Judge B",
    viaName: "Judge A",
    rateRange: "$1,500-$2,000",
    daysToPay: 60,
    daysToPayLabel: "46-75 days (net-60)",
    contact: "Dana, brand partnerships",
    again: "yes",
    redFlags: null,
    note: "Paid $1,800, net-60. Ask for Dana, not the agency.",
    createdAt: at(80),
    live: true,
  },
  late: {
    id: "ans_seed_late",
    routeId: "rt_demo_tessa",
    insiderId: "cr_02",
    insiderName: "Tessa Okafor",
    viaName: "Kofi Mensah",
    rateRange: "$750-$1,000",
    daysToPay: 97,
    daysToPayLabel: null,
    contact: "Glow Agency talent desk",
    again: "no",
    redFlags: "Paid late after three reminders",
    note: "Booked through Glow Agency. Agency paid 97 days late after three reminders.",
    createdAt: at(110),
    live: false,
  },
};

// ---------------------------------------------------------------- events

let nextId = 0;
function ev<K extends EventType>(sec: number, type: K, payload: EventPayloads[K]): BoardEvent {
  nextId += 1;
  return { id: nextId, checkId: DEMO_CHECK_ID, ts: at(sec), type, payload } as BoardEventOf<K>;
}

const INTRO = {
  subject: "Quick intro: Riley to Judge B (Lumen Skincare)",
  body: "Hi Judge A, could you introduce me to Judge B? I'm pricing a paid reel with Lumen Skincare and would value ten minutes of their time. Thanks, Riley",
};

/** created -> insiders -> routes -> forwarded -> answered -> stalled -> rerouted -> late answer -> brief -> ready -> offer. */
// ---------------------------------------------------------------- the rehearsed offer (F12)

/**
 * The rehearsed offer, word for word the same as DEMO_OFFER_TEXT in src/lib/llm/demo-ids.ts
 * (contract modules stay client-safe, so it is copied; a test keeps the two equal).
 */
export const DEMO_FIXTURE_OFFER_TEXT =
  "Hi! I'm Kara from Glow Agency, the official creator partner for Lumen Skincare. " +
  "We'd love you for a paid reel: $2,500, paid net-15. To lock your spot, send a $149 refundable " +
  "starter-kit fee today. Dana on the Lumen team approved you personally, but this offer expires in 24 hours. " +
  "Reply to kara@lumen-skincare-partners.example";

const STATUS_WORD: Record<OfferFlag["status"], string> = { consistent: "Checks out", contradicted: "Contradicted", unverified: "Unverified" };
const JUDGE_B_CITE = { id: "ans_judgeB", kind: "answer", label: "Judge B's answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", excerpt: "Paid $1,800, net-60. Ask for Dana, not the agency.", when: "just now" } as const;
const LATE_CITE = { id: "ans_seed_late", kind: "answer", label: "Tessa's answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", excerpt: "Agency paid 97 days late after three reminders." } as const;
const OFFER_FLAGS: OfferFlag[] = [
  {
    id: "of_demo_domain",
    claim: "Sender is Lumen's official partner, writing from lumen-skincare-partners.example",
    status: "contradicted",
    reason: "Lumen's real site is lumenskincare.example, and the sender's domain was registered 9 days ago.",
    citations: [{ id: "pf_offer_domain_age", kind: "post", label: "Domain record", excerpt: "lumen-skincare-partners.example registered 9 days ago." }],
  },
  {
    id: "of_demo_rate",
    claim: "Pays $2,500 for one reel",
    status: "unverified",
    reason: "Insiders reported $1,800 per reel, below $2,500; get it in writing from Lumen itself.",
    citations: [JUDGE_B_CITE],
  },
  {
    id: "of_demo_terms",
    claim: "Paid net-15",
    status: "unverified",
    reason: "One insider was paid in 58 days, and Glow Agency paid another 97 days late. Get net-15 in writing.",
    citations: [JUDGE_B_CITE, LATE_CITE],
  },
  {
    id: "of_demo_fee",
    claim: "A $149 starter-kit fee is required upfront",
    status: "contradicted",
    reason: "Lumen says it never charges creators; paying first is a known scam pattern.",
    citations: [{ id: "pf_lumen_no_fees", kind: "post", label: "Lumen's creator FAQ", excerpt: "We never charge creators fees." }],
  },
  {
    id: "of_demo_dana",
    claim: "Dana on the Lumen team approved you personally",
    status: "unverified",
    reason: "Dana is the right contact per an insider; confirm with her directly, not by replying.",
    citations: [JUDGE_B_CITE],
  },
  {
    id: "of_demo_deadline",
    claim: "The offer expires in 24 hours",
    status: "unverified",
    reason: "Nothing confirms it; tight deadlines are a common pressure tactic in fake offers.",
    citations: [LATE_CITE],
  },
];

export const DEMO_EVENTS: BoardEvent[] = [
  ev(0, "check.created", {
    check: {
      id: DEMO_CHECK_ID,
      status: "running",
      stage: "finding_insiders",
      goal: "paid reel deal",
      offerText: null,
      createdAt: at(0),
      requester: { id: "cr_you", name: "Riley Moreau" },
    },
    target: {
      id: "br_lumen",
      name: "Lumen Skincare",
      domain: "lumenskincare.example",
      kind: "brand",
      related: [{ id: "br_glow", name: "Glow Agency", kind: "agency" }],
    },
    graph: { nodes: DEMO_NODES, links: DEMO_LINKS },
  }),
  ev(0, "ai.step", {
    step: {
      id: "ai_parse",
      step: "parseTarget",
      source: "cache",
      summary: "Read “Lumen Skincare” as lumenskincare.example (skincare brand), agency Glow Agency",
      details: [],
      at: at(0),
    },
  }),
  ev(1, "ai.step", {
    step: {
      id: "ai_match",
      step: "matchEvidence",
      source: "cache",
      summary: "Matched 4 of 5 records to Lumen Skincare or Glow Agency",
      details: [
        { text: "Invoice to Lumen Skincare for 1 reel + 3 stories", reason: "Refers to Lumen Skincare by name." },
        { text: "Invoice to Glow Agency for a Lumen campaign post", reason: "Glow Agency runs Lumen Skincare's creator deals." },
        { text: "Email thread with brand partnerships", reason: "The sender domain is lumenskincare.example." },
        { text: "Sponsored reel tagged #lumenpartner", reason: "The tag names Lumen." },
      ],
      at: at(1),
    },
  }),
  ev(1, "insider.found", { insider: redacted(insiders.judgeB) }),
  ev(1, "insider.found", { insider: redacted(insiders.noor) }),
  ev(1, "insider.found", { insider: redacted(insiders.tessa) }),
  ev(2, "route.ranked", { route: DEMO_ROUTES.judgeB }),
  ev(2, "route.ranked", { route: DEMO_ROUTES.noor }),
  ev(2, "route.ranked", { route: DEMO_ROUTES.tessa }),
  ev(2, "check.status", { status: "running", stage: "waiting_for_answers" }),
  ev(55, "route.forwarded", { routeId: "rt_demo_judgeb", deadlineAt: null }),
  ev(62, "ai.step", {
    step: {
      id: "ai_questions",
      step: "designQuestions",
      source: "cache",
      summary: "Wrote 4 one-tap questions for Judge B",
      details: [
        { text: "What did Lumen pay per reel?", reason: null },
        { text: "Who should Riley ask for?", reason: null },
        { text: "How long did they take to pay?", reason: null },
        { text: "Would you work with them again?", reason: null },
      ],
      at: at(62),
    },
  }),
  ev(80, "route.answered", { routeId: "rt_demo_judgeb", answer: DEMO_ANSWERS.judgeB }),
  ev(80, "insider.found", { insider: insiders.judgeB }),
  ev(100, "route.stalled", { routeId: "rt_demo_noor", reason: "timeout", answer: null }),
  ev(100, "insider.found", { insider: redacted(insiders.dev) }),
  ev(100, "route.rerouted", { routeId: "rt_demo_noor", newRoute: DEMO_ROUTES.dev }),
  ev(110, "route.answered", { routeId: "rt_demo_tessa", answer: DEMO_ANSWERS.late }),
  ev(110, "insider.found", { insider: insiders.tessa }),
  ev(114, "check.status", { status: "running", stage: "writing_brief" }),
  ev(117, "ai.step", {
    step: { id: "ai_brief", step: "synthesizeBrief", source: "cache", summary: "Drafted 4 brief lines from 3 answers and 4 records", details: [], at: at(117) },
  }),
  ev(117, "ai.step", {
    step: {
      id: "ai_grounding",
      step: "grounding",
      source: "code",
      summary: "Removed 1 line with no source",
      details: [{ text: "Lumen usually pays bonuses for reels over 50K views.", reason: "No source" }],
      at: at(117),
    },
  }),
  ev(118, "brief.item", {
    item: {
      id: "bi_demo_1",
      kind: "ask_for",
      text: "Ask for $1,800; Lumen paid that on a recent invoice for 1 reel + 3 stories.",
      citations: [
        { id: "ans_judgeB", kind: "answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", excerpt: "Paid $1,800, net-60.", when: "just now" },
        { id: "ev_lumen_invoice_1", kind: "invoice", author: "Judge B", excerpt: "Invoice to Lumen Skincare · $1,800 · 1 reel + 3 stories, paid net-60", when: "40 d ago" },
      ],
    },
  }),
  ev(118, "brief.item", {
    item: {
      id: "bi_demo_2",
      kind: "avoid",
      text: "Go direct to Lumen, not Glow Agency: the agency paid 97 days late.",
      citations: [{ id: "ans_seed_late", kind: "answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", excerpt: "Agency paid 97 days late after three reminders." }],
    },
  }),
  ev(118, "brief.item", {
    item: {
      id: "bi_demo_3",
      kind: "contact",
      text: "Ask for Dana in brand partnerships.",
      citations: [{ id: "ans_judgeB", kind: "answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", excerpt: "Ask for Dana, not the agency." }],
    },
  }),
  ev(119, "intro.drafted", { routeId: "rt_demo_judgeb", intro: INTRO }),
  ev(119, "brief.ready", {
    itemCount: 3,
    droppedCount: 1,
    dropped: [{ kind: "ask_for", text: "Lumen usually pays bonuses for reels over 50K views.", reason: "no_source" }],
  }),
  ev(119, "check.status", { status: "complete", stage: "done" }),
  // The rehearsed offer, word for word what the real server checks, with its 6 claims.
  ev(150, "offer.submitted", { offerText: DEMO_FIXTURE_OFFER_TEXT }),
  ...OFFER_FLAGS.map((flag, i) => ev(152 + i * 0.4, "offer.flag", { flag })),
  ev(155, "ai.step", {
    step: {
      id: "ai_offer_1",
      step: "checkOffer",
      source: "cache",
      summary: `Checked ${OFFER_FLAGS.length} claims in the offer`,
      details: OFFER_FLAGS.map((f) => ({ text: f.claim, reason: `${STATUS_WORD[f.status]}: ${f.reason}` })),
      at: at(155),
    },
  }),
];

// ---------------------------------------------------------------- request/response examples

export const DEMO_CREATE_CHECK: CreateCheckRequest = { brand: "Lumen Skincare", goal: "paid reel deal" };

/** Illustrative token (not a real one; real tokens come from newToken()). */
const EXAMPLE_TOKEN = "EXAMPLEtokenEXAMPLEtok_A";

export const DEMO_JOIN: JoinResponse = { slot: "A", name: "Sam", token: EXAMPLE_TOKEN, url: `/f/${EXAMPLE_TOKEN}` };

export const DEMO_MUTUAL_PAGE: MutualPage = {
  state: "open",
  you: { name: "Judge A" },
  requester: { name: "Riley Moreau", handle: "riley.moreau.makes.demo", niche: "beauty", followers: 6200 },
  insider: { name: "Judge B", handle: "judge.b.demo", niche: "beauty", followers: 38000 },
  brand: { name: "Lumen Skincare", kind: "brand" },
  goal: "paid reel deal",
  why: "Judge B sent Lumen Skincare an invoice 40 days ago.",
  intro: INTRO,
};

export const DEMO_INSIDER_PAGE: InsiderPage = {
  state: "open",
  you: { name: "Judge B" },
  requester: { name: "Riley Moreau", handle: "riley.moreau.makes.demo", niche: "beauty", followers: 6200 },
  mutual: { name: "Judge A" },
  brand: { name: "Lumen Skincare", kind: "brand" },
  goal: "paid reel deal",
  questions: [
    { id: "rate", field: "rate_range", label: "What did Lumen pay per reel?", options: ["Under $500", "$500-$1,500", "$1,500-$2,000", "$2,000+"] },
    { id: "who", field: "contact", label: "Who should Riley ask for?", options: ["Dana, brand partnerships", "Glow Agency talent desk", "Not sure"] },
    { id: "pay", field: "days_to_pay", label: "How long did they take to pay?", options: ["Under 30 days", "30-45 days", "46-75 days (net-60)", "75+ days"] },
    { id: "again", field: "again", label: "Would you work with them again?", options: ["yes", "no", "unsure"] },
  ],
  noteMax: 1000,
};

export const DEMO_ADMIN_STATE: AdminStateResponse = {
  demoMode: true,
  latestCheckId: DEMO_CHECK_ID,
  judges: [
    { slot: "A", name: "Sam", joined: true },
    { slot: "B", name: "Judge B", joined: false },
  ],
  timers: [
    { timer: "stall", dueAt: at(100), done: false },
    { timer: "late_answer", dueAt: at(110), done: false },
    { timer: "judge_b_answer", dueAt: null, done: false },
    { timer: "brief", dueAt: null, done: false },
  ],
};
