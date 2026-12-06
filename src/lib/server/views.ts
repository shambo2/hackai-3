// Builders from DB rows to the contract shapes in src/lib/api/contracts.ts. Pure reads.
// Nothing here ever reads or returns a token column.
import type {
  Answer,
  CheckInfo,
  CheckStage,
  CitationSource,
  EvidenceChip,
  Graph,
  GraphLink,
  GraphNode,
  Insider,
  PersonCard,
  Route,
  RouteHop,
  TargetBrand,
} from "@/lib/api/contracts";
import { ageInDays, classifyRedFlag, decayFactor, formatFollowers, insiderScores, type InsiderScore } from "@/lib/graph";
import { loadAllEvidenceInputs, loadTargetBrandIds } from "@/lib/db/graph-input";
import { clipText, FIELD_CAPS } from "@/lib/db/field-caps";
import type { Db } from "@/lib/db/open";
import {
  getAnswer,
  getBrand,
  getBrandFamilyIds,
  getCreator,
  getRoute,
  listAllEvidence,
  listBrands,
  listCreators,
  listTies,
} from "@/lib/db/queries";
import type { AnswerRow, CheckRow, CreatorRow, EvidenceRow, RouteRow, TieRow } from "@/lib/db/types";
import type { PublicFact } from "@/lib/llm/schemas";
import { mutualIdOf, parsePath } from "./checks";

const CAP = FIELD_CAPS;
const clip = (s: string | null | undefined, max: number): string => clipText(s, max) ?? "";
const clip01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

export function creatorName(db: Db, id: string | null | undefined): string {
  if (!id) return "";
  return clip(getCreator(db, id)?.name ?? "Unknown", CAP.personName) || "Unknown";
}

export function personCard(c: CreatorRow | undefined): PersonCard {
  return {
    name: clip(c?.name ?? "Unknown", CAP.personName) || "Unknown",
    handle: c ? clip(c.handle, 80) : null,
    niche: c?.niche ?? null,
    followers: c?.followers ?? null,
  };
}

// ---------------------------------------------------------------- check + target

export function checkInfo(db: Db, check: CheckRow, stage: CheckStage): CheckInfo {
  return {
    id: check.id,
    status: check.status,
    stage,
    goal: clip(check.goal, CAP.goal),
    offerText: clipText(check.offer_text, CAP.offerText),
    createdAt: check.created_at,
    requester: { id: check.requester_id, name: creatorName(db, check.requester_id) },
  };
}

export function targetBrand(db: Db, brandId: string): TargetBrand {
  const brand = getBrand(db, brandId);
  if (!brand) throw new Error("targetBrand: unknown brand");
  const related = getBrandFamilyIds(db, brandId)
    .filter((id) => id !== brandId)
    .map((id) => getBrand(db, id))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .slice(0, 10)
    .map((b) => ({ id: b.id, name: clip(b.name, CAP.brandName), kind: b.kind }));
  return { id: brand.id, name: clip(brand.name, CAP.brandName), domain: brand.domain, kind: brand.kind, related };
}

// ---------------------------------------------------------------- insiders

/** Normalised (0..1) insider scores keyed by creator id: score / best score. */
export function normalisedScores(scores: readonly InsiderScore[]): Map<string, number> {
  const max = Math.max(0, ...scores.map((s) => s.score));
  return new Map(scores.filter((s) => s.score > 0).map((s) => [s.creatorId, max > 0 ? clip01(s.score / max) : 0]));
}

/** Generic, private-safe line per evidence type ("Invoice to Lumen Skincare"). */
const REDACTED_DETAIL: Record<EvidenceRow["type"], (brand: string) => string> = {
  invoice: (b) => `Invoice to ${b}`,
  email: (b) => `Email thread with ${b}`,
  post: (b) => `Post for ${b}`,
  answer: (b) => `Answer about ${b}`,
  contract: (b) => `Contract with ${b}`,
};

