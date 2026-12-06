// Route-level tests: each handler called with a Request against a temp SQLite file
// (DEMO_MODE on, no API key). Covers 400/404/409 paths, SSE replay and cleanup, admin auth.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminStateResponseSchema,
  BoardSnapshotSchema,
  BriefPageSchema,
  InsiderPageSchema,
  JoinStatusResponseSchema,
  MutualPageSchema,
  OfferResponseSchema,
  type ApiError,
} from "@/lib/api/contracts";
import { getRoute, listRoutesForCheck, type RouteRow } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { getBus } from "@/lib/events/bus";
import { DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { listCitableIdsForOfferCheck } from "@/lib/server/synthesis-input";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { GET as stream } from "../checks/[id]/stream/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { GET as briefGet } from "../brief/[id]/route";
import { GET as mutualPage } from "../f/[token]/route";
import { GET as insiderPage } from "../a/[token]/route";
import { POST as forward } from "../routes/[token]/forward/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as join } from "../join/route";
import { GET as joinStatus } from "../join/[token]/route";
import { GET as adminState } from "../admin/state/route";
import { POST as adminReset } from "../admin/reset/route";
import { POST as adminReplay } from "../admin/replay/route";
import { POST as adminTrigger } from "../admin/trigger-answer/route";
import { POST as adminStall } from "../admin/stall/route";
import { POST as adminBuildBrief } from "../admin/build-brief/route";
import { POST as adminDemoMode } from "../admin/demo-mode/route";
import { adminHeaders, presenter, allTokens, body, ctx, getReq, postReq, readSse, REHEARSED_TAPS, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

const BAD_TOKEN = "AAAAAAAAAAAAAAAAAAAAAAAA";

async function newCheck(): Promise<{ checkId: string; routes: RouteRow[] }> {
  const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  return { checkId, routes: listRoutesForCheck(env.db, checkId) };
}

const by = (routes: RouteRow[], insider: string) => routes.find((r) => r.insider_id === insider)!;

async function expectError(res: Response, status: number, code: string, field?: string) {
  expect(res.status).toBe(status);
  const b = await body<ApiError>(res);
  expect(b.error.code).toBe(code);
  if (field) expect(b.error.field).toBe(field);
}

// ---------------------------------------------------------------- POST /api/checks

describe("POST /api/checks", () => {
  it("creates a check, routes with DEMO_TIMING deadlines, and the board skeleton events", async () => {
    const { checkId, routes } = await newCheck();
    expect(routes.map((r) => r.insider_id)).toEqual([SEED_IDS.judgeB, "cr_01", SEED_IDS.insiderLate]);
    const created = Date.parse(env.db.prepare("SELECT created_at FROM checks WHERE id = ?").pluck().get(checkId) as string);
    expect(by(routes, SEED_IDS.judgeB).deadline_at).toBeNull();
    expect(Date.parse(by(routes, "cr_01").deadline_at!)).toBe(created + 100_000);
    expect(by(routes, SEED_IDS.insiderLate).deadline_at).toBeNull();
    const types = env.db.prepare("SELECT type FROM events WHERE check_id = ? ORDER BY id").pluck().all(checkId);
    expect(types).toEqual([
      "check.created",
      "ai.step",
      "ai.step",
      "insider.found",
      "insider.found",
      "insider.found",
      "route.ranked",
      "route.ranked",
      "route.ranked",
      "check.status",
    ]);
  });

  it("accepts a domain", async () => {
    const res = await createCheck(postReq("/api/checks", { brand: "lumenskincare.example", goal: "paid reel deal" }, presenter));
    expect(res.status).toBe(201);
  });

  it("400 on missing goal, non-JSON and over-long input; 404 on an unknown brand", async () => {
    await expectError(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare" }, presenter)), 400, "invalid_input", "goal");
    await expectError(await createCheck(postReq("/api/checks", "{not json", presenter)), 400, "invalid_input");
    await expectError(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "x".repeat(5000) }, presenter)), 400, "field_too_long", "goal");
    await expectError(await createCheck(postReq("/api/checks", { brand: "Nowhere Brand Co", goal: "paid reel deal" }, presenter)), 404, "not_found");
  });
});

