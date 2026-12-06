/**
 * Development-only stand-ins for the API, built on src/lib/api/demo-fixture.ts.
 * Active only when NEXT_PUBLIC_USE_FIXTURE=1 (see ./api.ts). Never used in production.
 *
 * Board ids: any id loads the demo check. "demo-end" (or ?fixture=end) starts with the
 * finished board; any other id starts right after check.created and the fixture stream
 * plays the rest of DEMO_EVENTS with compressed timing.
 * Phone tokens: a token starting with "wait" returns the waiting state.
 * AI sources: the fixture's AI steps are "cached"; add ?aiSource=demo (every model step a
 * demo template) or ?aiSource=demo-brief (only the brief fell back) to see the "(demo)" tags.
 */
import { applyEvents } from "@/lib/api/board-reducer";
import type {
  AdminStateResponse,
  AnswerRequest,
  BoardEvent,
  BoardSnapshot,
  BriefPage,
  ConnectResponse,
  GmailStatusResponse,
  CreateCheckRequest,
  InsiderPage,
  JoinRequest,
  JoinResponse,
  JoinStatusResponse,
  MutualPage,
  OfferResponse,
} from "@/lib/api/contracts";
import { DEMO_TIMING } from "@/lib/api/contracts";
import {
  DEMO_ADMIN_STATE,
  DEMO_CHECK_ID,
  DEMO_EVENTS,
  DEMO_INSIDER_PAGE,
  DEMO_MUTUAL_PAGE,
} from "@/lib/api/demo-fixture";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type FixtureAiSource = "demo" | "demo-brief" | null;

/** Rewrite the fixture's ai.step sources (code steps stay code). Pure; unit-tested. */
export function withAiSource(events: readonly BoardEvent[], mode: FixtureAiSource): BoardEvent[] {
  if (!mode) return [...events];
  return events.map((e) => {
    if (e.type !== "ai.step") return e;
    const step = e.payload.step;
    if (step.source === "code") return e;
    if (mode === "demo-brief" && step.step !== "synthesizeBrief") return e;
    return { ...e, payload: { ...e.payload, step: { ...step, source: "demo" } } } as BoardEvent;
  });
}

function aiSourceParam(): FixtureAiSource {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("aiSource");
  return v === "demo" || v === "demo-brief" ? v : null;
}

/** DEMO_EVENTS as this page should play them (see ?aiSource above). */
function events(): BoardEvent[] {
  return withAiSource(DEMO_EVENTS, aiSourceParam());
}

export const FIXTURE_END_ID = "demo-end";

/** Number of events folded into the first snapshot (check.created only, unless "end"). */
export function fixtureStartCount(id: string): number {
  return id === FIXTURE_END_ID ? DEMO_EVENTS.length : 1;
}

export async function createCheck(_body: CreateCheckRequest) {
  void _body;
  await wait(600);
  return { checkId: DEMO_CHECK_ID };
}

export async function getCheck(id: string): Promise<BoardSnapshot> {
  await wait(200);
  const snap = applyEvents(null, events().slice(0, fixtureStartCount(id)));
  if (!snap) throw new Error("fixture: empty board");
  return snap;
}

/**
 * Events after `afterId`, each with the delay (ms) to wait before it. Gaps compressed to 0.25-2.5 s;
 * a reroute waits the server's DEMO_REROUTE_GAP_MS after its stall, like the real demo.
 */
export function fixtureTimeline(afterId: number): { delay: number; event: BoardEvent }[] {
  const out: { delay: number; event: BoardEvent }[] = [];
  const all = events();
  let prev = all.find((e) => e.id === afterId)?.ts ?? all[0].ts;
  for (const e of all) {
    if (e.id <= afterId) continue;
    const gap = (Date.parse(e.ts) - Date.parse(prev)) / 6;
    const delay = e.type === "route.rerouted" ? DEMO_TIMING.rerouteGap.defaultMs : Math.max(250, Math.min(2500, gap));
    out.push({ delay, event: e });
    prev = e.ts;
  }
  return out;
}

export async function submitOffer(_id: string, _offerText: string): Promise<OfferResponse> {
  void _id;
  void _offerText;
  await wait(900);
  const flags = DEMO_EVENTS.flatMap((e) => (e.type === "offer.flag" ? [e.payload.flag] : []));
  return { flags };
}

export async function getBrief(id: string): Promise<BriefPage> {
  await wait(200);
  const s = applyEvents(null, DEMO_EVENTS);
  if (!s) throw new Error("fixture: empty board");
  const r = s.routes.find((x) => x.intro);
  return {
    checkId: id,
    brand: { name: s.target.name, kind: s.target.kind },
    goal: s.check.goal,
    requesterName: s.check.requester.name,
    createdAt: s.check.createdAt,
    brief: s.brief,
    offerFlags: s.offerFlags,
    intro: r?.intro && r.mutualName ? { mutualName: r.mutualName, insiderName: r.insiderName, ...r.intro } : null,
  };
}

