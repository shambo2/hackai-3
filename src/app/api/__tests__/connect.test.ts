// Route-level tests for F14: POST /api/connect/csv and /api/connect/sample.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, CONNECT_CSV_MAX_BYTES, ConnectActiveResponseSchema, ConnectResponseSchema, type ApiError, type ConnectResponse } from "@/lib/api/contracts";
import { listRoutesForCheck } from "@/lib/db";
import { buildSeedBuyerLists, emailAt } from "@/lib/db/seed-customers";
import { MIN_LIST_FOR_MATCHES } from "@/lib/api/contracts";
import { buildSeedData, SEED_IDS } from "@/lib/db/seed-data";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { GET as stream } from "../checks/[id]/stream/route";
import { POST as adminStall } from "../admin/stall/route";
import { POST as connectCsv } from "../connect/csv/route";
import { POST as connectSample } from "../connect/sample/route";
import { GET as connectActive } from "../connect/active/route";
import { POST as adminReset } from "../admin/reset/route";
import { BUYER_UPLOADS_PER_PROCESS } from "@/lib/server/limits";
import { adminHeaders, body, ctx, getReq, postReq, presenter, readSse, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const SALT = "route-test-salt-not-a-real-secret";
const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../../public/sample-buyers.csv"), "utf8");
const RAVI_TIE = "tie_sb_cr_18_cr_you";

let env: TestEnv;
afterEach(async () => {
  await env.restore();
});

async function expectError(res: Response, status: number, code: string, field?: string) {
  expect(res.status).toBe(status);
  const b = await body<ApiError>(res);
  expect(b.error.code).toBe(code);
  if (field) expect(b.error.field).toBe(field);
}

/** Every TEXT value in the DB. */
function dbText(): string {
  const tables = (env.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => JSON.stringify(env.db.prepare(`SELECT * FROM "${t}"`).all())).join("\n");
}

const uploadedEmails = () => (SAMPLE.match(/[\w.+-]+@[\w.-]+/g) ?? []).map((e) => e.toLowerCase());

describe("with EMAIL_HASH_SALT", () => {
  beforeEach(() => {
    env = setupApiTest({ EMAIL_HASH_SALT: SALT });
  });

  it("presenter gate: 401 without a session or admin header, for both routes", async () => {
    await expectError(await connectCsv(postReq("/api/connect/csv", { csvText: SAMPLE })), 401, "unauthorized");
    await expectError(await connectSample(postReq("/api/connect/sample", {})), 401, "unauthorized");
    await expectError(await connectSample(postReq("/api/connect/sample", {}, { "x-admin-secret": "wrong-secret" })), 401, "unauthorized");
    expect(env.db.prepare("SELECT COUNT(*) n FROM ties WHERE id = ?").get(RAVI_TIE)).toEqual({ n: 0 });
  });

  it("POST /api/connect/csv hashes, matches and returns counts only", async () => {
    const res = await connectCsv(postReq("/api/connect/csv", { csvText: SAMPLE }, presenter));
    expect(res.status).toBe(200);
    const text = await res.text();
    const r = ConnectResponseSchema.parse(JSON.parse(text));
    expect(r).toMatchObject({ rows: 58, uniqueEmails: 54, duplicates: 2, invalid: 2, truncated: false, newTies: 1, updatedTies: 0, belowThreshold: 0 });
    expect(r.matches[0]).toEqual({ creatorId: "cr_18", name: "Ravi Menon", sharedCount: 15, tie: "added", tieId: RAVI_TIE, weight: 0.75 });
    expect(text).not.toContain("@");
  });

  it("POST /api/connect/sample loads the committed file; a second run is idempotent", async () => {
    const a = await body<ConnectResponse>(await connectSample(postReq("/api/connect/sample", undefined, presenter)));
    expect(a).toMatchObject({ newTies: 1, updatedTies: 0 });
    const b = await body<ConnectResponse>(await connectSample(postReq("/api/connect/sample", {}, presenter)));
    expect(b).toMatchObject({ newTies: 0, updatedTies: 0 });
    expect(b.matches.map((m) => [m.creatorId, m.sharedCount, m.tie])).toEqual([
      ["cr_18", 15, "unchanged"],
      ["cr_05", 14, "unchanged"],
    ]);
    expect(env.db.prepare("SELECT COUNT(*) n FROM ties WHERE id = ?").get(RAVI_TIE)).toEqual({ n: 1 });
  });

  it("stores no raw email in the DB, events or logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const check = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter)));
      expect((await connectCsv(postReq("/api/connect/csv", { csvText: SAMPLE }, presenter))).status).toBe(200);
      await connectCsv(postReq("/api/connect/csv", { csvText: "Name\nno emails\n" }, presenter));
      const all = dbText();
      const seeded = [...buildSeedBuyerLists(buildSeedData()).byCreator.values()].flat();
      for (const e of [...uploadedEmails(), ...seeded]) expect(all.includes(e), e).toBe(false);
      expect(all).not.toContain(SALT);
      const events = JSON.stringify(env.db.prepare("SELECT * FROM events WHERE check_id = ?").all(check.checkId));
      expect(events).toContain("tie.added");
      expect(events).not.toMatch(/@\w+\.example/);
      const logged = spies.flatMap((s) => s.mock.calls).map((c) => JSON.stringify(c)).join("\n");
      expect(logged).not.toMatch(/@\w+\.example/);
      expect(logged).not.toContain(SALT);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });

  it("emits tie.added on the active check: live over SSE and folded into the snapshot", async () => {
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter)));
    const before = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(before.graph.links.some((l) => l.id === RAVI_TIE)).toBe(false);

    const abort = new AbortController();
    const res = await stream(getReq(`?after=${before.lastEventId}`, {}, abort.signal), ctx({ id: checkId }));
    await connectSample(postReq("/api/connect/sample", {}, presenter));
    const got = await readSse(res, (ev) => ev.some((e) => e.type === "tie.added"));
    abort.abort();
    const ev = got.events.find((e) => e.type === "tie.added")!.data as { payload: Record<string, unknown> };
    expect(ev.payload).toEqual({
      link: { id: RAVI_TIE, source: "cr_18", target: "cr_you", kind: "tie", tieType: "shared_buyers", weight: 0.75 },
      change: "added",
      sharedCount: 15,
      label: "You and Ravi Menon share 15 buyers",
    });

    const after = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(after.graph.links.find((l) => l.id === RAVI_TIE)).toMatchObject({ tieType: "shared_buyers", weight: 0.75 });
  });

  it("a later list sharing 1 buyer with Ravi removes the upload-made tie (tie.removed, gone from the board); seeded ties stay", async () => {
    const seededTies = () => JSON.stringify(env.db.prepare("SELECT * FROM ties WHERE substr(id, 1, 7) <> 'tie_sb_' ORDER BY id").all());
    const seeded = seededTies();
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter)));
    await connectSample(postReq("/api/connect/sample", {}, presenter));
    const mid = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(mid.graph.links.some((l) => l.id === RAVI_TIE)).toBe(true);

    const oneOfRavis = buildSeedBuyerLists(buildSeedData()).own.get("cr_18")![0];
    const r = ConnectResponseSchema.parse(await body(await connectCsv(postReq("/api/connect/csv", { csvText: `email\n${[oneOfRavis, ...Array.from({ length: MIN_LIST_FOR_MATCHES - 1 }, (_, k) => emailAt(9000 + k))].join("\n")}\n` }, presenter))));
    expect(r).toMatchObject({ matches: [], newTies: 0, updatedTies: 0, removedTies: 1, belowThreshold: 1 });
    expect(JSON.stringify(r)).not.toContain("cr_18");
    expect(env.db.prepare("SELECT COUNT(*) n FROM ties WHERE id = ?").get(RAVI_TIE)).toEqual({ n: 0 });
    expect(seededTies()).toBe(seeded);

    const types = (env.db.prepare("SELECT type, payload_json FROM events WHERE check_id = ? ORDER BY id").all(checkId) as { type: string; payload_json: string }[]);
    const removed = types.filter((e) => e.type === "tie.removed");
    expect(removed.map((e) => JSON.parse(e.payload_json))).toEqual([{ linkId: RAVI_TIE }]);
    const after = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(after.graph.links.some((l) => l.id === RAVI_TIE)).toBe(false);
    expect(after.graph.links.length).toBe(mid.graph.links.length - 1);
  });

  it("a check created after the upload has the tie in its map, and the reroute to Dev runs over it", async () => {
    await connectSample(postReq("/api/connect/sample", {}, presenter));
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter)));
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
    expect(snap.graph.links.some((l) => l.id === RAVI_TIE)).toBe(true);
    // Same three asks as without the upload.
    expect(snap.routes.map((r) => r.hops.map((h) => h.id).join(">"))).toEqual([
      "cr_you>cr_judge_a>cr_judge_b",
      "cr_you>cr_05>cr_01",
      "cr_you>cr_06>cr_02",
    ]);
    const stall = await adminStall(postReq("/api/admin/stall", { checkId }, adminHeaders));
    expect(stall.status).toBe(200);
    const next = listRoutesForCheck(env.db, checkId).find((r) => r.insider_id === "cr_04")!;
    expect(JSON.parse(next.path_json)).toEqual([SEED_IDS.requester, "cr_18", "cr_04"]);
  });

  it("400 without an email column, 400 on a bad body, 415 on a non-JSON body", async () => {
    await expectError(await connectCsv(postReq("/api/connect/csv", { csvText: "Name,Total\nA,5\n" }, presenter)), 400, "invalid_input", "csvText");
    await expectError(await connectCsv(postReq("/api/connect/csv", { csvText: "" }, presenter)), 400, "invalid_input", "csvText");
    await expectError(await connectCsv(postReq("/api/connect/csv", {}, presenter)), 400, "invalid_input", "csvText");
    await expectError(await connectSample(postReq("/api/connect/sample", { csvText: "x" }, presenter)), 400, "invalid_input");
    await expectError(
      await connectCsv(postReq("/api/connect/csv", "email\na@b.example", { ...presenter, "content-type": "text/csv" })),
      415,
      "unsupported_media_type",
    );
  });

  it("raises the body cap for this route only (above 64 KB ok, above CONNECT_CSV_MAX_BYTES 413)", async () => {
    const rows = Array.from({ length: 3000 }, (_, i) => `Buyer Number ${i},buyer.number${i}@bulk.example,Product`).join("\n");
    const big = `Name,Email,Product\n${rows}\n`;
    expect(big.length).toBeGreaterThan(64 * 1024);
    const ok = await body<ConnectResponse>(await connectCsv(postReq("/api/connect/csv", { csvText: big }, presenter)));
    expect(ok).toMatchObject({ rows: 3000, uniqueEmails: 3000, truncated: false });
    await expectError(await connectCsv(postReq("/api/connect/csv", { csvText: "x".repeat(CONNECT_CSV_MAX_BYTES + 10) }, presenter)), 413, "payload_too_large");
    // The sample route keeps the normal 64 KB cap.
    await expectError(await connectSample(postReq("/api/connect/sample", { pad: "x".repeat(70 * 1024) }, presenter)), 413, "payload_too_large");
  });
});

