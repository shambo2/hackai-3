/**
 * API + live-event contract between the server (src/app/api/**) and the pages.
 * Single source of truth: route handlers, event senders, the SSE route and the board
 * reducer all import their request/response/payload types from here.
 *
 * CLIENT-SAFE: zod and types only. Allowed imports: zod, ./enums, @/lib/llm/schemas,
 * @/lib/db/field-caps, @/lib/db/types, @/lib/events/types (all import-free or zod-only).
 * Never import @/lib/db (index), queries, connection or anything guarded by
 * `server-only` here. contracts.test.ts enforces this.
 *
 * Conventions
 * - All bodies are JSON. Timestamps are ISO-8601 strings. IDs are opaque strings.
 * - Every non-2xx response is ApiError: `{ error: { code, message, field? } }`.
 * - Route tokens and judge creator tokens appear ONLY in URLs (/f/[token], /a/[token],
 *   /api/f|a/[token], /api/routes/[token]/..., /api/join/[token]) and in JoinResponse /
 *   JoinStatusResponse. Never in snapshots, events or any other body.
 * - "[token]" in /api/f, /api/a and /api/routes/[token]/... accepts a route token OR a
 *   judge's creator token from POST /api/join. A creator token resolves server-side to that
 *   judge's newest route in the matching role (slot A = mutual, slot B = insider). While no
 *   check has reached them yet, the GET returns `{ state: "waiting" }`.
 *
 * Admin routes (/api/admin/*) require the header `x-admin-secret: <ADMIN_SECRET env>`
 * (ADMIN_SECRET_HEADER), checked in constant time; deliberately not in any body schema.
 * Missing or wrong secret -> 401 `unauthorized`.
 *
 * Presenter session: POST /api/admin/session (header above) sets an httpOnly, SameSite=Strict
 * signed cookie (PRESENTER_COOKIE, ~12 h). POST /api/checks and POST /api/checks/[id]/offer
 * need that cookie OR the admin header (401 `unauthorized` otherwise). Judges' phones follow
 * the ACTIVE check: the newest check created through POST /api/checks.
 * POST /api/join: first claim wins; a taken slot -> 409 `conflict` (no token) unless the caller
 * is the presenter/admin. Judges keep their own /f|/a url (store it client-side).
 *
 * Request bodies: JSON only (`content-type: application/json`, else 415 unless the body is
 * empty), max MAX_BODY_BYTES (else 413). Limits: 429 `rate_limited` (offer checks per check,
 * checks per server process); SSE connection cap -> 503 `unavailable`.
 *
 * Live updates: GET /api/checks/[id]/stream is Server-Sent Events.
 * - Each message: `id: <event.id>` + `data: <JSON BoardEvent>`; no `event:` field, so a
 *   plain `EventSource.onmessage` receives everything. Parse with parseBoardEvent.
 * - Heartbeat: a comment line `: ping` every SSE_HEARTBEAT_MS.
 * - Reconnect: the browser sends `Last-Event-ID`; the server replays rows with a larger id.
 *   `?after=<id>` does the same for a fresh EventSource (use snapshot.lastEventId).
 * - Fold events with applyEvent (./board-reducer). It ignores ids <= snapshot.lastEventId,
 *   so overlap after a reconnect is harmless. The server builds GET /api/checks/[id] by
 *   folding the check's stored events with the same reducer, so both always agree.
 */
import { z } from "zod";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { BRAND_KINDS, CHECK_STATUSES, NICHES } from "@/lib/db/types";
import { EVENT_TYPES, type EventType } from "@/lib/events/types";
import { IntroSchema, QuestionSchema, ReferralIntroSchema, type QuestionField } from "@/lib/llm/schemas";
import {
  ANSWER_AGAIN_VALUES,
  BRIEF_ITEM_KINDS,
  CHECK_TARGET_KINDS,
  CLAIM_STATUSES,
  DEALS_CAME_IN_VALUES,
  EVIDENCE_TYPES,
  ROUTE_STATUSES,
  TIE_TYPES,
} from "./enums";

export { EVENT_TYPES, type EventType };
/** The shared domain enums (RouteStatus, AnswerAgain, BriefItemKind, ...); single source ./enums. */
export * from "./enums";

// ================================================================ constants

export const ADMIN_SECRET_HEADER = "x-admin-secret";
/** httpOnly presenter-session cookie set by POST /api/admin/session. */
export const PRESENTER_COOKIE = "presenter_session";
/** Max request body size in bytes. */
export const MAX_BODY_BYTES = 64 * 1024;
/** Offer checks allowed per check (defence in depth; 429 above). */
export const OFFER_CHECKS_PER_CHECK = 3;
/** Checks a single server process will create (defence in depth; 429 above). */
export const MAX_CHECKS_PER_PROCESS = 200;
/** Open SSE connections: total and per check (503 above). */
export const SSE_MAX_CONNECTIONS = 100;
export const SSE_MAX_PER_CHECK = 30;
export const SSE_HEARTBEAT_MS = 15_000;
/** How often the /join waiting room and waiting /f, /a pages poll. */
export const WAITING_POLL_MS = 2_000;
/** Judge display names at /join (QA carry-over: long names break the intro fixture). */
export const JOIN_NAME_MAX = 40;
/** Admin replay speed factor bounds (2 = twice as fast). */
export const REPLAY_SPEED_MIN = 0.25;
export const REPLAY_SPEED_MAX = 20;
/** POST /api/connect/csv body cap (this route only; every other route keeps MAX_BODY_BYTES). */
export const CONNECT_CSV_MAX_BYTES = 1024 * 1024;
/** Max characters of csvText (leaves room for JSON escaping inside CONNECT_CSV_MAX_BYTES). */
export const CONNECT_CSV_MAX_CHARS = 900_000;
/** Data rows read from one upload; the rest is ignored (`truncated: true`). */
export const CONNECT_CSV_MAX_ROWS = 5000;
/** Fewer shared buyers than this creates no tie (noise). */
export const SHARED_BUYERS_MIN = 3;
/**
 * A buyer list with fewer distinct emails than this gets counts only: no match, no tie
 * (security MEDIUM: a tiny upload would show who bought from whom).
 */
export const MIN_LIST_FOR_MATCHES = 20;

// ================================================================ demo timing spec (F7)

/**
 * Demo timing. All timers count from the check's created_at (t0), live in the DB (restart
 * safe) and are run by the single server scheduler tick. Each is set by its env variable
 * (milliseconds; 0 disables the automatic timer) and each can be fired by hand from /admin.
 *
 * Planned demo clock: the check is created at ~0:50, so t0 + 100 s lands at ~2:30.
 *
 * Route deadlines (set by createCheckWithRoutes, src/lib/server/checks.ts):
 * - Judge routes (insider or any hop is a judge): deadline_at = null unless
 *   JUDGE_ROUTE_TIMEOUT_MS > 0; then t0 + it, reset to forwardedAt + it on forward.
 *   A judge can never be rerouted away before they tap.
 * - The STALL TARGET: the best-ranked route with no judge on it whose insider is not the
 *   late-answer insider (seed: Noor via Maya). deadline_at = t0 + DEMO_STALL_AFTER_MS. When it
 *   passes, the scheduler applies graph `transition(timeout)`, emits route.stalled, then
 *   `nextRoute(queue, used, activeFirstHops)` (seed: Dev via Owen; Mira is skipped because
 *   Judge A is already an active first hop) and emits route.rerouted.
 * - Every other route, including reroute replacements: deadline_at = null. Exactly one
 *   route stalls per demo run. `again: "unsure"` still stalls a route (state machine).
 *
 * Late answer ("agency paid 97 days late"): at t0 + DEMO_LATE_ANSWER_AFTER_MS, the route to
 * the late-answer insider (seed: Tessa, SEED_IDS.insiderLate) goes answered via
 * `transition(answer "no")` and the server emits a normal route.answered whose answer is the
 * seeded background row (id ans_seed_late, live false, routeId = Tessa's route). No new
 * answers row is written, so synthesis inputs and warmed LLM cache keys are unchanged.
 *
 * Brief: builds automatically DEMO_BRIEF_SETTLE_MS after BOTH (a) Judge B's route is closed
 * (answered, or stalled by "unsure") and (b) the late answer is in. Sequence:
 * check.status(writing_brief) -> brief.item x n -> intro.drafted (the route through Judge A)
 * -> brief.ready -> check.status(done). /admin "Build brief now" skips the wait.
 *
 * No change to src/lib/graph/reroute.ts is needed: a null deadline never times out
 * (msUntilDeadline = +Infinity) and the forward reset is a caller-side deadline write.
 */