/**
 * Evidence chip. Privacy (Block 3): unless `reveal`, only type, brand and recency leave the
 * server: no amount, no days-to-pay, no raw detail (which can name contacts or terms).
 * `reveal` is true only once this insider's own answer has arrived on this check. Contracts follow
 * the same rule (DECISIONS 2026-12-06): terms hidden until that client answers, then shown; the
 * citation excerpt (evidenceExcerpt) shows the same text at the same moment.
 */
function evidenceChip(e: EvidenceRow, brandNames: Map<string, string>, now: Date, reveal: boolean): EvidenceChip {
  const brandName = clip(brandNames.get(e.brand_id) ?? "Unknown", CAP.brandName) || "Unknown";
  const base = {
    id: e.id,
    type: e.type,
    brandId: e.brand_id,
    brandName,
    lastAt: e.last_at,
    score: clip01(e.weight * decayFactor(ageInDays(e.last_at, now))),
  };
  if (!reveal) {
    return { ...base, detail: clip(REDACTED_DETAIL[e.type](brandName), CAP.evidenceDetail), amountUsd: null, daysToPay: null, redacted: true };
  }
  return { ...base, detail: clip(e.detail, CAP.evidenceDetail) || e.type, amountUsd: e.amount_usd, daysToPay: e.days_to_pay, redacted: false };
}

export interface InsiderContext {
  scores: InsiderScore[];
  normalised: Map<string, number>;
  familyIds: string[];
  now: Date;
}

/**
 * Insider card (InsiderSchema) for one creator in this target's family, or null if no evidence.
 * Chips are redacted unless `opts.reveal` (their answer is in; see evidenceChip).
 */
export function insiderView(db: Db, creatorId: string, ctx: InsiderContext, opts: { reveal?: boolean } = {}): Insider | null {
  const c = getCreator(db, creatorId);
  if (!c) return null;
  const brandNames = new Map(listBrands(db).map((b) => [b.id, b.name]));
  const family = new Set(ctx.familyIds);
  const evidence = listAllEvidence(db)
    .filter((e) => e.creator_id === creatorId && family.has(e.brand_id))
    .map((e) => evidenceChip(e, brandNames, ctx.now, opts.reveal === true))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, 20);
  if (evidence.length === 0) return null;
  return {
    id: c.id,
    name: clip(c.name, CAP.personName),
    handle: clip(c.handle, 80),
    niche: c.niche,
    followers: c.followers,
    score: ctx.normalised.get(creatorId) ?? 0,
    evidence,
  };
}

// ---------------------------------------------------------------- graph

/**
 * The map: the requester plus every creator in the target's network ("brands" for a brand or
 * agency, "managers" for a manager; see creators.network), the target family's brands, the
 * ties between shown creators, and insider -> brand evidence links. A brand board never shows
 * the manager world (and the reverse), so the Lumen board is the same as before managers.
 */