// ---------------------------------------------------------------- GET /api/checks/[id]

describe("GET /api/checks/[id]", () => {
  it("returns a valid snapshot without tokens; 404 for unknown and the seeded background check", async () => {
    const { checkId } = await newCheck();
    const res = await getCheck(getReq(""), ctx({ id: checkId }));
    expect(res.status).toBe(200);
    const snap = BoardSnapshotSchema.parse(await res.json());
    expect(snap.routes).toHaveLength(3);
    expect(snap.check.stage).toBe("waiting_for_answers");
    expect(snap.graph.nodes.length).toBeGreaterThan(40);
    expect(snap.graph.highlight.nodeIds).toContain(SEED_IDS.judgeA);
    const text = JSON.stringify(snap);
    for (const t of allTokens(env.db)) expect(text).not.toContain(t);
    await expectError(await getCheck(getReq(""), ctx({ id: "chk_nope" })), 404, "not_found");
    await expectError(await getCheck(getReq(""), ctx({ id: SEED_IDS.backgroundCheck })), 404, "not_found");
  });
});

// ---------------------------------------------------------------- SSE

describe("GET /api/checks/[id]/stream", () => {
  it("replays from Last-Event-ID, then streams live events for this check only, and cleans up on abort", async () => {
    const { checkId, routes } = await newCheck();
    const other = await newCheck();
    const ids = env.db.prepare("SELECT id FROM events WHERE check_id = ? ORDER BY id").pluck().all(checkId) as number[];
    const abort = new AbortController();
    const res = await stream(getReq("", { "Last-Event-ID": String(ids[4]) }, abort.signal), ctx({ id: checkId }));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("cache-control")).toContain("no-transform");
    expect(getBus().listenerCount(`check:${checkId}`)).toBe(1);

    const first = await readSse(res, (ev) => ev.length >= ids.length - 5);
    expect(first.events.map((e) => e.id)).toEqual(ids.slice(5));
    expect(first.raw.startsWith("retry: 3000")).toBe(true);

    // A live event for another check is not delivered; one for this check is.
    await forward(postReq("", {}), ctx({ token: by(other.routes, SEED_IDS.judgeB).token_mutual }));
    await forward(postReq("", {}), ctx({ token: by(routes, SEED_IDS.judgeB).token_mutual }));
    const live = await readSse(res, (ev) => ev.some((e) => e.type === "route.forwarded"));
    const fwd = live.events.filter((e) => e.type === "route.forwarded");
    expect(fwd).toHaveLength(1);
    expect((fwd[0].data as { checkId: string }).checkId).toBe(checkId);

    abort.abort();
    expect(getBus().listenerCount(`check:${checkId}`)).toBe(0);
  });

  it("?after works for a fresh EventSource; bad cursor -> 400; unknown check -> 404", async () => {
    const { checkId } = await newCheck();
    const ids = env.db.prepare("SELECT id FROM events WHERE check_id = ? ORDER BY id").pluck().all(checkId) as number[];
    const abort = new AbortController();
    const res = await stream(getReq(`/api/checks/${checkId}/stream?after=${ids[6]}`, {}, abort.signal), ctx({ id: checkId }));
    const got = await readSse(res, (ev) => ev.length >= 1);
    expect(got.events.map((e) => e.id)).toEqual([ids[7]]);
    abort.abort();
    await expectError(await stream(getReq(`/api/checks/${checkId}/stream?after=abc`), ctx({ id: checkId })), 400, "invalid_input", "after");
    await expectError(await stream(getReq(""), ctx({ id: "chk_nope" })), 404, "not_found");
  });

  it("sends heartbeats", async () => {
    process.env.SSE_HEARTBEAT_MS = "20";
    const { checkId } = await newCheck();
    const abort = new AbortController();
    const res = await stream(getReq("", {}, abort.signal), ctx({ id: checkId }));
    const got = await readSse(res, (_ev, raw) => raw.includes(": ping"));
    expect(got.raw).toContain(": ping\n\n");
    abort.abort();
  });
});