export const DEMO_TIMING = {
  stallAfter: { env: "DEMO_STALL_AFTER_MS", defaultMs: 100_000 },
  lateAnswerAfter: { env: "DEMO_LATE_ANSWER_AFTER_MS", defaultMs: 110_000 },
  briefSettle: { env: "DEMO_BRIEF_SETTLE_MS", defaultMs: 4_000 },
  /** 0 = judge routes have no deadline. */
  judgeRouteTimeout: { env: "JUDGE_ROUTE_TIMEOUT_MS", defaultMs: 0 },
  /** Scheduler tick. */
  schedulerTick: { env: "SCHEDULER_TICK_MS", defaultMs: 1_000 },
  /**
   * Gap between route.stalled and route.rerouted, so the board shows "Stalled" first.
   * 0 = reroute in the same tick. Restart-safe: the scheduler reroutes any stalled route
   * whose route.stalled event is at least this old.
   */
  rerouteGap: { env: "DEMO_REROUTE_GAP_MS", defaultMs: 2_500 },
} as const;

/** The hand-fireable demo timers, as shown on /admin. */
export const DEMO_TIMERS = ["stall", "late_answer", "judge_b_answer", "brief"] as const;
export const DemoTimerSchema = z.enum(DEMO_TIMERS);
export type DemoTimer = z.infer<typeof DemoTimerSchema>;

// ================================================================ paths

/** Relative URLs, so pages and the server agree on paths. */
export const API_PATHS = {
  checks: "/api/checks",
  check: (id: string) => `/api/checks/${encodeURIComponent(id)}`,
  checkStream: (id: string, after?: number) =>
    `/api/checks/${encodeURIComponent(id)}/stream${after ? `?after=${after}` : ""}`,
  checkOffer: (id: string) => `/api/checks/${encodeURIComponent(id)}/offer`,
  brief: (id: string) => `/api/brief/${encodeURIComponent(id)}`,
  mutualPage: (token: string) => `/api/f/${encodeURIComponent(token)}`,
  insiderPage: (token: string) => `/api/a/${encodeURIComponent(token)}`,
  forward: (token: string) => `/api/routes/${encodeURIComponent(token)}/forward`,
  answer: (token: string) => `/api/routes/${encodeURIComponent(token)}/answer`,
  join: "/api/join",
  joinStatus: (token: string) => `/api/join/${encodeURIComponent(token)}`,
  adminState: "/api/admin/state",
  adminSession: "/api/admin/session",
  adminReset: "/api/admin/reset",
  adminReplay: "/api/admin/replay",
  adminGoldenSave: "/api/admin/golden/save",
  adminTriggerAnswer: "/api/admin/trigger-answer",
  adminStall: "/api/admin/stall",
  adminBuildBrief: "/api/admin/build-brief",
  adminDemoMode: "/api/admin/demo-mode",
  connectCsv: "/api/connect/csv",
  connectSample: "/api/connect/sample",
  connectActive: "/api/connect/active",
  /** F13 Gmail metadata: status (GET), OAuth start and callback (browser navigations, not fetch). */
  connectGmail: "/api/connect/gmail",
  connectGmailStart: "/api/connect/gmail/start",
  connectGmailCallback: "/api/connect/gmail/callback",
  findManagers: (creatorId?: string) =>
    `/api/managers/find${creatorId ? `?creatorId=${encodeURIComponent(creatorId)}` : ""}`,
} as const;

// ================================================================ errors

export const API_ERROR_CODES = [
  "invalid_input",
  "field_too_long",
  "not_found",
  "conflict",
  "unauthorized",
  "payload_too_large",
  "unsupported_media_type",
  "rate_limited",
  "llm_unavailable",
  "unavailable",
  "internal",
] as const;
export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

/** HTTP status for each error code. */
export const API_ERROR_STATUS: Record<ApiErrorCode, number> = {
  invalid_input: 400,
  field_too_long: 400,
  not_found: 404,
  conflict: 409,
  unauthorized: 401,
  payload_too_large: 413,
  unsupported_media_type: 415,
  rate_limited: 429,
  llm_unavailable: 503,
  unavailable: 503,
  internal: 500,
};