export function buildGraph(db: Db, check: CheckRow, ctx: InsiderContext): Graph {
  const family = new Set(ctx.familyIds);
  const network = getBrand(db, check.brand_id)?.kind === "manager" ? "managers" : "brands";
  const creators = listCreators(db).filter((c) => c.id === check.requester_id || c.network === network);
  const shown = new Set(creators.map((c) => c.id));
  const nodes: GraphNode[] = creators.map((c) => ({
    id: c.id,
    name: clip(c.name, CAP.brandName),
    kind: c.id === check.requester_id ? "you" : "creator",
    niche: c.niche,
    followers: c.followers,
  }));
  for (const b of listBrands(db).filter((b) => family.has(b.id))) {
    nodes.push({ id: b.id, name: clip(b.name, CAP.brandName), kind: "brand", niche: null, followers: null });
  }
  const links: GraphLink[] = listTies(db).filter((t) => shown.has(t.a_id) && shown.has(t.b_id)).map((t) => ({
    id: t.id,
    source: t.a_id,
    target: t.b_id,
    kind: "tie",
    tieType: t.type,
    weight: clip01(t.weight),
  }));
  const seen = new Set<string>();
  for (const e of listAllEvidence(db)) {
    if (!family.has(e.brand_id) || !ctx.normalised.has(e.creator_id) || !shown.has(e.creator_id)) continue;
    const id = `evl:${e.creator_id}:${e.brand_id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    links.push({ id, source: e.creator_id, target: e.brand_id, kind: "evidence", tieType: null, weight: ctx.normalised.get(e.creator_id) ?? 0 });
  }
  return { nodes: nodes.slice(0, 500), links: links.slice(0, 2000) };
}

// ---------------------------------------------------------------- routes

function tieIndex(db: Db): Map<string, TieRow> {
  const m = new Map<string, TieRow>();
  for (const t of listTies(db)) m.set(`${t.a_id}|${t.b_id}`, t);
  return m;
}

function tieBetween(ix: Map<string, TieRow>, a: string, b: string): TieRow | undefined {
  return a < b ? ix.get(`${a}|${b}`) : ix.get(`${b}|${a}`);
}

/** Contract Route for a stored route row at `rank`. Times/intro start empty; events fill them. */
export function routeView(db: Db, route: RouteRow, rank: number, extra: Partial<Route> = {}): Route {
  const path = parsePath(route);
  const ix = tieIndex(db);
  const hops: RouteHop[] = path.map((id, i) => {
    const next = path[i + 1];
    const tie = next ? tieBetween(ix, id, next) : undefined;
    const role: RouteHop["role"] = i === 0 ? "you" : i === path.length - 1 ? "insider" : "mutual";
    return {
      id,
      name: creatorName(db, id),
      role,
      tie: tie?.type ?? null,
      tieWeight: tie ? clip01(tie.weight) : null,
      linkId: tie?.id ?? null,
    };
  });
  const mutualId = mutualIdOf(route);
  return {
    id: route.id,
    rank,
    score: Math.max(0, route.score),
    status: route.status,
    insiderId: route.insider_id,
    insiderName: creatorName(db, route.insider_id),
    mutualId,
    mutualName: mutualId ? creatorName(db, mutualId) : null,
    hops,
    linkIds: hops.map((h) => h.linkId).filter((x): x is string => x !== null),
    deadlineAt: route.deadline_at,
    forwardedAt: null,
    answeredAt: null,
    stallReason: null,
    replacesRouteId: null,
    replacedByRouteId: null,
    intro: null,
    ...extra,
  };
}

// ---------------------------------------------------------------- answers + citations

/** Contract Answer. `route` is the route of THIS check it arrives on (for the late answer: Tessa's route). */
export function answerView(db: Db, a: AnswerRow, route: RouteRow, opts: { live: boolean; createdAt?: string }): Answer {
  const mutualId = mutualIdOf(route);
  return {
    id: a.id,
    routeId: route.id,
    insiderId: route.insider_id,
    insiderName: creatorName(db, route.insider_id),
    viaName: mutualId ? creatorName(db, mutualId) : null,
    rateRange: clipText(a.rate_range, CAP.rateRange),
    daysToPay: a.days_to_pay,
    daysToPayLabel: clipText(a.days_to_pay_label, CAP.daysToPayLabel),
    // Free text a person typed: never an email address or phone number on the board (boardSafeText).
    contact: clipText(boardSafeText(a.contact), CAP.contact),
    ...(a.again ? { again: a.again } : {}),
    redFlags: clipText(boardSafeText(a.red_flags), CAP.redFlags),
    note: clipText(boardSafeText(a.note), CAP.note),
    ...managerAnswerFields(a),
    createdAt: opts.createdAt ?? a.created_at,
    live: opts.live,
  };
}

/** Manager answer fields, only those that are set (brand answers get none: payload unchanged). */
function managerAnswerFields(a: AnswerRow): Partial<Pick<Answer, "commissionRange" | "contractLength" | "exitTerms" | "dealsCameIn">> {
  const out: Partial<Pick<Answer, "commissionRange" | "contractLength" | "exitTerms" | "dealsCameIn">> = {};
  const commission = clipText(a.commission_range, CAP.commissionRange);
  const length = clipText(a.contract_length, CAP.contractLength);
  const exit = clipText(a.exit_terms, CAP.exitTerms);
  if (commission) out.commissionRange = commission;
  if (length) out.contractLength = length;
  if (exit) out.exitTerms = exit;
  if (a.deals_came_in) out.dealsCameIn = a.deals_came_in;
  return out;
}

function whenLabel(iso: string, now: Date): string {
  const days = Math.floor(ageInDays(iso, now));
  if (!Number.isFinite(days) || days < 1) return "today";
  return `${days} d ago`;
}

/**
 * One red_flags text -> one flag per sentence or list item, so "Charged a $299 upfront fee.
 * Took a 30% cut of self-found deals." counts as two kinds, not one. Same separators as the
 * graph (, ; newline) plus sentence ends; a trailing period is dropped. Words are unchanged.
 * (Lives here so the excerpt and the /managers stats split the same way; managers.ts re-exports it.)
 */
export function splitRedFlagText(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/(?<=[.!?])\s+|[;\n]|,(?!\d{3}\b)/)
    .map((s) => s.trim().replace(/\.$/, "").trim())
    .filter((s) => s.length > 0);
}

const EMAIL_RE = /[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}/gi;
// A digit run with optional separators (space ( ) . / - and the en dash); it may open with "+",
// "(" or "(+" ("(416) 555-0199", "(+1) 416 555 0199") and never starts inside a number. Glued
// text before it ("phone-416-555-0199", "ref-4165550199") does not exempt it.
const PHONE_RE = /(?<![\d+(])(?:\(\+|[+(])?\d[\d\s()./–-]{5,}\d/g;
// Dates and year ranges inside a run are not phone digits: ISO ("2026-03-15"), slashed
// ("2026/03/15", "03/15/2026") and year ranges ("2024 - 2025", "2024-2025", "2024–2025"), only when
// the years look like years (19xx/20xx), so "2345-6789" is still a phone number.
const DATE_TOKEN_RE =
  /(?<!\d)(?:(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}\/\d{1,2}\/(?:19|20)\d{2}|(?:19|20)\d{2}\s*[-/–]\s*(?:19|20)\d{2})(?!\d)/g;
/** A run is a phone number when 7+ digits are left once its dates and year ranges are set aside. */
const hasPhoneDigits = (m: string) => (m.replace(DATE_TOKEN_RE, " ").match(/\d/g)?.length ?? 0) >= 7;
const EMAIL_HIDDEN = "(email hidden)";
const PHONE_HIDDEN = "(phone hidden)";

/**
 * Replace email addresses and phone numbers (7+ digits) with a visible placeholder ("(email
 * hidden)", "(phone hidden)"), or with nothing when `placeholders` is false, then tidy spacing.
 */
function withoutContactDetails(s: string, placeholders = true): string {
  const email = placeholders ? ` ${EMAIL_HIDDEN} ` : " ";
  const phone = placeholders ? ` ${PHONE_HIDDEN} ` : " ";
  return s
    .replace(EMAIL_RE, email)
    .replace(PHONE_RE, (m) => (hasPhoneDigits(m) ? phone : m))
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

function hasContactDetails(s: string): boolean {
  EMAIL_RE.lastIndex = 0;
  if (EMAIL_RE.test(s)) return true;
  return (s.match(PHONE_RE) ?? []).some(hasPhoneDigits);
}

/**
 * Board text (answer note, contact, red flags) with each email address or phone number replaced by
 * "(email hidden)" / "(phone hidden)", so the projector never shows one and the sentence still
 * reads. Text without either comes back byte-identical (seeded Lumen notes stay unchanged).
 */
export function boardSafeText(s: string | null | undefined): string | null {
  if (s == null) return null;
  if (!hasContactDetails(s)) return s;
  return withoutContactDetails(s);
}

// The brief's amount regex (MONEY_RE in src/lib/llm/demo-managers.ts, not exported there): a
// "Flagged: upfront fee $299" excerpt shows the same amounts the brief's fee line prints.
const MONEY_RE = /\$\s?\d[\d,]*/g;

/** Dollar amounts in a text, "$" plus digits and commas only (no free text), in order, deduped. */
function dollarAmounts(text: string): string[] {
  const out: string[] = [];
  for (const m of text.match(MONEY_RE) ?? []) {
    const a = m.replace(/\s/g, "").replace(/,+$/, "");
    if (/^\$\d[\d,]*$/.test(a) && !out.includes(a)) out.push(a);
  }
  return out;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Fixed label per counted red-flag kind; "other" has none (free text never reaches an excerpt). */
const FLAG_EXCERPT_LABEL: Partial<Record<NonNullable<ReturnType<typeof classifyRedFlag>>, string>> = {
  upfront_fee: "upfront fee",
  cut_of_own_deals: "cut of own deals",
  long_exclusive: "long lock-in",
};

/**
 * The red flags on a (seeded) manager answer, as fixed labels only: each flag classifyRedFlag
 * counts, deduped, in order, e.g. "upfront fee $299, cut of own deals, long lock-in". Free text and
 * "other" never show. The one thing taken from the text is a dollar amount ("$" and digits only),
 * added to the upfront-fee label: every amount in the client's flags, as the brief's fee line
 * reads them all (demo-managers amounts()), so each amount that line prints shows in a cited
 * excerpt. Null when there is no counted flag.
 */
export function managerFlagsExcerpt(redFlags: string | null | undefined): string | null {
  const kept: string[] = [];
  for (const f of splitRedFlagText(redFlags ?? null)) {
    const kind = classifyRedFlag(f);
    const label = kind ? FLAG_EXCERPT_LABEL[kind] : undefined;
    if (label && !kept.includes(label)) kept.push(label);
  }
  if (!kept.length) return null;
  const fee = kept.indexOf(FLAG_EXCERPT_LABEL.upfront_fee as string);
  const amounts = dollarAmounts(withoutContactDetails(redFlags ?? "", false));
  if (fee >= 0 && amounts.length) kept[fee] = `${kept[fee]} ${amounts.join(" and ")}`;
  return kept.join(", ");
}

/** Roles a contact may name, longest first; only these words ever reach an excerpt. */
const CONTACT_ROLES = [
  "partnerships team",
  "account manager",
  "account team",
  "talent manager",
  "talent lead",
  "talent team",
  "booking team",
  "founder",
  "manager",
  "owner",
  "agent",
] as const;
const CONTACT_CHANNELS: readonly [RegExp, string][] = [
  [/\be-?mail\b/i, "by email"],
  [/\b(phone|call|tel)\b/i, "by phone"],
  [/\b(text|sms)\b/i, "by text"],
  [/\b(dm|instagram|ig)\b/i, "by DM"],
];

/**
 * The contact a client named, as a fixed role phrasing only: "their <role>" plus the channel if
 * named ("their talent lead, by email"). Anything else (an address, a name, free text) reads
 * "shared a contact". Null when the field is empty.
 */
export function managerContactExcerpt(contact: string | null | undefined): string | null {
  const raw = contact?.trim();
  if (!raw) return null;
  // Addresses and numbers dropped outright: a placeholder's word ("email") must not read as a channel.
  const text = withoutContactDetails(raw, false).toLowerCase();
  // Whole words only: " talent lead " in " their talent lead by email ".
  const words = ` ${text.replace(/[^a-z]+/g, " ").trim()} `;
  const role = CONTACT_ROLES.find((r) => words.includes(` ${r} `));
  if (!role) return "shared a contact";
  const channel = CONTACT_CHANNELS.find(([re]) => re.test(text))?.[1];
  return channel ? `their ${role}, ${channel}` : `their ${role}`;
}

/**
 * Excerpt for a manager client's answer, built by code from the tapped fields (never the free-text
 * note), e.g. "Cut: 15-19% · Contract: 6 months · Leaving: 30 days notice, no fee · Would sign
 * again: yes · Got paid deals: yes · Flagged: upfront fee · Contact: their talent lead, by email".
 * Flags and contact are fixed labels only (managerFlagsExcerpt, managerContactExcerpt).
 * Empty string when none of the fields is set.
 */
export function managerAnswerExcerpt(
  a: Pick<AnswerRow, "commission_range" | "contract_length" | "exit_terms" | "again" | "deals_came_in"> &
    Partial<Pick<AnswerRow, "red_flags" | "contact">>,
): string {
  const parts: string[] = [];
  const add = (label: string, v: string | null | undefined) => {
    if (v && v.trim()) parts.push(`${label}: ${v.trim()}`);
  };
  add("Cut", a.commission_range);
  add("Contract", a.contract_length);
  // The client's own tap on how leaving went (not the contract's terms): "Had to pay to leave"
  // reads "Leaving: had to pay to leave".
  const exit = a.exit_terms?.trim();
  add("Leaving", exit ? lowerFirst(exit) : null);
  add("Would sign again", a.again);
  add("Got paid deals", a.deals_came_in);
  // The flags the /managers stats and the brief count, so a cited answer shows the fee it backs.
  add("Flagged", managerFlagsExcerpt(a.red_flags));
  add("Contact", managerContactExcerpt(a.contact));
  return parts.join(" · ");
}

function answerExcerpt(a: AnswerRow, isManager: boolean): string {
  // A manager answer's excerpt is the tapped fields only, never the free-text note: "" if none.
  if (isManager) return managerAnswerExcerpt(a);
  // Same email/phone strip as the board feed (boardSafeText); other text is unchanged.
  const note = boardSafeText(a.note?.trim());
  if (note) return note;
  const parts = [
    a.rate_range,
    a.days_to_pay_label ?? (a.days_to_pay != null ? `paid in ${a.days_to_pay} days` : null),
    boardSafeText(a.contact),
  ].filter((x): x is string => Boolean(x && x.trim()));
  if (a.again) parts.push(`would work again: ${a.again}`);
  return parts.join(" · ");
}

/** The target (brand or manager) of the check an answer's route belongs to. */
function answerTarget(db: Db, route: RouteRow | undefined): { name: string; isManager: boolean } | null {
  if (!route) return null;
  const row = db
    .prepare("SELECT b.name AS name, b.kind AS kind FROM checks c JOIN brands b ON b.id = c.brand_id WHERE c.id = ?")
    .get(route.check_id) as { name: string; kind: string } | undefined;
  return row ? { name: row.name, isManager: row.kind === "manager" } : null;
}

/** "Tessa Okafor" -> "Tessa"; a judge seat name like "Judge A" stays whole. */
function shortName(name: string): string {
  const n = name.trim();
  if (!n || /^judge\s+[ab]$/i.test(n)) return n || "Someone";
  return n.split(/\s+/)[0];
}

const EVIDENCE_LABEL: Record<string, (brand: string) => string> = {
  invoice: (b) => `Invoice to ${b}`,
  email: (b) => `Email thread with ${b}`,
  post: (b) => `Post for ${b}`,
  contract: (b) => `Contract with ${b}`,
};

/** Human-readable source name for chips/footnotes (CitationSource.label, <= 80 chars). */
export function citationLabel(db: Db, id: string, publicFacts: readonly PublicFact[] = []): string | null {
  const a = getAnswer(db, id);
  if (a) {
    const r = getRoute(db, a.route_id);
    return clip(`${shortName(creatorName(db, r?.insider_id))}'s answer`, 80);
  }
  const e = db.prepare("SELECT type, brand_id FROM evidence WHERE id = ? AND source = 'seed'").get(id) as Pick<EvidenceRow, "type" | "brand_id"> | undefined;
  if (e) {
    const brand = getBrand(db, e.brand_id)?.name ?? "the brand";
    return clip((EVIDENCE_LABEL[e.type] ?? ((b: string) => `Record with ${b}`))(brand), 80);
  }
  const f = publicFacts.find((p) => p.id === id);
  if (f) return clip(f.source ? `Public source: ${f.source}` : "Public source", 80);
  return null;
}