let forwarded = false;
let answered = false;

export async function getMutualPage(token: string): Promise<MutualPage> {
  await wait(250);
  if (token.startsWith("wait")) return { state: "waiting", you: { name: "Judge A" } };
  return { ...DEMO_MUTUAL_PAGE, ...(forwarded && DEMO_MUTUAL_PAGE.state !== "waiting" ? { state: "forwarded" as const } : {}) } as MutualPage;
}

export async function forwardRoute() {
  await wait(500);
  forwarded = true;
  return { status: "forwarded" as const };
}

export async function getInsiderPage(token: string): Promise<InsiderPage> {
  await wait(250);
  if (token.startsWith("wait")) return { state: "waiting", you: { name: "Judge B" } };
  return { ...DEMO_INSIDER_PAGE, ...(answered && DEMO_INSIDER_PAGE.state !== "waiting" ? { state: "answered" as const } : {}) } as InsiderPage;
}

export async function answerRoute(_body: AnswerRequest) {
  void _body;
  await wait(600);
  answered = true;
  return { answerId: "ans_judgeB", status: "answered" as const };
}

const FIXTURE_TOKENS = { A: "FIXTUREjudgeAtoken0000_A", B: "FIXTUREjudgeBtoken0000_B" } as const;
const joinedAt: Record<string, number> = {};

export async function joinSlot(body: JoinRequest): Promise<JoinResponse> {
  await wait(400);
  const token = FIXTURE_TOKENS[body.slot];
  joinedAt[token] = Date.now();
  return { slot: body.slot, name: body.name || `Judge ${body.slot}`, token, url: `/${body.slot === "A" ? "f" : "a"}/${token}` };
}

export async function getJoinStatus(token: string): Promise<JoinStatusResponse> {
  await wait(150);
  const slot = token === FIXTURE_TOKENS.B ? "B" : "A";
  // The ask becomes ready ~5 s after joining, like a presenter starting the check.
  const ready = Date.now() - (joinedAt[token] ?? 0) > 5000;
  return { slot, name: `Judge ${slot}`, url: `/${slot === "A" ? "f" : "a"}/${token}`, ready };
}

let demoMode = DEMO_ADMIN_STATE.demoMode;

export async function adminState(): Promise<AdminStateResponse> {
  await wait(150);
  return { ...DEMO_ADMIN_STATE, demoMode };
}
export async function ok() {
  await wait(300);
  return { ok: true as const };
}
export async function adminReplay(checkId: string) {
  await wait(300);
  return { checkId, eventCount: DEMO_EVENTS.length, durationMs: 153_000 };
}
export async function adminGoldenSave(checkId: string) {
  await wait(300);
  return { checkId, eventCount: DEMO_EVENTS.length, durationMs: 153_000, savedAt: new Date().toISOString() };
}
export async function adminTrigger(who: "judge_b" | "late") {
  await wait(300);
  return who === "late" ? { routeId: "rt_demo_tessa", answerId: "ans_seed_late" } : { routeId: "rt_demo_judgeb", answerId: "ans_judgeB" };
}
export async function adminStall() {
  await wait(300);
  return { routeId: "rt_demo_noor", nextRouteId: null, rerouteAt: new Date(Date.now() + DEMO_TIMING.rerouteGap.defaultMs).toISOString() };
}
export async function adminBuildBrief() {
  await wait(300);
  return { itemCount: 3, droppedCount: 1 };
}
export async function adminDemoMode(on: boolean) {
  await wait(200);
  demoMode = on;
  return { on };
}

/** F14 /connect: the sample list's result (counts only, invented names from the seed). */
export async function connectBuyers(): Promise<ConnectResponse> {
  await wait(600);
  return {
    rows: 58,
    uniqueEmails: 54,
    duplicates: 3,
    invalid: 1,
    truncated: false,
    matches: [
      { creatorId: "cr_18", name: "Ravi Menon", sharedCount: 15, tie: "added", tieId: "tie_you_cr_18", weight: 0.75 },
      { creatorId: "cr_05", name: "Maya Lindqvist", sharedCount: 14, tie: "kept", tieId: "tie_you_cr_05", weight: 0.72 },
    ],
    belowThreshold: 3,
    newTies: 1,
    updatedTies: 0,
    removedTies: 0,
  };
}

/** F14 /connect: the active check the new tie appears on. */
export async function connectActive(): Promise<string | null> {
  await wait(150);
  return DEMO_CHECK_ID;
}

/** F13 /connect: Gmail is not set up in fixture mode (the button stays hidden). */
export async function gmailStatus(): Promise<GmailStatusResponse> {
  await wait(100);
  return { configured: false, lastImport: null, calendarImport: null };
}
