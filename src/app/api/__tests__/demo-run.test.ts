// The full scripted demo, end to end through the route handlers with fake timers and the
// real scheduler interval: join -> create -> forward -> answer -> stall/reroute (t0+100 s)
// -> late answer (t0+110 s) -> brief (settle 4 s). The SSE stream is open the whole time;
// folding what it delivered must equal GET /api/checks/[id] at the end.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyEvents } from "@/lib/api/board-reducer";
import { BoardSnapshotSchema, parseBoardEvent, type BoardEvent, type BoardSnapshot, type JoinResponse } from "@/lib/api/contracts";
import { listCitableIdsForCheck } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { getBus } from "@/lib/events/bus";
import { settleBriefs } from "@/lib/server/brief";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { GET as stream } from "../checks/[id]/stream/route";
import { GET as mutualPage } from "../f/[token]/route";
import { GET as insiderPage } from "../a/[token]/route";
import { POST as forward } from "../routes/[token]/forward/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as join } from "../join/route";
import { GET as joinStatus } from "../join/[token]/route";
import { GET as briefGet } from "../brief/[id]/route";
import { allTokens, presenter, body, ctx, getReq, postReq, REHEARSED_TAPS, setupApiTest, type TestEnv } from "./helpers";

// Route handlers call next/server connection(), which needs a Next request scope.
vi.mock("next/server", () => ({ connection: async () => {} }));

const T0 = new Date("2026-12-06T15:00:50.000Z");
let env: TestEnv;

beforeEach(() => {
  vi.useFakeTimers({ now: T0 });
  env = setupApiTest({ SCHEDULER_TICK_MS: "1000", DEMO_REROUTE_GAP_MS: "2500" });
});

afterEach(async () => {
  await env.restore();
  vi.useRealTimers();
});

