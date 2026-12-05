// Golden run: save a rehearsed check's events to a file, reset (drops the events table),
// then replay the file into a fresh check. Also the admin stall response with a reroute gap.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminGoldenSaveResponseSchema, AdminReplayResponseSchema, AdminStallResponseSchema, BoardSnapshotSchema, type BoardSnapshot } from "@/lib/api/contracts";
import { getActiveCheckId, getCreator } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { goldenPath } from "@/lib/server/golden";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as join } from "../join/route";
import { POST as adminReset } from "../admin/reset/route";
import { POST as adminReplay } from "../admin/replay/route";
import { POST as adminStall } from "../admin/stall/route";
import { POST as goldenSave } from "../admin/golden/save/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, REHEARSED_TAPS, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
afterEach(async () => {
  await env.restore();
});

async function newCheck(): Promise<string> {
  const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
  expect(res.status).toBe(201);
  return (await body<{ checkId: string }>(res)).checkId;
}

async function snapshot(id: string): Promise<BoardSnapshot> {
  const res = await getCheck(getReq(""), ctx({ id }));
  expect(res.status).toBe(200);
  return BoardSnapshotSchema.parse(await res.json());
}

async function expectCode(res: Response, status: number, code: string, field?: string) {
  expect(res.status).toBe(status);
  const b = await body<{ error: { code: string; field?: string } }>(res);
  expect(b.error.code).toBe(code);
  if (field) expect(b.error.field).toBe(field);
}

describe("golden run", () => {
  beforeEach(() => {
    env = setupApiTest();
  });

  it("validates input, requires the admin secret, 404s with nothing to save or replay", async () => {
    await expectCode(await goldenSave(postReq("", { checkId: "chk_x" })), 401, "unauthorized");
    await expectCode(await adminReplay(postReq("", { source: "golden" })), 401, "unauthorized");
    await expectCode(await goldenSave(postReq("", {}, adminHeaders)), 400, "invalid_input", "checkId");
    await expectCode(await adminReplay(postReq("", { source: "check" }, adminHeaders)), 400, "invalid_input", "checkId");
    await expectCode(await adminReplay(postReq("", { source: "tape" }, adminHeaders)), 400, "invalid_input", "source");
    await expectCode(await goldenSave(postReq("", { checkId: "chk_nope" }, adminHeaders)), 404, "not_found");
    await expectCode(await adminReplay(postReq("", { source: "golden" }, adminHeaders)), 404, "not_found");
    expect(fs.existsSync(goldenPath())).toBe(false);
  });

  it("save -> reset -> replay golden rebuilds the run in a fresh check without touching judge seats", async () => {
    const original = await newCheck();
    const jb = env.db.prepare("SELECT token_insider FROM routes WHERE check_id = ? AND insider_id = ?").pluck().get(original, SEED_IDS.judgeB) as string;
    expect((await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb }))).status).toBe(200);
    const before = await snapshot(original);
    const total = env.db.prepare("SELECT count(*) FROM events WHERE check_id = ?").pluck().get(original) as number;

    const saved = AdminGoldenSaveResponseSchema.parse(await body(await goldenSave(postReq("", { checkId: original }, adminHeaders))));
    expect(saved).toMatchObject({ checkId: original, eventCount: total });
    expect(fs.existsSync(goldenPath())).toBe(true);
    // No token rides along in the file.
    const text = fs.readFileSync(goldenPath(), "utf8");
    expect(text).not.toContain(jb);

    // Reset drops the events table; the golden file survives.
    expect((await adminReset(postReq("", {}, adminHeaders))).status).toBe(200);
    expect(env.db.prepare("SELECT count(*) FROM events").pluck().get()).toBe(0);
    expect(fs.readFileSync(goldenPath(), "utf8")).toBe(text);

    // Judges re-join after the reset; replay must not touch their seats or the active check.
    expect((await join(postReq("/api/join", { slot: "A", name: "Sam" }))).status).toBe(200);
    const seatA = getCreator(env.db, SEED_IDS.judgeA)?.token;
    expect(seatA).toBeTruthy();
    const active = getActiveCheckId(env.db);

    const res = AdminReplayResponseSchema.parse(await body(await adminReplay(postReq("", { source: "golden", speed: 20 }, adminHeaders))));
    expect(res.checkId).not.toBe(original);
    expect(res.eventCount).toBe(total);
    await new Promise((r) => setTimeout(r, res.durationMs + 50));

    const copy = await snapshot(res.checkId);
    expect(copy.check.id).toBe(res.checkId);
    // Same run; only event-time fields (answeredAt, createdAt) move to replay time.
    const shape = (x: BoardSnapshot) => ({
      routes: x.routes.map((r) => ({ id: r.id, status: r.status, insiderId: r.insiderId, answered: r.answeredAt !== null })),
      answers: x.answers.map((a) => ({ id: a.id, routeId: a.routeId, again: a.again, rateRange: a.rateRange })),
    });
    expect(shape(copy)).toEqual(shape(before));
    expect(copy.routes.find((r) => r.insiderId === SEED_IDS.judgeB)?.status).toBe("answered");
    expect(copy.insiders).toEqual(before.insiders);
    expect(getCreator(env.db, SEED_IDS.judgeA)?.token).toBe(seatA);
    expect(getActiveCheckId(env.db)).toBe(active);
    // A replayed check has no routes rows, so no tokens or timers.
    expect(env.db.prepare("SELECT count(*) FROM routes WHERE check_id = ?").pluck().get(res.checkId)).toBe(0);

    // The plain check replay still works (and is unaffected by the golden source).
    const again = AdminReplayResponseSchema.parse(await body(await adminReplay(postReq("", { checkId: res.checkId, speed: 20 }, adminHeaders))));
    expect(again.checkId).not.toBe(res.checkId);
  });

  it("a damaged golden file is a 409 with a plain message", async () => {
    fs.mkdirSync(path.dirname(goldenPath()), { recursive: true });
    fs.writeFileSync(goldenPath(), "{not json", "utf8");
    await expectCode(await adminReplay(postReq("", { source: "golden" }, adminHeaders)), 409, "conflict");
    fs.writeFileSync(goldenPath(), JSON.stringify({ version: 1, events: [] }), "utf8");
    await expectCode(await adminReplay(postReq("", { source: "golden" }, adminHeaders)), 409, "conflict");
  });
});

