import type { Db } from "./connection";
import { parseDaysToPayOption, parseDealsCameIn } from "./answer-options";
import { assertMaxLength } from "./field-caps";
import { newId, newToken } from "./ids";
import type {
  AgainValue,
  AnswerRow,
  BrandRow,
  BriefItemRow,
  BriefKind,
  CheckRow,
  CheckStatus,
  CreatorRow,
  EvidenceRow,
  ManagershipRow,
  RouteRow,
  RouteStatus,
  TieRow,
} from "./types";

// Thin, parameterized query helpers. All SQL uses bound parameters only.

// ---------- creators ----------

export function getCreator(db: Db, id: string): CreatorRow | undefined {
  return db.prepare("SELECT * FROM creators WHERE id = ?").get(id) as CreatorRow | undefined;
}

export function getCreatorByToken(db: Db, token: string): CreatorRow | undefined {
  return db.prepare("SELECT * FROM creators WHERE token = ?").get(token) as CreatorRow | undefined;
}

export function listCreators(db: Db): CreatorRow[] {
  return db.prepare("SELECT * FROM creators ORDER BY id").all() as CreatorRow[];
}

export function listJudgeCreators(db: Db): CreatorRow[] {
  return db.prepare("SELECT * FROM creators WHERE is_judge = 1 ORDER BY id").all() as CreatorRow[];
}

/** Renames a creator (judge join sets the judge's display name). */
/** Throws FieldTooLongError when the name exceeds FIELD_CAPS.personName. */
export function renameCreator(db: Db, id: string, name: string): boolean {
  assertMaxLength("personName", name);
  return db.prepare("UPDATE creators SET name = ? WHERE id = ?").run(name, id).changes === 1;
}

// ---------- brands ----------

export function getBrand(db: Db, id: string): BrandRow | undefined {
  return db.prepare("SELECT * FROM brands WHERE id = ?").get(id) as BrandRow | undefined;
}

export function listBrands(db: Db): BrandRow[] {
  return db.prepare("SELECT * FROM brands ORDER BY id").all() as BrandRow[];
}

/** Case-insensitive match on exact name or domain, brands and agencies only (never a manager). */
export function findBrandByNameOrDomain(db: Db, q: string): BrandRow | undefined {
  const s = q.trim().toLowerCase();
  return db
    .prepare("SELECT * FROM brands WHERE kind <> 'manager' AND (lower(name) = ? OR lower(domain) = ?) LIMIT 1")
    .get(s, s) as BrandRow | undefined;
}

/** Case-insensitive match on a manager's exact name or domain (managers feature). */
export function findManagerByNameOrDomain(db: Db, q: string): BrandRow | undefined {
  const s = q.trim().toLowerCase();
  return db
    .prepare("SELECT * FROM brands WHERE kind = 'manager' AND (lower(name) = ? OR lower(domain) = ?) LIMIT 1")
    .get(s, s) as BrandRow | undefined;
}

/** Every manager (brands.kind = 'manager'), by id. */
export function listManagers(db: Db): BrandRow[] {
  return db.prepare("SELECT * FROM brands WHERE kind = 'manager' ORDER BY id").all() as BrandRow[];
}

// ---------- managerships (managers feature) ----------

export function listManagerships(db: Db): ManagershipRow[] {
  return db.prepare("SELECT * FROM managerships ORDER BY id").all() as ManagershipRow[];
}

export function listManagershipsForManager(db: Db, managerId: string): ManagershipRow[] {
  return db.prepare("SELECT * FROM managerships WHERE manager_id = ? ORDER BY id").all(managerId) as ManagershipRow[];
}

export function listManagershipsForCreator(db: Db, creatorId: string): ManagershipRow[] {
  return db.prepare("SELECT * FROM managerships WHERE creator_id = ? ORDER BY id").all(creatorId) as ManagershipRow[];
}