// ---------------------------------------------------------------- forward + answer

describe("POST /api/routes/[token]/forward", () => {
  it("forwards once, is idempotent, rejects extra keys, 404 on bad token, 409 when closed", async () => {
    const { routes } = await newCheck();
    const jb = by(routes, SEED_IDS.judgeB);
    expect(await body(await forward(postReq("", {}), ctx({ token: jb.token_mutual })))).toEqual({ status: "forwarded" });
    expect(await body(await forward(postReq(""), ctx({ token: jb.token_mutual })))).toEqual({ status: "forwarded" });
    expect(env.db.prepare("SELECT count(*) FROM events WHERE type = 'route.forwarded'").pluck().get()).toBe(1);
    await expectError(await forward(postReq("", { extra: 1 }), ctx({ token: jb.token_mutual })), 400, "invalid_input");
    await expectError(await forward(postReq("", {}), ctx({ token: BAD_TOKEN })), 404, "not_found");
    // An insider token is not a mutual token.
    await expectError(await forward(postReq("", {}), ctx({ token: jb.token_insider })), 404, "not_found");

    const noor = by(routes, "cr_01");
    await adminStall(postReq("/api/admin/stall", { checkId: noor.check_id }, adminHeaders));
    await expectError(await forward(postReq("", {}), ctx({ token: noor.token_mutual })), 409, "conflict");
  });
});

describe("POST /api/routes/[token]/answer", () => {
  it("stores labels verbatim, rejects a double answer with 409, validates input", async () => {
    const { routes } = await newCheck();
    const jb = by(routes, SEED_IDS.judgeB);
    await expectError(await answer(postReq("", { rateRange: "$2,000+", again: "maybe" }), ctx({ token: jb.token_insider })), 400, "invalid_input", "again");
    await expectError(await answer(postReq("", { again: "yes" }), ctx({ token: jb.token_insider })), 400, "invalid_input", "rateRange");
    await expectError(await answer(postReq("", { rateRange: "$2,000+", note: "n".repeat(5000) }), ctx({ token: jb.token_insider })), 400, "field_too_long", "note");
    await expectError(await answer(postReq("", { again: "yes" }), ctx({ token: BAD_TOKEN })), 404, "not_found"); // token before body
    await expectError(await answer(postReq("", REHEARSED_TAPS), ctx({ token: BAD_TOKEN })), 404, "not_found");
    await expectError(await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb.token_mutual })), 404, "not_found");

    const res = await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb.token_insider }));
    expect(await body(res)).toEqual({ answerId: "ans_judgeB", status: "answered" });
    const row = env.db.prepare("SELECT * FROM answers WHERE id = 'ans_judgeB'").get() as Record<string, unknown>;
    expect(row).toMatchObject({ rate_range: "$1,500-$2,000", days_to_pay_label: "46-75 days (net-60)", days_to_pay: 60, contact: "Dana, brand partnerships", again: "yes" });
    await expectError(await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb.token_insider })), 409, "conflict");
  });

  it("again 'unsure' stalls the route and starts the next-ranked one", async () => {
    const { checkId, routes } = await newCheck();
    const tessa = by(routes, SEED_IDS.insiderLate);
    const res = await answer(postReq("", { rateRange: "Under $500", again: "unsure" }), ctx({ token: tessa.token_insider }));
    expect(await body(res)).toMatchObject({ status: "rerouted" });
    const stalled = JSON.parse(env.db.prepare("SELECT payload_json FROM events WHERE type = 'route.stalled'").pluck().get() as string);
    expect(stalled).toMatchObject({ routeId: tessa.id, reason: "unsure", answer: { again: "unsure", live: true } });
    expect(listRoutesForCheck(env.db, checkId)).toHaveLength(4);
  });

  it("one tap: the rate alone answers the route; `again` is stored as null and left out of the event", async () => {
    const { checkId, routes } = await newCheck();
    const jb = by(routes, SEED_IDS.judgeB);
    const res = await answer(postReq("", { rateRange: "$1,500-$2,000" }), ctx({ token: jb.token_insider }));
    expect(await body(res)).toEqual({ answerId: "ans_judgeB", status: "answered" });
    expect(env.db.prepare("SELECT again FROM answers WHERE id = 'ans_judgeB'").pluck().get()).toBeNull();
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    const a = snap.answers.find((x) => x.id === "ans_judgeB")!;
    expect(a.rateRange).toBe("$1,500-$2,000");
    expect("again" in a).toBe(false);
    expect(snap.routes.find((r) => r.insiderId === SEED_IDS.judgeB)!.status).toBe("answered");
  });
});