describe("GET /api/connect/active", () => {
  beforeEach(() => {
    env = setupApiTest({ EMAIL_HASH_SALT: SALT });
  });

  it("401 without a presenter session or admin header", async () => {
    await expectError(await connectActive(getReq("/api/connect/active")), 401, "unauthorized");
  });

  it("null when there is no active check, then the active check id, then null after reset", async () => {
    expect(ConnectActiveResponseSchema.parse(await body(await connectActive(getReq("/api/connect/active", presenter))))).toEqual({ checkId: null });
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter)));
    expect(await body(await connectActive(getReq("/api/connect/active", presenter)))).toEqual({ checkId });
    expect((await adminReset(postReq("/api/admin/reset", {}, adminHeaders))).status).toBe(200);
    expect(await body(await connectActive(getReq("/api/connect/active", adminHeaders)))).toEqual({ checkId: null });
  });
});

describe("admin reset clears the buyer-upload cap", () => {
  beforeEach(() => {
    env = setupApiTest({ EMAIL_HASH_SALT: SALT });
  });

  it("429 after BUYER_UPLOADS_PER_PROCESS uploads; reset makes uploads work again", async () => {
    for (let i = 0; i < BUYER_UPLOADS_PER_PROCESS; i++) {
      expect((await connectCsv(postReq("/api/connect/csv", { csvText: "email\na@mail.example\n" }, presenter))).status).toBe(200);
    }
    const limited = await connectSample(postReq("/api/connect/sample", {}, presenter));
    expect(limited.status).toBe(429);
    expect((await body<ApiError>(limited)).error.message).toBe("Too many uploads. Reset the demo in /admin to continue.");
    expect((await adminReset(postReq("/api/admin/reset", {}, adminHeaders))).status).toBe(200);
    expect((await connectSample(postReq("/api/connect/sample", {}, adminHeaders))).status).toBe(200);
  });
});

describe("without EMAIL_HASH_SALT", () => {
  beforeEach(() => {
    env = setupApiTest();
  });

  it("503 unavailable on both routes; nothing stored", async () => {
    await expectError(await connectCsv(postReq("/api/connect/csv", { csvText: SAMPLE }, presenter)), 503, "unavailable");
    await expectError(await connectSample(postReq("/api/connect/sample", {}, presenter)), 503, "unavailable");
    expect(env.db.prepare("SELECT COUNT(*) n FROM customers").get()).toEqual({ n: 0 });
    expect(env.db.prepare("SELECT COUNT(*) n FROM ties WHERE id = ?").get(RAVI_TIE)).toEqual({ n: 0 });
  });

  it("a salt shorter than 16 characters counts as unset", async () => {
    process.env.EMAIL_HASH_SALT = "too-short";
    await expectError(await connectSample(postReq("/api/connect/sample", {}, presenter)), 503, "unavailable");
  });

  it("the presenter gate still comes first", async () => {
    await expectError(await connectSample(postReq("/api/connect/sample", {})), 401, "unauthorized");
  });
});