/** An answer about a manager, with who gave it (the route's insider) and which manager (the check's target). */
export type ManagerClientAnswerRow = AnswerRow & { creator_id: string; manager_id: string };

/** Every answer given on a route of a check whose target is a manager (brands.kind = 'manager'), by answer id. */
export function listManagerClientAnswers(db: Db): ManagerClientAnswerRow[] {
  return db
    .prepare(
      `SELECT a.*, r.insider_id AS creator_id, c.brand_id AS manager_id
       FROM answers a
       JOIN routes r ON r.id = a.route_id
       JOIN checks c ON c.id = r.check_id
       JOIN brands b ON b.id = c.brand_id
       WHERE b.kind = 'manager'
       ORDER BY a.id`,
    )
    .all() as ManagerClientAnswerRow[];
}

/** Contract evidence ids for one creator and one manager (the signed agreement), by id. */
export function listContractEvidenceIds(db: Db, creatorId: string, managerId: string): string[] {
  return (
    db
      .prepare("SELECT id FROM evidence WHERE creator_id = ? AND brand_id = ? AND type = 'contract' ORDER BY id")
      .all(creatorId, managerId) as { id: string }[]
  ).map((r) => r.id);
}

/**
 * Every brand ID that counts as "the target" for a brand: the brand itself, its parent
 * (if it is an agency), and every agency whose parent is the brand. Lumen -> [Lumen, Glow].
 */
export function getBrandFamilyIds(db: Db, brandId: string): string[] {
  const brand = getBrand(db, brandId);
  if (!brand) return [];
  const rootId = brand.kind === "agency" && brand.parent_brand_id ? brand.parent_brand_id : brand.id;
  const rows = db
    .prepare("SELECT id FROM brands WHERE id = ? OR parent_brand_id = ? ORDER BY id")
    .all(rootId, rootId) as { id: string }[];
  return rows.map((r) => r.id);
}

// ---------- evidence & ties ----------

export function listEvidenceForBrands(db: Db, brandIds: readonly string[]): EvidenceRow[] {
  if (brandIds.length === 0) return [];
  const ph = brandIds.map(() => "?").join(",");
  return db
    .prepare(`SELECT * FROM evidence WHERE brand_id IN (${ph}) AND source = 'seed' ORDER BY id`)
    .all(...brandIds) as EvidenceRow[];
}

/** Every evidence row that feeds scoring, the board and the brief (seeded rows only, never a Google import). */
export function listAllEvidence(db: Db): EvidenceRow[] {
  return db.prepare("SELECT * FROM evidence WHERE source = 'seed' ORDER BY id").all() as EvidenceRow[];
}

export function listTies(db: Db): TieRow[] {
  return db.prepare("SELECT * FROM ties ORDER BY id").all() as TieRow[];
}

// ---------- checks ----------

export interface NewCheck {
  requesterId: string;
  brandId: string;
  goal: string;
  offerText?: string | null;
  createdAt?: string;
  id?: string;
}