// ---------------------------------------------------------------- phone pages + join

describe("phone pages and join", () => {
  it("a brand check whose goal talks about signing still sends kind brand to /f and /a", async () => {
    const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "signing a 3-month deal, signed with them before" }, presenter));
    expect(res.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(res);
    const jb = by(listRoutesForCheck(env.db, checkId), SEED_IDS.judgeB);
    const f = MutualPageSchema.parse(await body(await mutualPage(getReq(""), ctx({ token: jb.token_mutual }))));
    const a = InsiderPageSchema.parse(await body(await insiderPage(getReq(""), ctx({ token: jb.token_insider }))));
    if (f.state === "waiting" || a.state === "waiting") throw new Error("expected ready pages");
    expect(f.brand.kind).toBe("brand");
    expect(a.brand.kind).toBe("brand");
  });

  it("GET /api/f and /api/a with route tokens; wrong role or bad token -> 404", async () => {
    const { routes } = await newCheck();
    const jb = by(routes, SEED_IDS.judgeB);
    const f = MutualPageSchema.parse(await body(await mutualPage(getReq(""), ctx({ token: jb.token_mutual }))));
    expect(f).toMatchObject({ state: "open", you: { name: "Judge A" }, insider: { name: "Judge B" }, brand: { name: "Lumen Skincare", kind: "brand" } });
    const a = InsiderPageSchema.parse(await body(await insiderPage(getReq(""), ctx({ token: jb.token_insider }))));
    expect(a).toMatchObject({ state: "open", mutual: { name: "Judge A" }, brand: { name: "Lumen Skincare", kind: "brand" } });
    await expectError(await mutualPage(getReq(""), ctx({ token: jb.token_insider })), 404, "not_found");
    await expectError(await insiderPage(getReq(""), ctx({ token: BAD_TOKEN })), 404, "not_found");
    await expectError(await insiderPage(getReq(""), ctx({ token: "bad token!" })), 404, "not_found");
  });

  it("POST /api/join assigns a token, first claim wins, override rotates it, caps the name; status flips to ready", async () => {
    await expectError(await join(postReq("/api/join", { slot: "C", name: "Sam" })), 400, "invalid_input", "slot");
    await expectError(await join(postReq("/api/join", { slot: "A", name: "x".repeat(41) })), 400, "field_too_long", "name");
    const first = await body<{ token: string; url: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya" })));
    expect(first.token).toMatch(/^[A-Za-z0-9_-]{22,64}$/);
    // First claim wins: a second join gets 409 with no token and no rename.
    const second = await join(postReq("/api/join", { slot: "B", name: "Mallory" }));
    expect(second.status).toBe(409);
    const secondText = await second.text();
    expect(secondText).toContain("That seat is taken.");
    expect(secondText).not.toContain(first.token);
    expect(env.db.prepare("SELECT name FROM creators WHERE id = ?").pluck().get(SEED_IDS.judgeB)).toBe("Priya");
    // The presenter can override (rename, new link).
    const again = await body<{ token: string; name: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya K" }, presenter)));
    expect(again.name).toBe("Priya K");
    expect(again.token).not.toBe(first.token);
    const tok = again.token;

    const before = JoinStatusResponseSchema.parse(await body(await joinStatus(getReq(""), ctx({ token: tok }))));
    expect(before).toMatchObject({ slot: "B", ready: false, url: `/a/${tok}` });
    expect(await body(await insiderPage(getReq(""), ctx({ token: tok })))).toEqual({ state: "waiting", you: { name: "Priya K" } });
    // A judge B token is not a mutual link.
    await expectError(await mutualPage(getReq(""), ctx({ token: tok })), 404, "not_found");

    await newCheck();
    expect((await body<{ ready: boolean }>(await joinStatus(getReq(""), ctx({ token: tok })))).ready).toBe(true);
    await expectError(await joinStatus(getReq(""), ctx({ token: BAD_TOKEN })), 404, "not_found");
  });

  it("POST /api/join rejects a name that belongs to someone else (name masking needs one person per name)", async () => {
    for (const [slot, name] of [["B", "Judge A"], ["A", " judge b "], ["A", "Maya Lindqvist"], ["B", "NOOR HADDAD"], ["A", "Riley Moreau"]] as const) {
      const res = await join(postReq("/api/join", { slot, name }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: "invalid_input", message: "Please use a different name.", field: "name" } });
    }
    // Rejected joins claim nothing.
    expect(env.db.prepare("SELECT COUNT(*) FROM creators WHERE token IS NOT NULL").pluck().get()).toBe(0);
    // The slot's own default name is fine (blank name on /join sends "Judge A").
    expect((await body<{ name: string }>(await join(postReq("/api/join", { slot: "A", name: "Judge A" })))).name).toBe("Judge A");
    // A name another judge just took is taken too.
    await body(await join(postReq("/api/join", { slot: "B", name: "Sam" }, presenter)));
    await expectError(await join(postReq("/api/join", { slot: "A", name: "sam" }, presenter)), 400, "invalid_input", "name");
  });
});