function hasAnsweredOnCheck(db: Db, checkId: string | null, creatorId: string): boolean {
  if (!checkId) return false;
  return Boolean(db.prepare("SELECT 1 FROM answers a JOIN routes r ON r.id = a.route_id WHERE r.check_id = ? AND r.insider_id = ? LIMIT 1").get(checkId, creatorId));
}

/**
 * Citation excerpt for an evidence row. Until that insider has answered on this check (same rule as
 * evidenceChip's `reveal` on that board) it is the generic redacted line ("Email thread with Lumen
 * Skincare"): no contacts, terms or amounts. After: the full detail; an invoice also shows its amount,
 * e.g. "Invoice to Lumen Skincare · $1,800 · 1 reel + 3 stories, paid net-60".
 * A contract follows the same rule (DECISIONS 2026-12-06): before that client has answered on this
 * check, and always with no check (/api/managers/find), only the signing ("Leah signed with X at
 * 6.2K followers. Terms not shown."); after, the clipped terms, the same text as its board chip.
 */
function evidenceExcerpt(db: Db, checkId: string | null, e: EvidenceRow): string {
  const brandName = getBrand(db, e.brand_id)?.name ?? "the brand";
  const answered = hasAnsweredOnCheck(db, checkId, e.creator_id);
  if (e.type === "contract") return answered ? clip(e.detail, CAP.evidenceDetail) || contractExcerpt(db, e, brandName) : contractExcerpt(db, e, brandName);
  if (!answered) return REDACTED_DETAIL[e.type](brandName);
  if (e.type !== "invoice" || e.amount_usd == null) return e.detail;
  const label = REDACTED_DETAIL.invoice(brandName);
  const amount = `$${Math.round(e.amount_usd).toLocaleString("en-US")}`;
  const rest = e.detail.startsWith(label) ? e.detail.slice(label.length).replace(/^\s*(for\s+)?/i, "") : e.detail;
  return [label, amount, rest].filter((x) => x.trim()).join(" · ");
}