/** Throws FieldTooLongError when goal or offerText exceed their caps. */
export function insertCheck(db: Db, c: NewCheck): CheckRow {
  assertMaxLength("goal", c.goal);
  assertMaxLength("offerText", c.offerText);
  const row: CheckRow = {
    id: c.id ?? newId("chk"),
    requester_id: c.requesterId,
    brand_id: c.brandId,
    goal: c.goal,
    offer_text: c.offerText ?? null,
    status: "running",
    created_at: c.createdAt ?? new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO checks (id, requester_id, brand_id, goal, offer_text, status, created_at)
     VALUES (@id, @requester_id, @brand_id, @goal, @offer_text, @status, @created_at)`,
  ).run(row);
  return row;
}

export function getCheck(db: Db, id: string): CheckRow | undefined {
  return db.prepare("SELECT * FROM checks WHERE id = ?").get(id) as CheckRow | undefined;
}

export function setCheckStatus(db: Db, id: string, status: CheckStatus): boolean {
  return db.prepare("UPDATE checks SET status = ? WHERE id = ?").run(status, id).changes === 1;
}

// ---------- routes ----------

export interface NewRoute {
  checkId: string;
  insiderId: string;
  path: readonly string[];
  score: number;
  deadlineAt?: string | null;
  status?: RouteStatus;
  id?: string;
}

export function insertRoute(db: Db, r: NewRoute): RouteRow {
  const row: RouteRow = {
    id: r.id ?? newId("rt"),
    check_id: r.checkId,
    insider_id: r.insiderId,
    path_json: JSON.stringify(r.path),
    score: r.score,
    status: r.status ?? "pending",
    token_mutual: newToken(),
    token_insider: newToken(),
    deadline_at: r.deadlineAt ?? null,
  };
  db.prepare(
    `INSERT INTO routes (id, check_id, insider_id, path_json, score, status, token_mutual, token_insider, deadline_at)
     VALUES (@id, @check_id, @insider_id, @path_json, @score, @status, @token_mutual, @token_insider, @deadline_at)`,
  ).run(row);
  return row;
}

export function getRoute(db: Db, id: string): RouteRow | undefined {
  return db.prepare("SELECT * FROM routes WHERE id = ?").get(id) as RouteRow | undefined;
}

export function getRouteByMutualToken(db: Db, token: string): RouteRow | undefined {
  return db.prepare("SELECT * FROM routes WHERE token_mutual = ?").get(token) as RouteRow | undefined;
}

export function getRouteByInsiderToken(db: Db, token: string): RouteRow | undefined {
  return db.prepare("SELECT * FROM routes WHERE token_insider = ?").get(token) as RouteRow | undefined;
}

export function listRoutesForCheck(db: Db, checkId: string): RouteRow[] {
  return db
    .prepare("SELECT * FROM routes WHERE check_id = ? ORDER BY score DESC, id")
    .all(checkId) as RouteRow[];
}

/** Routes whose deadline has passed and that are still waiting (pending/forwarded). */
export function listDueRoutes(db: Db, nowIso: string): RouteRow[] {
  return db
    .prepare(
      `SELECT * FROM routes
       WHERE status IN ('pending','forwarded') AND deadline_at IS NOT NULL AND deadline_at <= ?
       ORDER BY deadline_at, id`,
    )
    .all(nowIso) as RouteRow[];
}

/**
 * Stalled routes still waiting for their reroute (DEMO_REROUTE_GAP_MS): status stalled, in a
 * running check, whose route.stalled event is at or before `stalledBeforeIso`. A stalled
 * route with no candidate left stays stalled, so callers must tolerate repeats.
 */
export function listStalledRoutesAwaitingReroute(db: Db, stalledBeforeIso: string): RouteRow[] {
  return db
    .prepare(
      `SELECT r.* FROM routes r JOIN checks c ON c.id = r.check_id
       WHERE r.status = 'stalled' AND c.status = 'running'
         AND EXISTS (SELECT 1 FROM events e
                     WHERE e.check_id = r.check_id AND e.type = 'route.stalled'
                       AND json_extract(e.payload_json, '$.routeId') = r.id AND e.ts <= ?)
         AND NOT EXISTS (SELECT 1 FROM app_state s WHERE s.key = ? || r.id)
       ORDER BY r.id`,
    )
    .all(stalledBeforeIso, NO_REROUTE_PREFIX) as RouteRow[];
}

const NO_REROUTE_PREFIX = "no_reroute_candidate:";

/**
 * Remember that a stalled route has no candidate left, so the scheduler stops re-ranking it
 * every tick (merge-review note 3). In app_state, so it is restart-safe; reset clears it.
 */
export function markNoRerouteCandidate(db: Db, routeId: string, atIso: string): void {
  setAppState(db, NO_REROUTE_PREFIX + routeId, atIso);
}

export function hasNoRerouteCandidate(db: Db, routeId: string): boolean {
  return getAppState(db, NO_REROUTE_PREFIX + routeId) !== undefined;
}

/**
 * Compare-and-set status update. Returns false if the route was not in one of `from`,
 * which lets callers reject double answers / racing transitions.
 */
export function updateRouteStatus(
  db: Db,
  id: string,
  to: RouteStatus,
  from: readonly RouteStatus[],
  deadlineAt?: string | null,
): boolean {
  const ph = from.map(() => "?").join(",");
  const setDeadline = deadlineAt === undefined ? "" : ", deadline_at = ?";
  const params: (string | null)[] = [to];
  if (deadlineAt !== undefined) params.push(deadlineAt);
  params.push(id, ...from);
  return (
    db
      .prepare(`UPDATE routes SET status = ?${setDeadline} WHERE id = ? AND status IN (${ph})`)
      .run(...params).changes === 1
  );
}

// ---------- answers ----------

export interface NewAnswer {
  routeId: string;
  rateRange?: string | null;
  /** Exact day count. When omitted, derived from daysToPayLabel via parseDaysToPayOption. */
  daysToPay?: number | null;
  /** One-tap label, stored verbatim (e.g. "46-75 days (net-60)"). */
  daysToPayLabel?: string | null;
  contact?: string | null;
  /** Optional since migration 5. */
  again?: AgainValue | null;
  redFlags?: string | null;
  note?: string | null;
  createdAt?: string;
  id?: string;
  /** Manager answers (migration 7): tapped labels, verbatim. */
  commissionRange?: string | null;
  contractLength?: string | null;
  exitTerms?: string | null;
  /** Tapped label; stored as yes|no|unsure via parseDealsCameIn. */
  dealsCameIn?: string | null;
}

/**
 * Throws (UNIQUE constraint) if the route already has an answer, and FieldTooLongError
 * (before touching the DB) if any free-text field exceeds its FIELD_CAPS entry.
 */
export function insertAnswer(db: Db, a: NewAnswer): AnswerRow {
  assertMaxLength("rateRange", a.rateRange);
  assertMaxLength("daysToPayLabel", a.daysToPayLabel);
  assertMaxLength("contact", a.contact);
  assertMaxLength("redFlags", a.redFlags);
  assertMaxLength("note", a.note);
  assertMaxLength("commissionRange", a.commissionRange);
  assertMaxLength("contractLength", a.contractLength);
  assertMaxLength("exitTerms", a.exitTerms);
  assertMaxLength("dealsCameIn", a.dealsCameIn);
  const row: AnswerRow = {
    id: a.id ?? newId("ans"),
    route_id: a.routeId,
    rate_range: a.rateRange ?? null,
    days_to_pay: a.daysToPay ?? parseDaysToPayOption(a.daysToPayLabel),
    contact: a.contact ?? null,
    again: a.again ?? null,
    red_flags: a.redFlags ?? null,
    note: a.note ?? null,
    created_at: a.createdAt ?? new Date().toISOString(),
    days_to_pay_label: a.daysToPayLabel?.trim() || null,
    commission_range: a.commissionRange?.trim() || null,
    contract_length: a.contractLength?.trim() || null,
    exit_terms: a.exitTerms?.trim() || null,
    deals_came_in: parseDealsCameIn(a.dealsCameIn),
  };
  db.prepare(
    `INSERT INTO answers (id, route_id, rate_range, days_to_pay, contact, again, red_flags, note, created_at, days_to_pay_label,
                          commission_range, contract_length, exit_terms, deals_came_in)
     VALUES (@id, @route_id, @rate_range, @days_to_pay, @contact, @again, @red_flags, @note, @created_at, @days_to_pay_label,
             @commission_range, @contract_length, @exit_terms, @deals_came_in)`,
  ).run(row);
  return row;
}

export function getAnswerForRoute(db: Db, routeId: string): AnswerRow | undefined {
  return db.prepare("SELECT * FROM answers WHERE route_id = ?").get(routeId) as AnswerRow | undefined;
}

export function listAnswersForCheck(db: Db, checkId: string): AnswerRow[] {
  return db
    .prepare(
      `SELECT a.* FROM answers a JOIN routes r ON r.id = a.route_id
       WHERE r.check_id = ? ORDER BY a.created_at, a.id`,
    )
    .all(checkId) as AnswerRow[];
}

export interface AnswerWithInsider extends AnswerRow {
  insider_id: string;
  check_id: string;
}

/**
 * Every answer from any check whose target is in `brandIds` (includes the seeded
 * background answers). Synthesis uses these alongside the current check's answers.
 */
export function listAnswersForBrands(db: Db, brandIds: readonly string[]): AnswerWithInsider[] {
  if (brandIds.length === 0) return [];
  const ph = brandIds.map(() => "?").join(",");
  return db
    .prepare(
      `SELECT a.*, r.insider_id, r.check_id FROM answers a
       JOIN routes r ON r.id = a.route_id
       JOIN checks c ON c.id = r.check_id
       WHERE c.brand_id IN (${ph}) ORDER BY a.created_at, a.id`,
    )
    .all(...brandIds) as AnswerWithInsider[];
}

// ---------- brief items ----------

export interface NewBriefItem {
  checkId: string;
  kind: BriefKind;
  text: string;
  citations: readonly string[];
  id?: string;
}

/** Thrown when a brief item would be stored without valid citations (F9). */
export class UngroundedBriefItemError extends Error {
  readonly code = "ungrounded_brief_item" as const;
  readonly reason: "no_citations" | "unknown_citation";
  readonly unknownIds: string[];
  constructor(reason: "no_citations" | "unknown_citation", unknownIds: string[] = []) {
    super(
      reason === "no_citations"
        ? "brief item has no citations"
        : `brief item cites unknown id(s): ${unknownIds.slice(0, 5).join(", ")}`,
    );
    this.name = "UngroundedBriefItemError";
    this.reason = reason;
    this.unknownIds = unknownIds;
  }
}

/**
 * Low-level insert, grounded by construction: throws UngroundedBriefItemError when
 * `citations` is empty or cites an id outside `citable` (default listCitableIdsForCheck).
 * Prefer insertGroundedBriefItems (src/lib/db/brief-items.ts), which drops instead of throwing.
 */
export function insertBriefItem(db: Db, b: NewBriefItem, citable?: ReadonlySet<string>): BriefItemRow {
  const citations: unknown = b.citations;
  if (!Array.isArray(citations) || citations.length === 0) throw new UngroundedBriefItemError("no_citations");
  const valid = citable ?? listCitableIdsForCheck(db, b.checkId);
  const unknownIds = citations.map(String).filter((c) => !valid.has(c));
  if (unknownIds.length > 0) throw new UngroundedBriefItemError("unknown_citation", unknownIds);
  const row: BriefItemRow = {
    id: b.id ?? newId("bi"),
    check_id: b.checkId,
    kind: b.kind,
    text: b.text,
    citations_json: JSON.stringify(citations.map(String)),
  };
  db.prepare(
    `INSERT INTO brief_items (id, check_id, kind, text, citations_json)
     VALUES (@id, @check_id, @kind, @text, @citations_json)`,
  ).run(row);
  return row;
}

export function listBriefItems(db: Db, checkId: string): BriefItemRow[] {
  return db
    .prepare("SELECT * FROM brief_items WHERE check_id = ? ORDER BY rowid")
    .all(checkId) as BriefItemRow[];
}

export function getAnswer(db: Db, id: string): AnswerRow | undefined {
  return db.prepare("SELECT * FROM answers WHERE id = ?").get(id) as AnswerRow | undefined;
}

/**
 * IDs a brief citation for this check may legally reference (grounding check input, F9):
 * answers on this check's routes, prior answers about the brand family (listAnswersForBrands,
 * which includes the seeded background answers), and evidence for the brand family.
 * Exactly the ids buildSynthesisInput passes to synthesizeBrief. Empty set for an unknown check.
 */
export function listCitableIdsForCheck(db: Db, checkId: string): Set<string> {
  const check = getCheck(db, checkId);
  if (!check) return new Set();
  const family = getBrandFamilyIds(db, check.brand_id);
  const ids = new Set<string>();
  for (const a of listAnswersForCheck(db, checkId)) ids.add(a.id);
  for (const a of listAnswersForBrands(db, family)) ids.add(a.id);
  for (const e of listEvidenceForBrands(db, family)) ids.add(e.id);
  return ids;
}

// ---------- API helpers (Block 2) ----------

/** Store a judge's join token (creator tokens are generated by newToken() in the join service). */
export function setCreatorToken(db: Db, id: string, token: string): boolean {
  return db.prepare("UPDATE creators SET token = ? WHERE id = ?").run(token, id).changes === 1;
}

/** Latest pasted offer (F12). Throws FieldTooLongError over the cap. */
export function setCheckOfferText(db: Db, id: string, offerText: string): boolean {
  assertMaxLength("offerText", offerText);
  return db.prepare("UPDATE checks SET offer_text = ? WHERE id = ?").run(offerText, id).changes === 1;
}

export function listChecksByStatus(db: Db, status: CheckStatus): CheckRow[] {
  return db.prepare("SELECT * FROM checks WHERE status = ? ORDER BY created_at, id").all(status) as CheckRow[];
}

/** Remove a check's brief rows before a rebuild (admin retry after a failed brief). */
export function deleteBriefItemsForCheck(db: Db, checkId: string): number {
  return db.prepare("DELETE FROM brief_items WHERE check_id = ?").run(checkId).changes;
}

/** Ids of a check's stored events of one type, oldest first, with parsed payloads. */
export function listEventRowsOfType(db: Db, checkId: string, type: string): { id: number; ts: string; payload: unknown }[] {
  const rows = db
    .prepare("SELECT id, ts, payload_json FROM events WHERE check_id = ? AND type = ? ORDER BY id")
    .all(checkId, type) as { id: number; ts: string; payload_json: string }[];
  return rows.map((r) => ({ id: r.id, ts: r.ts, payload: JSON.parse(r.payload_json) as unknown }));
}

// ---------- app_state (migration 4) ----------

export function getAppState(db: Db, key: string): string | undefined {
  return (db.prepare("SELECT value FROM app_state WHERE key = ?").get(key) as { value: string } | undefined)?.value;
}

export function setAppState(db: Db, key: string, value: string): void {
  db.prepare("INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

const ACTIVE_CHECK_KEY = "active_check_id";

/** The check judges' phones follow: the newest one created through POST /api/checks. */
export function getActiveCheckId(db: Db): string | null {
  const id = getAppState(db, ACTIVE_CHECK_KEY);
  return id && getCheck(db, id) ? id : null;
}

export function setActiveCheckId(db: Db, checkId: string): void {
  setAppState(db, ACTIVE_CHECK_KEY, checkId);
}

/** This judge's route in one check, in the given role (mutual = path[1], insider = insider_id). */
export function getRouteForRoleInCheck(db: Db, checkId: string, creatorId: string, role: "mutual" | "insider"): RouteRow | undefined {
  const where =
    role === "mutual"
      ? "json_array_length(path_json) >= 3 AND json_extract(path_json, '$[1]') = ?"
      : "insider_id = ?";
  return db
    .prepare(`SELECT * FROM routes WHERE check_id = ? AND ${where} ORDER BY rowid DESC LIMIT 1`)
    .get(checkId, creatorId) as RouteRow | undefined;
}