describe("judges join after the check started (runbook recovery: tunnel restart, re-scan)", () => {
  it("person.renamed puts the new names on the snapshot, the answer and /api/brief", async () => {
    const { checkId } = await newCheck();
    const ja = await body<{ token: string }>(await join(postReq("/api/join", { slot: "A", name: "Sam" })));
    const jb = await body<{ token: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya" })));
    // A presenter override with the same name changes nothing on the board.
    await join(postReq("/api/join", { slot: "B", name: "Priya" }, presenter));
    const jb2 = await body<{ token: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya" }, presenter)));

    const renames = env.db
      .prepare("SELECT check_id AS checkId, payload_json AS p FROM events WHERE type = 'person.renamed' ORDER BY id")
      .all() as { checkId: string; p: string }[];
    expect(renames.map((r) => [r.checkId, JSON.parse(r.p)])).toEqual([
      [checkId, { creatorId: SEED_IDS.judgeA, name: "Sam" }],
      [checkId, { creatorId: SEED_IDS.judgeB, name: "Priya" }],
    ]);

    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    const r = snap.routes.find((x) => x.insiderId === SEED_IDS.judgeB)!;
    expect(r).toMatchObject({ mutualName: "Sam", insiderName: "Priya" });
    expect(r.hops.map((h) => h.name).slice(1)).toEqual(["Sam", "Priya"]);
    expect(snap.graph.nodes.find((n) => n.id === SEED_IDS.judgeA)?.name).toBe("Sam");
    expect(snap.insiders.find((i) => i.id === SEED_IDS.judgeB)?.name).toBe("Priya");
    expect(JSON.stringify(snap)).not.toMatch(/Judge [AB]/);

    // The late joiners' links work, and the answer carries the current names.
    expect((await forward(postReq("", {}), ctx({ token: ja.token }))).status).toBe(200);
    expect((await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb2.token }))).status).toBe(200);
    expect(jb2.token).not.toBe(jb.token);
    const built = await adminBuildBrief(postReq("", { checkId }, adminHeaders));
    expect(built.status).toBe(200);
    const after = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(after.answers.find((a) => a.insiderId === SEED_IDS.judgeB)).toMatchObject({ insiderName: "Priya", viaName: "Sam" });
    const page = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(page.intro).toMatchObject({ mutualName: "Sam", insiderName: "Priya" });

    // Names only: no token rides on any event.
    const everything = JSON.stringify(env.db.prepare("SELECT payload_json FROM events").all());
    for (const t of allTokens(env.db)) expect(everything).not.toContain(t);
  });
});