/**
 * Contract citation excerpt while the terms are hidden (no answer from that client on this check,
 * or no check at all): who signed and at how many followers (managerships), not the terms, e.g. "Jules signed with Brightline Creator Management at 6.2K followers.
 * Terms not shown." Falls back to the generic "Contract with X" when no signing is recorded.
 */
export function contractExcerpt(db: Db, e: Pick<EvidenceRow, "creator_id" | "brand_id">, brandName: string): string {
  const m = db
    .prepare("SELECT followers_at_signing FROM managerships WHERE creator_id = ? AND manager_id = ? ORDER BY signed_at DESC LIMIT 1")
    .get(e.creator_id, e.brand_id) as { followers_at_signing: number | null } | undefined;
  if (!m) return REDACTED_DETAIL.contract(brandName);
  const who = shortName(creatorName(db, e.creator_id));
  const at = m.followers_at_signing != null && m.followers_at_signing > 0 ? ` at ${formatFollowers(m.followers_at_signing)} followers` : "";
  return `${who} signed with ${brandName}${at}. Terms not shown.`;
}

/** Resolve one citation id (answer, evidence, or a public fact) to a CitationSource; null if unknown. */
export function citationSource(db: Db, checkId: string | null, id: string, now: Date, publicFacts: readonly PublicFact[] = []): CitationSource | null {
  const a = getAnswer(db, id);
  if (a) {
    const r = getRoute(db, a.route_id);
    const target = answerTarget(db, r);
    // The label already names the person ("Jules's answer"); the author line gives the role, so
    // "Jules's answer from Client of Brightline Creator Management" never repeats the name.
    const isManager = target?.isManager ?? Boolean(a.commission_range);
    const role = target ? (isManager ? `Client of ${target.name}` : `Insider at ${target.name}`) : isManager ? "Client" : "Insider";
    const phrase = target ? (isManager ? `a client of ${target.name}` : `an insider at ${target.name}`) : isManager ? "a client" : "an insider";
    return {
      id,
      kind: "answer",
      label: citationLabel(db, id) ?? undefined,
      author: clip(role, 200),
      authorPhrase: clip(phrase, 200),
      excerpt: clip(answerExcerpt(a, isManager), 500),
      when: whenLabel(a.created_at, now),
    };
  }
  const e = db.prepare("SELECT * FROM evidence WHERE id = ? AND source = 'seed'").get(id) as EvidenceRow | undefined;
  if (e) {
    // A manager's record (a contract) belongs to one of its clients: "Jules Moreno (client)", so it
    // reads next to that client's answer ("Client of X"). Brand evidence keeps the plain name.
    const name = creatorName(db, e.creator_id);
    const author = getBrand(db, e.brand_id)?.kind === "manager" ? `${name} (client)` : name;
    return { id, kind: e.type, label: citationLabel(db, id) ?? undefined, author: clip(author, 200), excerpt: clip(evidenceExcerpt(db, checkId, e), 500), when: whenLabel(e.last_at, now) };
  }
  const f = publicFacts.find((p) => p.id === id);
  // The label already carries the source ("Public source: Creator managers guide (demo)"), so no
  // author: "X from X" would repeat it.
  // kindLabel: a public fact is not a paid post; the type line reads "Public source" (all checks).
  if (f) return { id, kind: "post", kindLabel: "Public source", label: citationLabel(db, id, publicFacts) ?? undefined, excerpt: clip(f.fact, 500) };
  return null;
}