describe("admin stall with DEMO_REROUTE_GAP_MS", () => {
  beforeEach(() => {
    env = setupApiTest({ DEMO_REROUTE_GAP_MS: "60" });
  });

  it("returns rerouteAt, emits route.stalled first, then route.rerouted after the gap", async () => {
    const checkId = await newCheck();
    const t = Date.now();
    const res = AdminStallResponseSchema.parse(await body(await adminStall(postReq("", { checkId }, adminHeaders))));
    expect(res.nextRouteId).toBeNull();
    expect(Date.parse(res.rerouteAt!)).toBeGreaterThanOrEqual(t + 60);
    const types = () =>
      env.db.prepare("SELECT type FROM events WHERE check_id = ? AND type IN ('route.stalled','route.rerouted') ORDER BY id").pluck().all(checkId);
    expect(types()).toEqual(["route.stalled"]);
    await new Promise((r) => setTimeout(r, 200));
    expect(types()).toEqual(["route.stalled", "route.rerouted"]);
    const [s, rr] = env.db
      .prepare("SELECT ts FROM events WHERE check_id = ? AND type IN ('route.stalled','route.rerouted') ORDER BY id")
      .pluck()
      .all(checkId) as string[];
    expect(Date.parse(rr) - Date.parse(s)).toBeGreaterThanOrEqual(60);
    const snap = await snapshot(checkId);
    expect(snap.routes.find((r) => r.id === res.routeId)?.status).toBe("rerouted");
  });
});