// ---------------------------------------------------------------- offer + brief page

describe("offer and brief page", () => {
  it("POST /api/checks/[id]/offer returns grounded flags and emits them", async () => {
    const { checkId } = await newCheck();
    await expectError(await offer(postReq("", { offerText: "" }, presenter), ctx({ id: checkId })), 400, "invalid_input", "offerText");
    await expectError(await offer(postReq("", { offerText: "x".repeat(5000) }, presenter), ctx({ id: checkId })), 400, "field_too_long", "offerText");
    await expectError(await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: "chk_nope" })), 404, "not_found");
    const res = await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: checkId }));
    expect(res.status).toBe(200);
    const { flags } = OfferResponseSchema.parse(await res.json());
    expect(flags.length).toBeGreaterThan(0);
    const citable = listCitableIdsForOfferCheck(env.db, checkId);
    for (const f of flags) {
      for (const c of f.citations) expect(citable.has(c.id)).toBe(true);
      if (f.status !== "unverified") expect(f.citations.length).toBeGreaterThan(0);
    }
    expect(flags.some((f) => f.status === "contradicted")).toBe(true);
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(snap.offerFlags.map((f) => f.id)).toEqual(flags.map((f) => f.id));
    expect(snap.check.offerText).toBe(DEMO_OFFER_TEXT);
  });

  it("GET /api/brief/[id]: not ready before the brief, grounded items after; legacy uncited rows are hidden", async () => {
    const { checkId } = await newCheck();
    await expectError(await briefGet(getReq(""), ctx({ id: "chk_nope" })), 404, "not_found");
    const before = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(before.brief).toEqual({ ready: false, items: [], droppedCount: 0, dropped: [] });

    const built = await adminBuildBrief(postReq("", { checkId }, adminHeaders));
    expect(built.status).toBe(200);
    // A legacy row citing nothing real (bypassing the write path) never shows.
    env.db.prepare("INSERT INTO brief_items (id, check_id, kind, text, citations_json) VALUES ('bi_legacy', ?, 'opener', 'legacy', '[\"ev_gone\"]')").run(checkId);
    const page = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(page.brief.ready).toBe(true);
    expect(page.brief.items.length).toBeGreaterThan(0);
    expect(page.brief.items.map((i) => i.id)).not.toContain("bi_legacy");
    expect(page.intro).toMatchObject({ mutualName: "Judge A", insiderName: "Judge B" });
  });
});

// ---------------------------------------------------------------- admin