export function citationSources(db: Db, checkId: string | null, ids: readonly string[], now: Date, publicFacts: readonly PublicFact[] = []): CitationSource[] {
  const out: CitationSource[] = [];
  for (const id of ids) {
    const c = citationSource(db, checkId, id, now, publicFacts);
    if (c && !out.some((x) => x.id === c.id)) out.push(c);
  }
  return out.slice(0, 8);
}

// ---------------------------------------------------------------- insider context

export function insiderContext(db: Db, brandId: string, now: Date): InsiderContext {
  const familyIds = loadTargetBrandIds(db, brandId);
  const scores = insiderScores(loadAllEvidenceInputs(db), familyIds, now);
  return { scores, normalised: normalisedScores(scores), familyIds, now };
}

/** "40 days ago" / "yesterday" / "recently" from an ISO date. */
function agoPhrase(iso: string, now: Date): string {
  const days = Math.floor(ageInDays(iso, now));
  if (!Number.isFinite(days) || days < 1) return "recently";
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/**
 * One plain sentence: why this insider (the /f page). Privacy (Block 3): type + recency only,
 * never an amount, payment terms or a contact name; the mutual sees this before the insider
 * has agreed to share anything.
 */
export function whySentence(db: Db, insiderId: string, brandId: string, now: Date = new Date()): string {
  const insider = creatorName(db, insiderId);
  const brand = getBrand(db, brandId);
  const brandName = brand?.name ?? "this brand";
  const family = new Set(getBrandFamilyIds(db, brandId));
  const best = listAllEvidence(db)
    .filter((e) => e.creator_id === insiderId && family.has(e.brand_id))
    .sort((a, b) => b.weight - a.weight || (a.last_at < b.last_at ? 1 : -1))[0];
  if (!best) return clip(`${insider} has worked with ${brandName}.`, 300);
  const via = best.brand_id === brandId ? brandName : (getBrand(db, best.brand_id)?.name ?? brandName);
  const ago = agoPhrase(best.last_at, now);
  if (best.type === "invoice") return clip(`${insider} sent ${via} an invoice ${ago}.`, 300);
  if (best.type === "email") return clip(`${insider} emailed with ${via} ${ago}.`, 300);
  if (best.type === "post") return clip(`${insider} posted for ${via} ${ago}.`, 300);
  if (best.type === "contract") return clip(`${insider} signed with ${via}.`, 300);
  return clip(`${insider} has worked with ${via}.`, 300);
}