export const ApiErrorSchema = z.object({
  error: z.object({
    code: ApiErrorCodeSchema,
    /** Plain words, safe to show on screen. Never contains secrets or tokens. */
    message: z.string(),
    /** Dotted path of the offending input field (invalid_input / field_too_long). */
    field: z.string().optional(),
  }),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export function apiError(code: ApiErrorCode, message: string, field?: string): ApiError {
  return { error: field ? { code, message, field } : { code, message } };
}

/** Map a failed safeParse to the shared error: a too-long string -> field_too_long, else invalid_input. */
export function apiErrorFromZod(err: z.ZodError): ApiError {
  const issue = err.issues[0];
  const field = issue && issue.path.length ? issue.path.map(String).join(".") : undefined;
  if (issue && issue.code === "too_big" && issue.origin === "string") {
    return apiError("field_too_long", `${field ?? "A field"} is too long (max ${String(issue.maximum)} characters).`, field);
  }
  return apiError("invalid_input", issue ? `${field ? `${field}: ` : ""}${issue.message}` : "Invalid input.", field);
}

// ================================================================ shared enums + atoms

export const RouteStatusSchema = z.enum(ROUTE_STATUSES);
export const AnswerAgainSchema = z.enum(ANSWER_AGAIN_VALUES);
export const BriefItemKindSchema = z.enum(BRIEF_ITEM_KINDS);
export const EvidenceTypeSchema = z.enum(EVIDENCE_TYPES);
export const TieTypeSchema = z.enum(TIE_TYPES);
export const ClaimStatusSchema = z.enum(CLAIM_STATUSES);
export const CheckStatusSchema = z.enum(CHECK_STATUSES);
export type CheckStatus = z.infer<typeof CheckStatusSchema>;
export const NicheSchema = z.enum(NICHES);
export type Niche = z.infer<typeof NicheSchema>;
export const BrandKindSchema = z.enum(BRAND_KINDS);
export type BrandKind = z.infer<typeof BrandKindSchema>;

/** Where the check is, in plain words for the board header (one obvious state at a time). */
export const CHECK_STAGES = ["finding_insiders", "waiting_for_answers", "writing_brief", "done", "failed"] as const;
export const CheckStageSchema = z.enum(CHECK_STAGES);
export type CheckStage = z.infer<typeof CheckStageSchema>;

export const StallReasonSchema = z.enum(["timeout", "unsure"]);
export type StallReason = z.infer<typeof StallReasonSchema>;

const Id = z.string().min(1).max(80);
const IsoTime = z.string().min(1).max(40);
const Name = z.string().min(1).max(FIELD_CAPS.personName);
const BrandName = z.string().min(1).max(FIELD_CAPS.brandName);
const Score01 = z.number().min(0).max(1);
const Token = z.string().regex(/^[A-Za-z0-9_-]{22,64}$/);

// ================================================================ board snapshot pieces

export const CheckInfoSchema = z.object({
  id: Id,
  status: CheckStatusSchema,
  stage: CheckStageSchema,
  goal: z.string().max(FIELD_CAPS.goal),
  /** Latest pasted offer (F12), null until one is pasted. */
  offerText: z.string().max(FIELD_CAPS.offerText).nullable(),
  createdAt: IsoTime,
  requester: z.object({ id: Id, name: Name }),
});
export type CheckInfo = z.infer<typeof CheckInfoSchema>;

/** The brand or agency being checked, plus its family (agency <-> client brand). */
export const TargetBrandSchema = z.object({
  id: Id,
  name: BrandName,
  domain: z.string().max(200).nullable(),
  kind: BrandKindSchema,
  related: z.array(z.object({ id: Id, name: BrandName, kind: BrandKindSchema })).max(10),
});
export type TargetBrand = z.infer<typeof TargetBrandSchema>;

/**
 * Map node, drawn by the board's SVG route map (`id` is the node key).
 * kind "you" = the requester, "creator" = everyone else in the network, "brand" = the
 * target brand/agency nodes (insiders link to them with kind "evidence" links).
 */
export const GraphNodeSchema = z.object({
  id: Id,
  name: BrandName,
  kind: z.enum(["you", "creator", "brand"]),
  niche: NicheSchema.nullable(),
  followers: z.number().int().nonnegative().nullable(),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

/**
 * Map link (undirected). `source`/`target` are node ids; the SVG route map draws only the links on a route.
 * kind "tie": a ties row (id = tie id, tieType set). kind "evidence": insider -> brand
 * (id = `evl:<creatorId>:<brandId>`, tieType null, weight = that insider's evidence score).
 */
export const GraphLinkSchema = z.object({
  id: Id.max(200),
  source: Id,
  target: Id,
  kind: z.enum(["tie", "evidence"]),
  tieType: TieTypeSchema.nullable(),
  weight: Score01,
});
export type GraphLink = z.infer<typeof GraphLinkSchema>;

/** Ids lit up on the map: the union of the paths of routes that are pending, forwarded or answered. */
export const GraphHighlightSchema = z.object({
  nodeIds: z.array(Id),
  linkIds: z.array(Id.max(200)),
});
export type GraphHighlight = z.infer<typeof GraphHighlightSchema>;

export const GraphSchema = z.object({
  nodes: z.array(GraphNodeSchema).max(500),
  links: z.array(GraphLinkSchema).max(2000),
});
export type Graph = z.infer<typeof GraphSchema>;

export const BoardGraphSchema = GraphSchema.extend({ highlight: GraphHighlightSchema });
export type BoardGraph = z.infer<typeof BoardGraphSchema>;

/**
 * One evidence chip (EvidenceChip props: type, score, detail, evidenceId = id; ageDays from lastAt).
 *
 * Privacy: until THIS insider's answer arrives, `redacted` is true and the chip carries only
 * the type, brand and recency: `detail` is a generic line ("Invoice to Lumen Skincare"),
 * `amountUsd` and `daysToPay` are null. Render it as "invoice · 40 days ago". When their
 * answer arrives the server re-emits insider.found with redacted false and the full detail
 * (upsert by id). Amounts also appear in the brief where a line cites the record.
 */
export const EvidenceChipSchema = z.object({
  id: Id,
  type: EvidenceTypeSchema,
  brandId: Id,
  brandName: BrandName,
  detail: z.string().min(1).max(FIELD_CAPS.evidenceDetail),
  lastAt: IsoTime,
  /** Strength x recency, 0..1 (EvidenceChip meter). */
  score: Score01,
  amountUsd: z.number().nonnegative().nullable(),
  daysToPay: z.number().int().nonnegative().nullable(),
  /** True = private details withheld until this insider answers (see above). */
  redacted: z.boolean(),
});
export type EvidenceChip = z.infer<typeof EvidenceChipSchema>;

export const InsiderSchema = z.object({
  /** Creator id (also the graph node id). */
  id: Id,
  name: Name,
  handle: z.string().max(80),
  niche: NicheSchema.nullable(),
  followers: z.number().int().nonnegative(),
  /** Insider score, normalized 0..1 for display. */
  score: Score01,
  evidence: z.array(EvidenceChipSchema).min(1).max(20),
});
export type Insider = z.infer<typeof InsiderSchema>;

/**
 * One person on a route's path (PathTrail's PathHop plus link ids).
 * `tie`/`tieWeight`/`linkId` describe the tie FROM this hop TO the next one (null on the last hop).
 */
export const RouteHopSchema = z.object({
  id: Id,
  name: Name,
  role: z.enum(["you", "mutual", "insider"]),
  tie: TieTypeSchema.nullable(),
  tieWeight: Score01.nullable(),
  linkId: Id.nullable(),
});
export type RouteHop = z.infer<typeof RouteHopSchema>;

export const RouteSchema = z.object({
  id: Id,
  /** 1 = best. Reroute replacements continue the numbering. */
  rank: z.number().int().positive(),
  score: z.number().nonnegative(),
  status: RouteStatusSchema,
  insiderId: Id,
  insiderName: Name,
  /** The first hop after you: the person who gets the forward. Null for a direct tie. */
  mutualId: Id.nullable(),
  mutualName: Name.nullable(),
  /** You first, insider last; 2..4 entries (max 3 hops). */
  hops: z.array(RouteHopSchema).min(2).max(4),
  /** Tie ids along the path, in order (also GraphLink ids). */
  linkIds: z.array(Id),
  /** Countdown to an automatic stall. Null = no timer (judge routes, most routes; see DEMO_TIMING). */
  deadlineAt: IsoTime.nullable(),
  forwardedAt: IsoTime.nullable(),
  answeredAt: IsoTime.nullable(),
  stallReason: StallReasonSchema.nullable(),
  /** Set on a route started by a reroute: the stalled route it replaces. */
  replacesRouteId: Id.nullable(),
  /** Set on a rerouted route: the route that took over. */
  replacedByRouteId: Id.nullable(),
  /** Drafted intro request through the mutual (intro.drafted, with the brief). */
  intro: IntroSchema.nullable(),
});
export type Route = z.infer<typeof RouteSchema>;

/** Props-compatible with AnswerCard (rate = rateRange, author = insiderName, via = viaName). */
export const AnswerSchema = z.object({
  id: Id,
  /** This check's route it arrived on; null for answers not tied to this check's routes. */
  routeId: Id.nullable(),
  insiderId: Id,
  insiderName: Name,
  /** Mutual it came through, if any. */
  viaName: Name.nullable(),
  rateRange: z.string().max(FIELD_CAPS.rateRange).nullable(),
  daysToPay: z.number().int().nonnegative().nullable(),
  /** The tapped label as shown to the insider, e.g. "46-75 days (net-60)". */
  daysToPayLabel: z.string().max(FIELD_CAPS.daysToPayLabel).nullable(),
  contact: z.string().max(FIELD_CAPS.contact).nullable(),
  /** "Would you work with them again?" Optional on /a since Block 3: absent when not tapped. */
  again: AnswerAgainSchema.optional(),
  redFlags: z.string().max(FIELD_CAPS.redFlags).nullable(),
  note: z.string().max(FIELD_CAPS.note).nullable(),
  // Managers feature: present only on answers about a manager (absent on brand answers, so
  // brand payloads are unchanged).
  commissionRange: z.string().max(FIELD_CAPS.commissionRange).optional(),
  contractLength: z.string().max(FIELD_CAPS.contractLength).optional(),
  exitTerms: z.string().max(FIELD_CAPS.exitTerms).optional(),
  dealsCameIn: z.enum(DEALS_CAME_IN_VALUES).optional(),
  createdAt: IsoTime,
  /** True when typed live in this check (Judge B); false for seeded/scripted answers. Not shown on screen. */
  live: z.boolean(),
});
export type Answer = z.infer<typeof AnswerSchema>;

/** Matches CitationSource in src/components/ui/CitationMark.tsx (href is built by the page: `#${id}`). */
export const CitationSourceSchema = z.object({
  id: Id,
  kind: EvidenceTypeSchema,
  /** Human-readable source name for chips and footnotes, e.g. "Tessa's answer", "Invoice to Lumen Skincare". Show instead of the id. */
  label: z.string().max(80).optional(),
  author: z.string().max(200).optional(),
  excerpt: z.string().max(500).optional(),
  when: z.string().max(40).optional(),
  /**
   * Type name to show instead of the evidence-type name, when `kind` alone would mislead:
   * "Public source" for a public fact (kind "post", which would read "Paid post"). Optional, additive.
   */
  kindLabel: z.string().max(40).optional(),
  /**
   * The author as a phrase that follows the label, for screen readers and footnotes:
   * "a client of Brightline Creator Management" -> "Leah's answer, a client of Brightline Creator
   * Management". Set on answers only. Optional, additive.
   */
  authorPhrase: z.string().max(200).optional(),
});
export type CitationSource = z.infer<typeof CitationSourceSchema>;

/** A grounded brief line: always at least one resolved citation (F9). */
export const BriefItemSchema = z.object({
  id: Id,
  kind: BriefItemKindSchema,
  text: z.string().min(1).max(300),
  citations: z.array(CitationSourceSchema).min(1).max(8),
});
export type BriefItem = z.infer<typeof BriefItemSchema>;

/**
 * A line the model drafted that the deterministic grounding check removed (F9). Show it
 * struck through with the reason ("No source, removed"): it proves the model wrote something
 * and code policed it. Never a citation, never a fact.
 */
export const DROPPED_LINE_REASONS = ["no_source", "unknown_source"] as const;
export const DroppedLineReasonSchema = z.enum(DROPPED_LINE_REASONS);
export type DroppedLineReason = z.infer<typeof DroppedLineReasonSchema>;
/** Plain words for each reason. */
export const DROPPED_LINE_REASON_TEXT: Record<DroppedLineReason, string> = {
  no_source: "No source",
  unknown_source: "Cited a source we don't have",
};
export const DroppedBriefLineSchema = z.object({
  kind: BriefItemKindSchema,
  text: z.string().min(1).max(300),
  reason: DroppedLineReasonSchema,
});
export type DroppedBriefLine = z.infer<typeof DroppedBriefLineSchema>;

export const BriefSchema = z.object({
  /** True after brief.ready; before that, show skeleton lines with a plain "Writing your brief..." label. */
  ready: z.boolean(),
  items: z.array(BriefItemSchema).max(12),
  /** Lines the model wrote that cited nothing real and were dropped (F9). */
  droppedCount: z.number().int().nonnegative(),
  /** Those dropped lines (text + reason), for the struck-through display. May be shorter than droppedCount. */
  dropped: z.array(DroppedBriefLineSchema).max(12),
});
export type Brief = z.infer<typeof BriefSchema>;

/** One checked claim from the pasted offer (FlagRow props). */
export const OfferFlagSchema = z.object({
  id: Id,
  claim: z.string().min(1).max(200),
  status: ClaimStatusSchema,
  reason: z.string().min(1).max(240),
  citations: z.array(CitationSourceSchema).max(8),
});
export type OfferFlag = z.infer<typeof OfferFlagSchema>;

// ================================================================ "what the AI did" strip

/**
 * One real AI step, shown in order as a small strip on the board (ai.step events).
 * - parseTarget: how it read the brand ("Lumen Skincare → lumenskincare.example, agency Glow Agency").
 * - matchEvidence: which records matched the brand/agency, with the model's short reason each.
 * - designQuestions: the questions it wrote for the insider (first time /a opens in this check).
 * - synthesizeBrief: "Drafted N lines".
 * - grounding: deterministic code, not a model: "Removed M lines", each dropped line + reason.
 * - checkOffer: "Checked N claims".
 * `source` says honestly where the output came from: "model" = a live model call just now;
 * "cache" = real model output computed earlier and cached; "demo" = a DEMO_MODE fixture
 * (template); "code" = deterministic code (grounding). The strip must show it ("from cache").
 * A step whose call failed is simply not emitted. Payloads are small, display-only, never tokens.
 */
export const AI_STEP_NAMES = [
  "parseTarget",
  "matchEvidence",
  "designQuestions",
  "synthesizeBrief",
  "grounding",
  "checkOffer",
] as const;
export const AiStepNameSchema = z.enum(AI_STEP_NAMES);
export type AiStepName = z.infer<typeof AiStepNameSchema>;

export const AI_STEP_SOURCES = ["model", "cache", "demo", "code"] as const;
export const AiStepSourceSchema = z.enum(AI_STEP_SOURCES);
export type AiStepSource = z.infer<typeof AiStepSourceSchema>;

export const AiStepDetailSchema = z.object({
  /** The item: a matched record, a question, a dropped line, a claim. */
  text: z.string().min(1).max(200),
  /** The model's short reason (matchEvidence, checkOffer) or the drop reason (grounding); null when none. */
  reason: z.string().max(200).nullable(),
});
export type AiStepDetail = z.infer<typeof AiStepDetailSchema>;

export const AiStepSchema = z.object({
  /** Upsert key, unique within the check. */
  id: Id,
  step: AiStepNameSchema,
  source: AiStepSourceSchema,
  /** One line for the strip, e.g. "Read “Lumen Skincare” as lumenskincare.example (brand), agency Glow Agency". */
  summary: z.string().min(1).max(200),
  details: z.array(AiStepDetailSchema).max(12),
  at: IsoTime,
});
export type AiStep = z.infer<typeof AiStepSchema>;

// ================================================================ GET /api/checks/[id]

/** Everything /check/[id] needs on first load and after a reconnect. 404 not_found for an unknown id. */
export const BoardSnapshotSchema = z.object({
  check: CheckInfoSchema,
  target: TargetBrandSchema,
  graph: BoardGraphSchema,
  /** Best first. */
  insiders: z.array(InsiderSchema),
  /** In rank order; rerouted ones stay (status "rerouted") so the board can show the hand-off. */
  routes: z.array(RouteSchema),
  /** Oldest first. */
  answers: z.array(AnswerSchema),
  brief: BriefSchema,
  /** Flags for the latest pasted offer (cleared by offer.submitted). */
  offerFlags: z.array(OfferFlagSchema),
  /** "What the AI did", oldest first (ai.step, upsert by id). */
  aiSteps: z.array(AiStepSchema).max(40),
  /** Id of the last event folded in; 0 if none. Open the stream with ?after=lastEventId. */
  lastEventId: z.number().int().nonnegative(),
});
export type BoardSnapshot = z.infer<typeof BoardSnapshotSchema>;
export const GetCheckResponseSchema = BoardSnapshotSchema;
export type GetCheckResponse = BoardSnapshot;

// ================================================================ POST /api/checks

/** Requester is the seeded "you". 201 -> CreateCheckResponse. 404 not_found: unknown brand. 503 llm_unavailable. */
export const CreateCheckRequestSchema = z.object({
  /** Brand or agency name or domain, free text ("Lumen Skincare", "lumenskincare.example"). */
  brand: z.string().trim().min(1, "Pick a brand").max(FIELD_CAPS.brandName),
  goal: z.string().trim().min(1, "Add a goal").max(FIELD_CAPS.goal),
  /** Optional; the board UI does not send it (offers go through POST /api/checks/[id]/offer). For scripts. */
  offerText: z.string().trim().max(FIELD_CAPS.offerText).optional(),
  /**
   * Managers feature: "manager" checks a talent manager (`brand` then holds the manager's name
   * or domain, e.g. "Starpath Talent Group"). Absent = "brand", the default (Lumen demo).
   */
  kind: z.enum(CHECK_TARGET_KINDS).optional(),
});
export type CreateCheckRequest = z.infer<typeof CreateCheckRequestSchema>;

export const CreateCheckResponseSchema = z.object({ checkId: Id });
export type CreateCheckResponse = z.infer<typeof CreateCheckResponseSchema>;

// ================================================================ GET /api/managers/find (managers, phase 2)

/**
 * "Find a manager through a referral". GET /api/managers/find?creatorId=cr_you (creatorId
 * optional, default the seeded requester). 200 -> FindManagersResponse, 400 invalid_input on
 * bad or unknown query params, 404 not_found for an unknown creator. Read-only; one cached AI
 * step (the pick's referral intro, null on failure).
 *
 * Every number is computed by code (src/lib/graph/managers.ts) from manager-client answers and
 * carries the answer ids it came from (F9). Nothing from contract evidence detail leaves the
 * server: commission, term and red-flag texts come only from what answers state.
 */
export const MANAGER_RED_FLAG_KINDS = ["upfront_fee", "long_exclusive", "cut_of_own_deals", "other"] as const;
export const ManagerRedFlagKindSchema = z.enum(MANAGER_RED_FLAG_KINDS);
export type ManagerRedFlagKind = z.infer<typeof ManagerRedFlagKindSchema>;
/** Plain words for each red-flag kind. */
export const MANAGER_RED_FLAG_LABELS: Record<ManagerRedFlagKind, string> = {
  upfront_fee: "Charged an upfront fee",
  long_exclusive: "Long exclusive contract",
  cut_of_own_deals: "Took a cut of deals the creator found",
  other: "Other concern",
};

export const FindManagersQuerySchema = z
  .object({
    creatorId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9_-]+$/, "creatorId must be an id")
      .optional(),
  })
  .strict();
export type FindManagersQuery = z.infer<typeof FindManagersQuerySchema>;

/** A share of answers: `yes` of `total` answers that set the field. share = yes / total (null when total = 0). */
export const ManagerShareSchema = z.object({
  yes: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  share: Score01.nullable(),
  /** Clients who answered this question (yes, no or unsure); skipped ones left out. Card: "yes of answered". */
  answered: z.number().int().nonnegative(),
  /** The answers counted in `answered` (skipped ones left out). */
  answerIds: z.array(Id),
});
export type ManagerShare = z.infer<typeof ManagerShareSchema>;

export const ManagerRedFlagSchema = z.object({
  kind: ManagerRedFlagKindSchema,
  /** MANAGER_RED_FLAG_LABELS[kind]. */
  label: z.string().min(1).max(80),
  /** Answers reporting it. */
  count: z.number().int().positive(),
  /** The flags as the answers wrote them (deduped). */
  texts: z.array(z.string().max(FIELD_CAPS.redFlags)).max(10),
  answerIds: z.array(Id).min(1),
});
export type ManagerRedFlag = z.infer<typeof ManagerRedFlagSchema>;

/**
 * "Clients signed at 3.9K-7.4K followers." Built by code from managerships and answers. Only
 * clients whose signing count has a source (their answer, or their contract evidence with this
 * manager) count; the line is null (dropped, F9) when no client has one.
 */
export const ManagerReadinessSchema = z.object({
  text: z.string().min(1).max(200),
  minFollowers: z.number().int().nonnegative(),
  maxFollowers: z.number().int().nonnegative(),
  /** e.g. "3.9K-7.4K". */
  label: z.string().min(1).max(40),
  /** Answer and contract-evidence citations behind the numbers (>= 1). */
  citations: z.array(CitationSourceSchema).min(1).max(8),
});
export type ManagerReadiness = z.infer<typeof ManagerReadinessSchema>;

export const ManagerPathHopSchema = z.object({
  id: Id,
  name: Name,
  role: z.enum(["you", "mutual", "client"]),
  /** Tie from this hop to the next (null on the last hop). */
  tie: TieTypeSchema.nullable(),
  tieWeight: Score01.nullable(),
});
export type ManagerPathHop = z.infer<typeof ManagerPathHopSchema>;

/** The person who gets the referral ask: a client of this manager who would sign again. */
export const HappyClientSchema = z.object({
  id: Id,
  name: Name,
  followers: z.number().int().nonnegative(),
  /** Their again = "yes" answers about this manager. */
  answerIds: z.array(Id).min(1),
});
export type HappyClient = z.infer<typeof HappyClientSchema>;

export const ManagerReferralSchema = z.object({
  /** Requester first, happy client last; 2..4 entries (max 3 hops). */
  hops: z.array(ManagerPathHopSchema).min(2).max(4),
  hopCount: z.number().int().min(1).max(3),
  /** Product of tie weights, with the moderate-tie bonus (graph effectiveStrength), 0..1. */
  strength: Score01,
  /** The first person the ask goes through (the client when direct). */
  firstHopId: Id,
  /**
   * Drafted referral intro (draftReferralIntro, cached, DEMO_MODE-safe): subject, body and the
   * happy client's answer ids it rests on. Null when the AI step failed; the page still works.
   */
  intro: ReferralIntroSchema.nullable(),
});
export type ManagerReferral = z.infer<typeof ManagerReferralSchema>;

export const ManagerPickSchema = z.object({
  /** 1 = best. */
  rank: z.number().int().positive(),
  managerId: Id,
  name: BrandName,
  /** Graph score (0..1, sort key only; show the plain numbers below). */
  score: Score01,
  /** Creators like you this manager signed. */
  clientCount: z.number().int().nonnegative(),
  /** Client answers counted. */
  answerCount: z.number().int().nonnegative(),
  /** Mean commission midpoint in percent from answers ("15-20%" -> 17.5); null when no answer said. */
  commissionPct: z.number().nonnegative().max(100).nullable(),
  commissionAnswerIds: z.array(Id),
  /** Would sign again: yes / answers that said. */
  signAgain: ManagerShareSchema,
  /** Paid deals came in through the manager: yes / answers that said. */
  dealsCameIn: ManagerShareSchema,
  redFlags: z.array(ManagerRedFlagSchema).max(4),
  readiness: ManagerReadinessSchema.nullable(),
  happyClient: HappyClientSchema.nullable(),
  /** Warmest path to the happy client; null when no happy client is reachable in 3 hops. */
  referral: ManagerReferralSchema.nullable(),
});
export type ManagerPick = z.infer<typeof ManagerPickSchema>;

export const FindManagersResponseSchema = z.object({
  requester: z.object({
    id: Id,
    name: Name,
    niche: NicheSchema.nullable(),
    followers: z.number().int().nonnegative(),
  }),
  /** Creators like you: same niche, 0.5x-2x followers. */
  similarCount: z.number().int().nonnegative(),
  /** Top 3 by score (fewer when fewer managers have clients like you). */
  managers: z.array(ManagerPickSchema).max(3),
  /** First manager by rank with a positive score and a referral path (the suggested ask); null if none. */
  pickManagerId: Id.nullable(),
  /**
   * Every id cited anywhere in `managers` (answer ids, readiness and intro citations) resolved to a
   * CitationSource, so a popover shows a checkable excerpt built by code: an answer reads "Cut:
   * 15-19% · Contract: 6 months · Would sign again: yes · Got paid deals: yes"; a contract only
   * says who signed and at how many followers (never its terms). Look up by id; an id missing
   * here falls back to the client's generic label. Optional (additive).
   */
  sources: z.array(CitationSourceSchema).max(100).optional(),
});
export type FindManagersResponse = z.infer<typeof FindManagersResponseSchema>;

// ================================================================ POST /api/checks/[id]/offer (F12)

/**
 * "Paste an offer" box on the brief panel. Any time after the check exists. Each paste
 * replaces the previous flags: the server emits offer.submitted, then offer.flag per claim,
 * and also returns the flags (the reducer upserts by id, so double delivery is harmless).
 * 404 not_found, 400 field_too_long, 503 llm_unavailable.
 */
export const OfferRequestSchema = z.object({
  offerText: z.string().trim().min(1, "Paste the offer").max(FIELD_CAPS.offerText),
});
export type OfferRequest = z.infer<typeof OfferRequestSchema>;

export const OfferResponseSchema = z.object({ flags: z.array(OfferFlagSchema).max(10) });
export type OfferResponse = z.infer<typeof OfferResponseSchema>;

// ================================================================ GET /api/brief/[id]

/** The shareable /brief/[id] page (id = check id). Read-only; 404 not_found. */
export const BriefPageSchema = z.object({
  checkId: Id,
  brand: z.object({ name: BrandName, kind: BrandKindSchema }),
  goal: z.string().max(FIELD_CAPS.goal),
  requesterName: Name,
  createdAt: IsoTime,
  brief: BriefSchema,
  offerFlags: z.array(OfferFlagSchema),
  /** The drafted intro request through the mutual, once ready. */
  intro: z.object({ mutualName: Name, insiderName: Name, subject: z.string(), body: z.string() }).nullable(),
});
export type BriefPage = z.infer<typeof BriefPageSchema>;

// ================================================================ phone pages: shared

/**
 * The check kind on the phone pages, from the target's brands.kind: "manager" for a manager
 * check, "brand" for anything else (brand, agency). Optional so an older payload reads as brand.
 */
export const PhoneKindSchema = z.enum(["brand", "manager"]);
export type PhoneKind = z.infer<typeof PhoneKindSchema>;

export const PersonCardSchema = z.object({
  name: Name,
  handle: z.string().max(80).nullable(),
  niche: NicheSchema.nullable(),
  followers: z.number().int().nonnegative().nullable(),
});
export type PersonCard = z.infer<typeof PersonCardSchema>;

/** A joined judge whose ask has not been created yet. Poll every WAITING_POLL_MS. */
export const WaitingPageSchema = z.object({
  state: z.literal("waiting"),
  you: z.object({ name: Name }),
});
export type WaitingPage = z.infer<typeof WaitingPageSchema>;

// ================================================================ GET /api/f/[token] + POST /api/routes/[token]/forward

/**
 * The mutual's page: "Riley wants to reach Judge B about Lumen Skincare. Forward?"
 * state: open = can forward; forwarded = already done (show "Sent, thanks");
 * closed = the route no longer needs them (show "No longer needed, thanks").
 */
export const MutualPageReadySchema = z.object({
  state: z.enum(["open", "forwarded", "closed"]),
  /** The mutual (the person holding the phone). */
  you: z.object({ name: Name }),
  requester: PersonCardSchema,
  /** Whom to forward to. */
  insider: PersonCardSchema,
  brand: z.object({ name: BrandName, kind: PhoneKindSchema.optional() }),
  goal: z.string().max(FIELD_CAPS.goal),
  /** One plain sentence: why this insider, type + recency only, never an amount: "Judge B sent Lumen Skincare an invoice 40 days ago." */
  why: z.string().min(1).max(300),
  /** The forward message (draftIntro; the server falls back to a plain template, never an error). */
  intro: IntroSchema,
});
export type MutualPageReady = z.infer<typeof MutualPageReadySchema>;

export const MutualPageSchema = z.discriminatedUnion("state", [WaitingPageSchema, MutualPageReadySchema]);
export type MutualPage = z.infer<typeof MutualPageSchema>;

/** Body `{}`. Idempotent: forwarding twice returns 200 again. 409 conflict if the route is closed; 404 bad token. */
export const ForwardRequestSchema = z.object({}).strict();
export type ForwardRequest = z.infer<typeof ForwardRequestSchema>;

export const ForwardResponseSchema = z.object({ status: RouteStatusSchema });
export type ForwardResponse = z.infer<typeof ForwardResponseSchema>;

// ================================================================ GET /api/a/[token] + POST /api/routes/[token]/answer

/**
 * The insider's page: one-tap questions from designQuestions plus an optional note.
 * state: open = can answer; answered = already done; closed = route stalled/rerouted.
 */
export const InsiderPageReadySchema = z.object({
  state: z.enum(["open", "answered", "closed"]),
  you: z.object({ name: Name }),
  requester: PersonCardSchema,
  /** The person it came through; null for a direct tie. */
  mutual: z.object({ name: Name }).nullable(),
  brand: z.object({ name: BrandName, kind: PhoneKindSchema.optional() }),
  goal: z.string().max(FIELD_CAPS.goal),
  /**
   * 4-5 questions, already in ANSWER_QUESTION_ORDER (rate first, contact second); each `field`
   * maps to an AnswerRequest key via ANSWER_FIELD_KEYS. Fields in REQUIRED_ANSWER_FIELDS are
   * required (the one tap); the rest are optional.
   */
  questions: z.array(QuestionSchema).min(1).max(5),
  /** Max characters for the optional note (FIELD_CAPS.note). */
  noteMax: z.number().int().positive(),
});
export type InsiderPageReady = z.infer<typeof InsiderPageReadySchema>;

export const InsiderPageSchema = z.discriminatedUnion("state", [WaitingPageSchema, InsiderPageReadySchema]);
export type InsiderPage = z.infer<typeof InsiderPageSchema>;

/**
 * Answer body: the tapped option labels, verbatim, keyed by question field, plus an optional
 * note. Only `rateRange` is required (the one tap that carries the punchline); contact is
 * asked second; days to pay, `again` and red flags are optional. Second answer for the same
 * route -> 409 conflict; bad token -> 404; over-cap text -> 400 field_too_long.
 * `again: "unsure"` stalls the route (F7); no `again` counts as answered.
 */
export const AnswerRequestSchema = z
  .object({
    /** Required on a brand check (enforced per check kind by the server; see REQUIRED_ANSWER_FIELDS_BY_KIND). */
    rateRange: z.string().trim().min(1, "Pick a rate").max(FIELD_CAPS.rateRange).optional(),
    daysToPay: z.string().trim().min(1).max(FIELD_CAPS.daysToPayLabel).optional(),
    contact: z.string().trim().min(1).max(FIELD_CAPS.contact).optional(),
    again: AnswerAgainSchema.optional(),
    redFlags: z.string().trim().min(1).max(FIELD_CAPS.redFlags).optional(),
    note: z.string().trim().max(FIELD_CAPS.note).optional(),
    // Managers feature (migration 7). commissionRange is the one required tap on a manager check.
    commissionRange: z.string().trim().min(1, "Pick a commission").max(FIELD_CAPS.commissionRange).optional(),
    contractLength: z.string().trim().min(1).max(FIELD_CAPS.contractLength).optional(),
    exitTerms: z.string().trim().min(1).max(FIELD_CAPS.exitTerms).optional(),
    /** Tapped label; the server stores yes|no|unsure (parseDealsCameIn). */
    dealsCameIn: z.string().trim().min(1).max(FIELD_CAPS.dealsCameIn).optional(),
  })
  .superRefine((v, ctx) => {
    // Every check kind needs its one tap; which one is checked again against the check's kind.
    if (v.rateRange === undefined && v.commissionRange === undefined) {
      ctx.addIssue({ code: "custom", path: ["rateRange"], message: "Pick a rate" });
    }
  });
export type AnswerRequest = z.infer<typeof AnswerRequestSchema>;

/** The one required tap on /a for a brand check (see AnswerRequestSchema). */
export const REQUIRED_ANSWER_FIELDS = ["rate_range"] as const satisfies readonly QuestionField[];
/** The one required tap per check kind. */
export const REQUIRED_ANSWER_FIELDS_BY_KIND = {
  brand: ["rate_range"],
  manager: ["commission_range"],
} as const satisfies Record<(typeof CHECK_TARGET_KINDS)[number], readonly QuestionField[]>;
/** Order the server returns /a questions in: rate, contact, then the optional rest. */
export const ANSWER_QUESTION_ORDER = ["rate_range", "contact", "days_to_pay", "again", "red_flags"] as const satisfies readonly QuestionField[];
/** Manager checks: commission (the one required tap), contract length, exit terms, then the rest. */
export const MANAGER_ANSWER_QUESTION_ORDER = [
  "commission_range",
  "contract_length",
  "exit_terms",
  "deals_came_in",
  "again",
  "red_flags",
  "contact",
] as const satisfies readonly QuestionField[];
/**
 * Manager /a commission options: whole-percent bands that do not overlap (20% is only in
 * "20-24%"). Midpoints by parseCommissionMidpoint: 15, 17, 22, 27, 30 (strictly increasing).
 */
export const MANAGER_COMMISSION_OPTIONS = ["Under 15%", "15-19%", "20-24%", "25-29%", "30% or more"] as const;
/** Manager /a contract-length options. The server stores only these (400 otherwise). */
export const MANAGER_CONTRACT_LENGTH_OPTIONS = ["6 months or less", "12 months", "18 months", "24 months or more"] as const;
/** Manager /a exit-terms options. The server stores only these (400 otherwise); they show in excerpts. */
export const MANAGER_EXIT_TERMS_OPTIONS = ["30 days notice, no fee", "60 days notice", "Had to pay to leave", "Could not leave early"] as const;
/** AnswerRequest keys only a manager check asks for; a brand-check answer that sends one is a 400. */
export const MANAGER_ONLY_ANSWER_KEYS = ["commissionRange", "contractLength", "exitTerms", "dealsCameIn"] as const satisfies readonly (keyof AnswerRequest)[];

/** Question.field -> AnswerRequest key. */
export const ANSWER_FIELD_KEYS = {
  rate_range: "rateRange",
  days_to_pay: "daysToPay",
  contact: "contact",
  again: "again",
  red_flags: "redFlags",
  commission_range: "commissionRange",
  contract_length: "contractLength",
  exit_terms: "exitTerms",
  deals_came_in: "dealsCameIn",
} as const satisfies Record<QuestionField, keyof AnswerRequest>;

export const AnswerResponseSchema = z.object({ answerId: Id, status: RouteStatusSchema });
export type AnswerResponse = z.infer<typeof AnswerResponseSchema>;

// ================================================================ POST /api/join + GET /api/join/[token]

export const JudgeSlotSchema = z.enum(["A", "B"]);
export type JudgeSlot = z.infer<typeof JudgeSlotSchema>;

/**
 * Claim a judge slot (A = the mutual, B = the insider). First claim wins: a taken slot -> 409
 * `conflict` with no token (the presenter/admin may override: rename and a NEW link; the old one stops working). `name` is
 * optional; empty or missing -> the server uses "Judge A" / "Judge B".
 */
export const JoinRequestSchema = z.object({
  slot: JudgeSlotSchema,
  name: z.string().trim().max(JOIN_NAME_MAX).optional(),
});
export type JoinRequest = z.infer<typeof JoinRequestSchema>;

export const JoinResponseSchema = z.object({
  slot: JudgeSlotSchema,
  name: Name,
  /** The judge's creator token (URL-safe). Lives only in this response and the urls. */
  token: Token,
  /** Relative page for the ask: `/f/<token>` for slot A, `/a/<token>` for slot B. */
  url: z.string().regex(/^\/[fa]\/[A-Za-z0-9_-]{22,64}$/),
});
export type JoinResponse = z.infer<typeof JoinResponseSchema>;

/**
 * "Your ask is ready" signal for the /join waiting room: poll GET /api/join/[token] every
 * WAITING_POLL_MS; when `ready` turns true, navigate to `url`. 404 not_found for a bad token,
 * including an old token after an admin reset (the client then clears its saved url).
 * ready = this judge has an open route in their role in the newest check (slot A: a pending
 * route through them; slot B: a route to them that is pending or forwarded).
 */
export const JoinStatusResponseSchema = JoinResponseSchema.omit({ token: true }).extend({ ready: z.boolean() });
export type JoinStatusResponse = z.infer<typeof JoinStatusResponseSchema>;

// ================================================================ admin (header x-admin-secret)

/** GET /api/admin/state: what /admin shows. */
export const AdminStateResponseSchema = z.object({
  demoMode: z.boolean(),
  /** The active check (newest created through POST /api/checks), for the buttons; null after reset. */
  latestCheckId: Id.nullable(),
  judges: z.array(z.object({ slot: JudgeSlotSchema, name: Name, joined: z.boolean() })).max(2),
  /** The latest check's demo timers: when each fires automatically (null = disabled or n/a) and whether it has run. */
  timers: z.array(z.object({ timer: DemoTimerSchema, dueAt: IsoTime.nullable(), done: z.boolean() })),
});
export type AdminStateResponse = z.infer<typeof AdminStateResponseSchema>;

/**
 * POST /api/admin/session `{}` (header x-admin-secret): unlock the presenter session for this
 * browser (Set-Cookie PRESENTER_COOKIE, httpOnly, SameSite=Strict). Call once from /admin.
 */
export const AdminSessionRequestSchema = z.object({}).strict();
export type AdminSessionRequest = z.infer<typeof AdminSessionRequestSchema>;
export const AdminSessionResponseSchema = z.object({ ok: z.literal(true), expiresAt: IsoTime });
export type AdminSessionResponse = z.infer<typeof AdminSessionResponseSchema>;
/** GET /api/admin/session: is this browser's presenter session unlocked? Always 200, so /connect
 *  can skip its presenter-only calls (and their 401s in the console) before /admin is unlocked. */
export const AdminSessionStatusSchema = z.object({ unlocked: z.boolean() });
export type AdminSessionStatus = z.infer<typeof AdminSessionStatusSchema>;

/** POST /api/admin/reset `{}`: drop, migrate, seed (LLM cache kept). -> AdminOkResponse. */
export const AdminResetRequestSchema = z.object({}).strict();
export type AdminResetRequest = z.infer<typeof AdminResetRequestSchema>;
export const AdminOkResponseSchema = z.object({ ok: z.literal(true) });
export type AdminOkResponse = z.infer<typeof AdminOkResponseSchema>;

/**
 * POST /api/admin/replay: copy a stored run under a NEW check id and re-emit its events with
 * the original relative timing / speed (no timers, no LLM calls). Open /check/<checkId>.
 * source "check" (default) replays `checkId` from the events table; source "golden" replays
 * the run saved by POST /api/admin/golden/save (survives reset; `checkId` is ignored).
 * Judge seats and the active check are not touched. 404 not_found when there is nothing to replay.
 */
export const REPLAY_SOURCES = ["check", "golden"] as const;
export const AdminReplayRequestSchema = z
  .object({
    source: z.enum(REPLAY_SOURCES).default("check"),
    checkId: Id.optional(),
    speed: z.number().min(REPLAY_SPEED_MIN).max(REPLAY_SPEED_MAX).default(1),
  })
  .refine((b) => b.source === "golden" || Boolean(b.checkId), { message: "checkId is required", path: ["checkId"] });
export type AdminReplayRequest = z.input<typeof AdminReplayRequestSchema>;

/**
 * POST /api/admin/golden/save { checkId }: export that check's stored events (and the check row
 * fields replay needs) to the golden file (default data/demo/golden.json, env DEMO_GOLDEN_PATH).
 * Overwrites any previous golden run. Reset never deletes it. 404 not_found for a check with no events.
 */
export const AdminGoldenSaveRequestSchema = z.object({ checkId: Id });
export type AdminGoldenSaveRequest = z.infer<typeof AdminGoldenSaveRequestSchema>;
export const AdminGoldenSaveResponseSchema = z.object({
  checkId: Id,
  eventCount: z.number().int().nonnegative(),
  /** Run length at speed 1. */
  durationMs: z.number().int().nonnegative(),
  savedAt: IsoTime,
});
export type AdminGoldenSaveResponse = z.infer<typeof AdminGoldenSaveResponseSchema>;
export const AdminReplayResponseSchema = z.object({
  checkId: Id,
  eventCount: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
});
export type AdminReplayResponse = z.infer<typeof AdminReplayResponseSchema>;

/**
 * POST /api/admin/trigger-answer: fire a scripted answer now.
 * who "judge_b" = the rehearsed Judge B taps on the route to Judge B (fallback if the judge
 * doesn't answer; same id ans_judgeB, so the warmed brief still hits). who "late" = the
 * "97 days late" timer now. 409 conflict if that route is already answered/closed.
 */
export const AdminTriggerAnswerRequestSchema = z.object({
  checkId: Id,
  who: z.enum(["judge_b", "late"]).default("judge_b"),
});
export type AdminTriggerAnswerRequest = z.input<typeof AdminTriggerAnswerRequestSchema>;
export const AdminTriggerAnswerResponseSchema = z.object({ routeId: Id, answerId: Id });
export type AdminTriggerAnswerResponse = z.infer<typeof AdminTriggerAnswerResponseSchema>;

/**
 * POST /api/admin/stall: stall a route now and start the next-ranked one. routeId omitted = the stall target.
 * With DEMO_REROUTE_GAP_MS > 0 the reroute happens after the gap: nextRouteId is null and
 * rerouteAt says when (watch for route.rerouted). With gap 0: nextRouteId is set (null = no path left), rerouteAt null.
 */
export const AdminStallRequestSchema = z.object({ checkId: Id, routeId: Id.optional() });
export type AdminStallRequest = z.infer<typeof AdminStallRequestSchema>;
export const AdminStallResponseSchema = z.object({
  routeId: Id,
  nextRouteId: Id.nullable(),
  /** Always sent by the server (optional only so older fixtures still type-check). */
  rerouteAt: IsoTime.nullable().optional(),
});
export type AdminStallResponse = z.infer<typeof AdminStallResponseSchema>;

/** POST /api/admin/build-brief: "Build brief now" with whatever answers are in. 409 if a brief is already ready. */
export const AdminBuildBriefRequestSchema = z.object({ checkId: Id });
export type AdminBuildBriefRequest = z.infer<typeof AdminBuildBriefRequestSchema>;
export const AdminBuildBriefResponseSchema = z.object({
  itemCount: z.number().int().nonnegative(),
  droppedCount: z.number().int().nonnegative(),
});
export type AdminBuildBriefResponse = z.infer<typeof AdminBuildBriefResponseSchema>;

/** POST /api/admin/demo-mode: serve cached/fixture LLM output only. */
export const AdminDemoModeRequestSchema = z.object({ on: z.boolean() });
export type AdminDemoModeRequest = z.infer<typeof AdminDemoModeRequestSchema>;
export const AdminDemoModeResponseSchema = z.object({ on: z.boolean() });
export type AdminDemoModeResponse = z.infer<typeof AdminDemoModeResponseSchema>;

// ================================================================ POST /api/connect/csv + /api/connect/sample (F14)

/**
 * "Add your buyers (CSV)": the presenter uploads the requester's ("you") customer export.
 * Presenter only (session cookie or admin header, 401 otherwise). Optional extra, never on
 * the 4-minute path.
 *
 * The server hashes every email on arrival: HMAC-SHA256(EMAIL_HASH_SALT, lower(trim(email))),
 * stores only (creator_id, email_hash, first_seen) and drops the raw text. Emails are never
 * stored, logged, emitted or returned; overlaps come back as counts only.
 * EMAIL_HASH_SALT unset (or shorter than 16 chars) -> 503 `unavailable`.
 *
 * CSV: header row required to find the email column (a header containing "email", e.g.
 * "Email", "Customer Email"); a file with no header but emails in the first row also works.
 * Comma, semicolon or tab separated; quoted fields ("a, b", "say ""hi""") are fine. Max
 * CONNECT_CSV_MAX_ROWS data rows; invalid lines are skipped and counted, duplicates counted.
 * No email column -> 400 invalid_input (field "csvText").
 *
 * Body: JSON `{ csvText }` (read the picked file with `await file.text()`), up to
 * CONNECT_CSV_MAX_BYTES (413 above). POST /api/connect/sample takes `{}` and loads the
 * committed sample (public/sample-buyers.csv) server-side, so the demo needs no file picker.
 *
 * Each upload REPLACES your stored list (it does not add to the previous one), so the same
 * file always gives the same result.
 *
 * Overlap: shared hashes between "you" and every other creator. Creators below
 * SHARED_BUYERS_MIN are never named or counted individually (privacy: one uploaded email
 * must not prove membership in a named creator's list); only `belowThreshold` says how many
 * there are. sharedCount >=
 * SHARED_BUYERS_MIN upserts a `shared_buyers` tie, weight = min(0.9, 0.3 + 0.03 x n), detail
 * "N shared buyers". One tie per pair: a pair that already has another tie type keeps it
 * ("kept"). Each added/updated tie emits `tie.added` on the ACTIVE check (if any), so the
 * open board draws it live; a check created later has it in its map from the start. A tie an
 * earlier upload created (id `tie_sb_...`) whose overlap is now below SHARED_BUYERS_MIN is
 * removed and emits `tie.removed`. Seeded ties are never removed.
 */
export const ConnectCsvRequestSchema = z.object({
  csvText: z.string().min(1, "Pick a CSV file").max(CONNECT_CSV_MAX_CHARS),
});
export type ConnectCsvRequest = z.infer<typeof ConnectCsvRequestSchema>;

export const ConnectSampleRequestSchema = z.object({}).strict();
export type ConnectSampleRequest = z.infer<typeof ConnectSampleRequestSchema>;

/** What happened to the tie for one match. */
export const TIE_CHANGES = ["added", "updated", "unchanged", "kept"] as const;
export const TieChangeSchema = z.enum(TIE_CHANGES);
export type TieChange = z.infer<typeof TieChangeSchema>;

export const BuyerMatchSchema = z.object({
  /** Creator id (also the map node id). */
  creatorId: Id,
  name: Name,
  /** Buyers you both have (always >= SHARED_BUYERS_MIN). A count only, never who they are. */
  sharedCount: z.number().int().min(SHARED_BUYERS_MIN),
  /**
   * added = new shared_buyers tie; updated = existing shared_buyers tie got a new count/weight;
   * unchanged = same as before; kept = the pair already has another kind of tie (left as is).
   */
  tie: TieChangeSchema,
  /** The tie (GraphLink id). */
  tieId: Id,
  /** That tie's weight now. */
  weight: Score01,
});
export type BuyerMatch = z.infer<typeof BuyerMatchSchema>;

export const ConnectResponseSchema = z.object({
  /** Data rows read (header and blank lines not counted; at most CONNECT_CSV_MAX_ROWS). */
  rows: z.number().int().nonnegative(),
  /** Distinct valid emails in this file. */
  uniqueEmails: z.number().int().nonnegative(),
  /** Rows whose email repeated an earlier row of the file. */
  duplicates: z.number().int().nonnegative(),
  /** Rows skipped: no valid email. */
  invalid: z.number().int().nonnegative(),
  /** True when the file had more than CONNECT_CSV_MAX_ROWS data rows. */
  truncated: z.boolean(),
  /** Creators you share at least SHARED_BUYERS_MIN buyers with, most shared first (max 20). */
  matches: z.array(BuyerMatchSchema).max(20),
  /** How many creators share 1..SHARED_BUYERS_MIN-1 buyers with you. A number only: no names, no counts. */
  belowThreshold: z.number().int().nonnegative(),
  /** Ties created by this upload. */
  newTies: z.number().int().nonnegative(),
  /** Existing shared_buyers ties whose count/weight changed. */
  updatedTies: z.number().int().nonnegative(),
  /**
   * Upload-made ties removed because this list shares fewer than SHARED_BUYERS_MIN buyers with
   * that creator (a number only). Always sent by the server; optional for older fixtures.
   */
  removedTies: z.number().int().nonnegative().optional(),
});
export type ConnectResponse = z.infer<typeof ConnectResponseSchema>;

/**
 * GET /api/connect/active (presenter session or admin header; 401 otherwise): the ACTIVE
 * check, i.e. the board that shows tie.added live. null when there is none (e.g. after a
 * reset). /connect's "See it on the board" links to /check/<checkId>.
 */
export const ConnectActiveResponseSchema = z.object({ checkId: Id.nullable() });
export type ConnectActiveResponse = z.infer<typeof ConnectActiveResponseSchema>;

// ================================================================ GET /api/connect/gmail (F13)

/**
 * One network brand the presenter's Gmail has messages with (From, To or Cc). Domains of
 * brands only: an address, a name, a subject or a body never leaves the import.
 */
export const GmailBrandMatchSchema = z.object({
  brandId: Id,
  name: z.string().max(200),
  domain: z.string().max(253),
  messages: z.number().int().nonnegative(),
  /** YYYY-MM-DD of the newest matching message. */
  lastDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type GmailBrandMatch = z.infer<typeof GmailBrandMatchSchema>;

export const GmailImportSchema = z.object({
  /** Messages read (newest first, at most GMAIL_MAX_MESSAGES). */
  scanned: z.number().int().nonnegative(),
  /** Distinct email domains seen, a count only: unmatched domains are never stored or shown. */
  distinctDomains: z.number().int().nonnegative(),
  /** True only when GMAIL_IMPORT_BUDGET_MS ran out before every listed message was read. */
  timedOut: z.boolean(),
  importedAt: IsoTime,
  brands: z.array(GmailBrandMatchSchema).max(200),
});
export type GmailImport = z.infer<typeof GmailImportSchema>;

/** One network brand with meetings in the presenter's Google Calendar (attendee domains). */
export const CalendarBrandMatchSchema = z.object({
  brandId: Id,
  name: z.string().max(200),
  domain: z.string().max(253),
  meetings: z.number().int().nonnegative(),
  /** YYYY-MM-DD of the latest matching meeting. */
  lastDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type CalendarBrandMatch = z.infer<typeof CalendarBrandMatchSchema>;

export const CalendarImportSchema = z.object({
  /** Events read from the primary calendar, last CALENDAR_LOOKBACK_DAYS days. */
  scanned: z.number().int().nonnegative(),
  /** Distinct attendee email domains, a count only. */
  distinctDomains: z.number().int().nonnegative(),
  /** True only when CALENDAR_IMPORT_BUDGET_MS ran out. */
  timedOut: z.boolean(),
  /** True when the window held more than CALENDAR_MAX_EVENTS events (the oldest were read). */
  capped: z.boolean(),
  importedAt: IsoTime,
  brands: z.array(CalendarBrandMatchSchema).max(200),
});
export type CalendarImport = z.infer<typeof CalendarImportSchema>;

/**
 * GET /api/connect/gmail (presenter session or admin header; 401 otherwise). One Google
 * sign-in covers Gmail and Calendar. `configured` is false when GOOGLE_CLIENT_ID /
 * GOOGLE_CLIENT_SECRET are unset: /connect then hides the button and /start + /callback answer
 * 404. `lastImport` (Gmail) and `calendarImport` are null until that import ran (and after a
 * reset). No token is ever stored, so there is nothing to disconnect.
 */
export const GmailStatusResponseSchema = z.object({
  configured: z.boolean(),
  lastImport: GmailImportSchema.nullable(),
  calendarImport: CalendarImportSchema.nullable(),
});
export type GmailStatusResponse = z.infer<typeof GmailStatusResponseSchema>;

/** Gmail import caps: newest messages read, parallel metadata requests, overall time. */
export const GMAIL_MAX_MESSAGES = 500;
export const GMAIL_CONCURRENCY = 10;
export const GMAIL_IMPORT_BUDGET_MS = 20_000;
/** Calendar import: past window, event cap (singleEvents expands repeats), time cap. */
export const CALENDAR_LOOKBACK_DAYS = 365;
export const CALENDAR_MAX_EVENTS = 2500;
export const CALENDAR_IMPORT_BUDGET_MS = 15_000;

// ================================================================ live events

/**
 * Payload per event type: the ONE definition the senders (emitEvent callers), the SSE route
 * and the reducer share. Self-contained: folding a run's events from check.created onward
 * into `null` rebuilds the full board (replay, and the server's snapshot). No tokens, ever.
 */
export const EVENT_PAYLOAD_SCHEMAS = {
  /** Board skeleton: check, target and the whole map. Resets the board. */
  "check.created": z.object({ check: CheckInfoSchema, target: TargetBrandSchema, graph: GraphSchema }),
  /** Stage change (finding_insiders -> waiting_for_answers -> writing_brief -> done | failed). */
  "check.status": z.object({ status: CheckStatusSchema, stage: CheckStageSchema }),
  /** One insider with evidence chips (upsert by id). */
  "insider.found": z.object({ insider: InsiderSchema }),
  /** One selected route (upsert by id). */
  "route.ranked": z.object({ route: RouteSchema }),
  /** The mutual tapped forward; deadlineAt is the (possibly reset) deadline, usually null. */
  "route.forwarded": z.object({ routeId: Id, deadlineAt: IsoTime.nullable() }),
  /** The route got its answer (again yes|no): live from the insider, or the scripted late answer. */
  "route.answered": z.object({ routeId: Id, answer: AnswerSchema }),
  /** Timed out, or answered "unsure" (answer included then). */
  "route.stalled": z.object({ routeId: Id, reason: StallReasonSchema, answer: AnswerSchema.nullable() }),
  /** The stalled route is closed and the next-ranked route starts (newRoute.replacesRouteId = routeId). */
  "route.rerouted": z.object({ routeId: Id, newRoute: RouteSchema }),
  /** An answer not tied to this check's routes (reserved; the demo script does not use it). */
  "answer.added": z.object({ answer: AnswerSchema }),
  /** Drafted intro request for a route (emitted with the brief). */
  "intro.drafted": z.object({ routeId: Id, intro: IntroSchema }),
  /** One grounded brief line (upsert by id). */
  "brief.item": z.object({ item: BriefItemSchema }),
  /** Brief complete. `dropped`: the removed lines (absent in runs recorded before Block 3). */
  "brief.ready": z.object({
    itemCount: z.number().int().nonnegative(),
    droppedCount: z.number().int().nonnegative(),
    dropped: z.array(DroppedBriefLineSchema).max(12).optional(),
  }),
  /** A new offer was pasted: clears the previous flags. */
  "offer.submitted": z.object({ offerText: z.string().min(1).max(FIELD_CAPS.offerText) }),
  /** One checked offer claim (upsert by id). */
  "offer.flag": z.object({ flag: OfferFlagSchema }),
  /** One "what the AI did" step (upsert by step.id). */
  "ai.step": z.object({ step: AiStepSchema }),
  /**
   * F14: a shared_buyers tie was added or changed by a buyer upload (upsert graph.links by
   * link.id). `label` is the plain line for the map, e.g. "You and Ravi share 18 buyers".
   */
  "tie.added": z.object({
    link: GraphLinkSchema,
    change: z.enum(["added", "updated"]),
    sharedCount: z.number().int().positive(),
    label: z.string().min(1).max(120),
  }),
  /**
   * F14: a shared_buyers tie that a buyer upload created was removed because a later upload
   * shares fewer than SHARED_BUYERS_MIN buyers with that creator (remove graph.links by id).
   * No count and no name: below the minimum nothing is counted individually.
   */
  "tie.removed": z.object({ linkId: Id }),
  /**
   * A person on this board changed their display name (a judge joined or re-joined after the
   * check started, or the presenter overrode a seat). The reducer swaps the name everywhere
   * the snapshot holds it: map node, insider, route names and hops, answer author/via.
   * Names only; never a token.
   */
  "person.renamed": z.object({ creatorId: Id, name: Name.max(JOIN_NAME_MAX) }),
} as const satisfies Record<EventType, z.ZodType>;

export type EventPayloads = { [K in EventType]: z.infer<(typeof EVENT_PAYLOAD_SCHEMAS)[K]> };
export type EventPayload<K extends EventType> = EventPayloads[K];

/** One stored/streamed event for a check. `id` is the SSE id / Last-Event-ID cursor. */
export type BoardEvent = {
  [K in EventType]: { id: number; checkId: string; ts: string; type: K; payload: EventPayloads[K] };
}[EventType];
export type BoardEventOf<K extends EventType> = Extract<BoardEvent, { type: K }>;

function eventSchema<K extends EventType>(type: K) {
  return z.object({
    id: z.number().int().positive(),
    checkId: Id,
    ts: IsoTime,
    type: z.literal(type),
    payload: EVENT_PAYLOAD_SCHEMAS[type],
  });
}

const EVENT_SCHEMAS = EVENT_TYPES.map((t) => eventSchema(t));

// zod cannot infer a discriminated union from a mapped tuple; the type is asserted, and
// contracts.test.ts round-trips every event type to keep the two in step.
export const BoardEventSchema = z.discriminatedUnion(
  "type",
  EVENT_SCHEMAS as unknown as [ReturnType<typeof eventSchema>, ...ReturnType<typeof eventSchema>[]],
) as unknown as z.ZodType<BoardEvent>;

/** Parse one SSE `data:` JSON string. Returns null for malformed or unknown events (ignore them). */
export function parseBoardEvent(data: string): BoardEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  const r = BoardEventSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** Validate a payload before emitting (server side): `emitEvent(db, { type, payload: eventPayload(type, p) })`. */
export function eventPayload<K extends EventType>(type: K, payload: EventPayloads[K]): EventPayloads[K] {
  return EVENT_PAYLOAD_SCHEMAS[type].parse(payload) as EventPayloads[K];
}