describe("admin", () => {
  it("every admin route rejects a missing or wrong secret, and all of them when ADMIN_SECRET is unset", async () => {
    const calls = [
      () => adminState(getReq("/api/admin/state", {})),
      () => adminReset(postReq("", {})),
      () => adminReplay(postReq("", { checkId: "x" })),
      () => adminTrigger(postReq("", { checkId: "x" })),
      () => adminStall(postReq("", { checkId: "x" })),
      () => adminBuildBrief(postReq("", { checkId: "x" })),
      () => adminDemoMode(postReq("", { on: true })),
    ];
    for (const c of calls) await expectError(await c(), 401, "unauthorized");
    await expectError(await adminState(getReq("", { "x-admin-secret": "wrong" })), 401, "unauthorized");
    process.env.ADMIN_SECRET = "";
    await expectError(await adminState(getReq("", { "x-admin-secret": "" })), 401, "unauthorized");
    await expectError(await adminState(getReq("", adminHeaders)), 401, "unauthorized");
  });

  it("state, trigger-answer (judge_b + late), stall, build-brief, reset", async () => {
    const empty = AdminStateResponseSchema.parse(await body(await adminState(getReq("", adminHeaders))));
    expect(empty).toMatchObject({ demoMode: true, latestCheckId: null });

    const { checkId } = await newCheck();
    const st = AdminStateResponseSchema.parse(await body(await adminState(getReq("", adminHeaders))));
    expect(st.latestCheckId).toBe(checkId);
    expect(st.timers.map((t) => [t.timer, t.done])).toEqual([
      ["stall", false],
      ["late_answer", false],
      ["judge_b_answer", false],
      ["brief", false],
    ]);
    expect(st.timers[0].dueAt).not.toBeNull();

    await expectError(await adminTrigger(postReq("", { checkId: "chk_nope" }, adminHeaders)), 404, "not_found");
    expect(await body(await adminTrigger(postReq("", { checkId }, adminHeaders)))).toMatchObject({ answerId: "ans_judgeB" });
    await expectError(await adminTrigger(postReq("", { checkId }, adminHeaders)), 409, "conflict");
    expect(await body(await adminTrigger(postReq("", { checkId, who: "late" }, adminHeaders)))).toMatchObject({ answerId: "ans_seed_late" });
    await expectError(await adminTrigger(postReq("", { checkId, who: "late" }, adminHeaders)), 409, "conflict");

    const stall = await body<{ routeId: string; nextRouteId: string }>(await adminStall(postReq("", { checkId }, adminHeaders)));
    expect(getRoute(env.db, stall.routeId)?.insider_id).toBe("cr_01");
    expect(getRoute(env.db, stall.nextRouteId)?.insider_id).toBe("cr_04");
    await expectError(await adminStall(postReq("", { checkId, routeId: stall.routeId }, adminHeaders)), 409, "conflict");

    const st2 = AdminStateResponseSchema.parse(await body(await adminState(getReq("", adminHeaders))));
    expect(st2.timers.filter((t) => t.timer !== "brief").every((t) => t.done)).toBe(true);
    expect(st2.timers.find((t) => t.timer === "brief")?.dueAt).not.toBeNull();

    const built = await body<{ itemCount: number }>(await adminBuildBrief(postReq("", { checkId }, adminHeaders)));
    expect(built.itemCount).toBeGreaterThan(0);
    await expectError(await adminBuildBrief(postReq("", { checkId }, adminHeaders)), 409, "conflict");

    expect(await body(await adminReset(postReq("", {}, adminHeaders)))).toEqual({ ok: true });
    expect((await body<{ latestCheckId: string | null }>(await adminState(getReq("", adminHeaders)))).latestCheckId).toBeNull();
  });

  it("a failed brief marks the check failed with a plain message; build-brief retries it", async () => {
    const { checkId } = await newCheck();
    // Live mode with no key: every LLM call fails with a config error.
    expect(await body(await adminDemoMode(postReq("", { on: false }, adminHeaders)))).toEqual({ on: false });
    const failed = await adminBuildBrief(postReq("", { checkId }, adminHeaders));
    await expectError(failed.clone(), 503, "llm_unavailable");
    const msg = (await body<ApiError>(failed)).error.message;
    expect(msg).not.toMatch(/OPENROUTER|key|stack/i);
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(snap.check).toMatchObject({ status: "failed", stage: "failed" });

    await adminDemoMode(postReq("", { on: true }, adminHeaders));
    const ok = await adminBuildBrief(postReq("", { checkId }, adminHeaders));
    expect(ok.status).toBe(200);
    const after = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(after.check).toMatchObject({ status: "complete", stage: "done" });
    expect(after.brief.ready).toBe(true);
  });

  it("replay copies a run under a new id and re-emits its events", async () => {
    const { checkId } = await newCheck();
    await expectError(await adminReplay(postReq("", { checkId, speed: 100 }, adminHeaders)), 400, "invalid_input", "speed");
    await expectError(await adminReplay(postReq("", { checkId: "chk_nope" }, adminHeaders)), 404, "not_found");
    const res = await body<{ checkId: string; eventCount: number; durationMs: number }>(await adminReplay(postReq("", { checkId, speed: 20 }, adminHeaders)));
    expect(res.checkId).not.toBe(checkId);
    expect(res.eventCount).toBe(10); // 8 skeleton events + 2 ai.step (parse, match)
    await new Promise((r) => setTimeout(r, res.durationMs + 50));
    const orig = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    const copy = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: res.checkId }))));
    expect(copy.check.id).toBe(res.checkId);
    expect(copy.routes).toEqual(orig.routes);
    expect(copy.insiders).toEqual(orig.insiders);
  });
});