describe("scripted demo run", () => {
  it("drives the whole DEMO_TIMING script and the snapshot equals the streamed events", async () => {
    const { db } = env;

    // Judges join before the check exists: the waiting room says not ready.
    const ja = await body<JoinResponse>(await join(postReq("/api/join", { slot: "A", name: "Sam" })));
    const jb = await body<JoinResponse>(await join(postReq("/api/join", { slot: "B", name: "Priya" })));
    expect(ja.url).toBe(`/f/${ja.token}`);
    expect(jb.url).toBe(`/a/${jb.token}`);
    expect((await body<{ ready: boolean }>(await joinStatus(getReq(""), ctx({ token: ja.token })))).ready).toBe(false);
    expect(await body(await mutualPage(getReq(""), ctx({ token: ja.token })))).toEqual({ state: "waiting", you: { name: "Sam" } });

    // t0: create the check.
    const created = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
    expect(created.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(created);

    // Open the board stream for the whole run.
    const abort = new AbortController();
    const sse = await stream(getReq(`/api/checks/${checkId}/stream`, {}, abort.signal), ctx({ id: checkId }));
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    const reader = sse.body!.getReader();
    const dec = new TextDecoder();
    let raw = "";
    let streamDone = false;
    const pump = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        raw += dec.decode(value);
      }
      streamDone = true;
    })();

    // Judge A's ask is ready; the page is open with an intro and a reason.
    expect((await body<{ ready: boolean }>(await joinStatus(getReq(""), ctx({ token: ja.token })))).ready).toBe(true);
    const fPage = await body<{ state: string; you: { name: string }; insider: { name: string }; why: string; intro: { body: string } }>(
      await mutualPage(getReq(""), ctx({ token: ja.token })),
    );
    expect(fPage).toMatchObject({ state: "open", you: { name: "Sam" }, insider: { name: "Priya" } });
    expect(fPage.why).toContain("Lumen Skincare");
    expect(fPage.intro.body.length).toBeGreaterThan(0);

    // ~0:55 Judge A forwards; ~1:20 Judge B answers with the rehearsed taps.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await body(await forward(postReq("", {}), ctx({ token: ja.token })))).toEqual({ status: "forwarded" });
    expect((await body<{ ready: boolean }>(await joinStatus(getReq(""), ctx({ token: jb.token })))).ready).toBe(true);
    const aPage = await body<{ state: string; questions: unknown[]; mutual: { name: string } }>(await insiderPage(getReq(""), ctx({ token: jb.token })));
    expect(aPage).toMatchObject({ state: "open", mutual: { name: "Sam" } });
    expect(aPage.questions.length).toBeGreaterThanOrEqual(4);
    await vi.advanceTimersByTimeAsync(25_000);
    const ans = await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb.token }));
    expect(await body(ans)).toEqual({ answerId: "ans_judgeB", status: "answered" });

    // Nothing stalls before t0 + 100 s (Judge routes never have a deadline).
    await vi.advanceTimersByTimeAsync(68_000); // t0 + 98 s
    expect(db.prepare("SELECT count(*) AS n FROM events WHERE type = 'route.stalled'").get()).toEqual({ n: 0 });

    // t0 + 100 s: Noor stalls; the board shows "Stalled" for DEMO_REROUTE_GAP_MS (2.5 s).
    await vi.advanceTimersByTimeAsync(3_000); // t0 + 101 s
    const beat = db.prepare("SELECT type, ts FROM events WHERE check_id = ? AND type IN ('route.stalled','route.rerouted') ORDER BY id").all(checkId);
    expect(beat).toEqual([{ type: "route.stalled", ts: new Date(T0.getTime() + 100_000).toISOString() }]);

    // t0 + 102.5 s: Dev (via Owen) takes over; Mira is skipped (Judge A is busy).
    await vi.advanceTimersByTimeAsync(2_000); // t0 + 103 s
    const rrTs = db.prepare("SELECT ts FROM events WHERE check_id = ? AND type = 'route.rerouted'").pluck().get(checkId);
    expect(rrTs).toBe(new Date(T0.getTime() + 102_500).toISOString());
    const stalled = db.prepare("SELECT payload_json FROM events WHERE check_id = ? AND type = 'route.rerouted'").all(checkId) as { payload_json: string }[];
    expect(stalled).toHaveLength(1);
    const rerouted = JSON.parse(stalled[0].payload_json) as { newRoute: { insiderId: string; mutualId: string; rank: number; deadlineAt: string | null } };
    expect(rerouted.newRoute).toMatchObject({ insiderId: "cr_04", mutualId: "cr_08", rank: 4, deadlineAt: null });

    // t0 + 110 s: the late "97 days" answer arrives on Tessa's route.
    await vi.advanceTimersByTimeAsync(9_000); // t0 + 112 s
    const late = db.prepare("SELECT payload_json FROM events WHERE check_id = ? AND type = 'route.answered' ORDER BY id DESC LIMIT 1").get(checkId) as { payload_json: string };
    expect(JSON.parse(late.payload_json)).toMatchObject({ answer: { id: "ans_seed_late", insiderId: SEED_IDS.insiderLate, live: false, daysToPay: 97 } });
    expect(db.prepare("SELECT count(*) AS n FROM events WHERE type = 'brief.ready'").get()).toEqual({ n: 0 });

    // Settle 4 s after both gates: the brief builds.
    await vi.advanceTimersByTimeAsync(4_000);
    await settleBriefs();
    await vi.advanceTimersByTimeAsync(1_000);

    const snapRes = await getCheck(getReq(""), ctx({ id: checkId }));
    const snap = BoardSnapshotSchema.parse(await snapRes.json()) as BoardSnapshot;
    expect(snap.check).toMatchObject({ status: "complete", stage: "done" });
    expect(snap.brief.ready).toBe(true);
    expect(snap.brief.items.length).toBeGreaterThan(0);
    const byInsider = Object.fromEntries(snap.routes.map((r) => [r.insiderId, r.status]));
    expect(byInsider).toEqual({ [SEED_IDS.judgeB]: "answered", cr_01: "rerouted", [SEED_IDS.insiderLate]: "answered", cr_04: "pending" });
    expect(snap.routes.find((r) => r.insiderId === SEED_IDS.judgeB)?.intro).not.toBeNull();
    expect(snap.answers.map((a) => a.id)).toEqual(["ans_judgeB", "ans_seed_late"]);

    // Every brief item is grounded in this check's citable ids.
    const citable = listCitableIdsForCheck(db, checkId);
    for (const item of snap.brief.items) {
      expect(item.citations.length).toBeGreaterThan(0);
      for (const c of item.citations) expect(citable.has(c.id)).toBe(true);
    }
    const page = await body<{ brief: { ready: boolean; items: { id: string }[] } }>(await briefGet(getReq(""), ctx({ id: checkId })));
    expect(page.brief.ready).toBe(true);
    expect(page.brief.items.map((i) => i.id)).toEqual(snap.brief.items.map((i) => i.id));

    // Stage sequence matches the spec.
    const stages = (db.prepare("SELECT payload_json FROM events WHERE check_id = ? AND type = 'check.status' ORDER BY id").all(checkId) as { payload_json: string }[]).map(
      (r) => (JSON.parse(r.payload_json) as { stage: string }).stage,
    );
    expect(stages).toEqual(["waiting_for_answers", "writing_brief", "done"]);
    const tail = (db.prepare("SELECT type FROM events WHERE check_id = ? ORDER BY id DESC LIMIT 4").all(checkId) as { type: string }[]).map((r) => r.type).reverse();
    expect(tail.slice(-3)).toEqual(["intro.drafted", "brief.ready", "check.status"]);

    // The stream delivered every event; folding them gives exactly the snapshot.
    abort.abort();
    await pump;
    expect(streamDone).toBe(true);
    const streamed: BoardEvent[] = raw
      .split("\n\n")
      .map((b) => b.match(/^data: (.*)$/m)?.[1])
      .filter((d): d is string => Boolean(d))
      .map((d) => parseBoardEvent(d))
      .filter((e): e is BoardEvent => e !== null);
    const total = (db.prepare("SELECT count(*) AS n FROM events WHERE check_id = ?").get(checkId) as { n: number }).n;
    expect(streamed).toHaveLength(total);
    expect(applyEvents(null, streamed)).toEqual(snap);
    expect(getBus().listenerCount(`check:${checkId}`)).toBe(0);

    // No token ever appears in an event or a snapshot.
    const everything = JSON.stringify(db.prepare("SELECT payload_json FROM events").all()) + JSON.stringify(snap) + raw;
    for (const t of allTokens(db)) expect(everything).not.toContain(t);
  }, 60_000); // full scripted run; CI runners are slower than local
});
