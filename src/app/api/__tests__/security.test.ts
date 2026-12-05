// Security-gate regressions (Block 2): presenter session, active-check pinning, join takeover,
// rate limits, SSE connection cap, body cap and content-type.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_BODY_BYTES, MAX_CHECKS_PER_PROCESS, SSE_MAX_PER_CHECK, type ApiError } from "@/lib/api/contracts";
import { DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { listRoutesForCheck } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { acquireSseSlot, openSseCount } from "@/lib/events/sse";
import { createCheckWithRoutes } from "@/lib/server/checks";
import { createSessionValue, SESSION_TTL_MS, verifySessionValue } from "@/lib/server/session";
import { POST as createCheck } from "../checks/route";
import { GET as stream } from "../checks/[id]/stream/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { GET as insiderPage } from "../a/[token]/route";
import { POST as forward } from "../routes/[token]/forward/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as join } from "../join/route";
import { GET as joinStatus } from "../join/[token]/route";
import { POST as session } from "../admin/session/route";
import { POST as adminReset } from "../admin/reset/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

const LUMEN = { brand: "Lumen Skincare", goal: "paid reel deal" };

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await body<ApiError>(res)).error.code).toBe(code);
}

async function presenterCookie(): Promise<string> {
  const res = await session(postReq("/api/admin/session", {}, adminHeaders));
  expect(res.status).toBe(200);
  const set = res.headers.get("set-cookie")!;
  return set.split(";")[0];
}

describe("presenter session", () => {
  it("POST /api/checks and /offer need the session cookie or the admin header", async () => {
    await expectError(await createCheck(postReq("/api/checks", LUMEN)), 401, "unauthorized");
    await expectError(await createCheck(postReq("/api/checks", LUMEN, { cookie: "witness_presenter=v1.9999999999999.abc.def" })), 401, "unauthorized");

    const cookie = await presenterCookie();
    const ok = await createCheck(postReq("/api/checks", LUMEN, { cookie }));
    expect(ok.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(ok);
    await expectError(await offer(postReq("", { offerText: "Pay a fee" }), ctx({ id: checkId })), 401, "unauthorized");
    expect((await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, { cookie }), ctx({ id: checkId }))).status).toBe(200);
  });

  it("the session route needs the admin header and sets a hardened cookie", async () => {
    await expectError(await session(postReq("/api/admin/session", {})), 401, "unauthorized");
    const res = await session(postReq("/api/admin/session", {}, adminHeaders));
    const set = res.headers.get("set-cookie")!;
    expect(set).toMatch(/^presenter_session=v2\./);
    expect(set).toContain("HttpOnly");
    expect(set).toContain("SameSite=Strict");
    expect(set).toContain("Path=/");
    expect(set).not.toContain("Secure"); // plain http in tests; https adds Secure
    const tunneled = await session(postReq("/api/admin/session", {}, { ...adminHeaders, "x-forwarded-proto": "https" }));
    expect(tunneled.headers.get("set-cookie")).toContain("Secure");
    const b = await body<{ ok: boolean; expiresAt: string }>(res);
    expect(b.ok).toBe(true);
    expect(JSON.stringify(b)).not.toContain(set.split("=")[1].split(";")[0]);
  });

  it("admin reset ends old sessions and re-issues one to the admin browser", async () => {
    const old = await presenterCookie();
    expect((await createCheck(postReq("/api/checks", LUMEN, { cookie: old }))).status).toBe(201);
    const reset = await adminReset(postReq("", {}, adminHeaders));
    expect(reset.status).toBe(200);
    const fresh = reset.headers.get("set-cookie")!;
    expect(fresh).toContain("HttpOnly");
    await expectError(await createCheck(postReq("/api/checks", LUMEN, { cookie: old })), 401, "unauthorized");
    expect((await createCheck(postReq("/api/checks", LUMEN, { cookie: fresh.split(";")[0] }))).status).toBe(201);
  });

  it("session values are signed and expire; changing ADMIN_SECRET invalidates them", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const s = createSessionValue(now)!;
    expect(verifySessionValue(s.value, now)).toBe(true);
    expect(verifySessionValue(s.value, new Date(now.getTime() + SESSION_TTL_MS + 1))).toBe(false);
    const [v, epoch, exp, nonce, mac] = s.value.split(".");
    expect(verifySessionValue(`${v}.${epoch}.${Number(exp) + 1000}.${nonce}.${mac}`, now)).toBe(false);
    expect(verifySessionValue(`${v}.${Number(epoch) + 1}.${exp}.${nonce}.${mac}`, now)).toBe(false);
    process.env.ADMIN_SECRET = "another-test-secret";
    expect(verifySessionValue(s.value, now)).toBe(false);
    process.env.ADMIN_SECRET = "";
    expect(createSessionValue(now)).toBeNull();
  });
});

describe("judge slots and the active check", () => {
  it("a second join of a taken slot gets 409 and never the token; reset frees the slot", async () => {
    const first = await body<{ token: string }>(await join(postReq("/api/join", { slot: "A", name: "Sam" })));
    const res = await join(postReq("/api/join", { slot: "A", name: "Eve" }));
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "conflict", message: "That seat is taken." } });
    expect(text).not.toContain(first.token);
    await adminReset(postReq("", {}, adminHeaders));
    expect((await join(postReq("/api/join", { slot: "A", name: "Eve" }))).status).toBe(200);
  });

  it("a presenter override rotates the token: the squatter's old link is dead on /api/a and /answer", async () => {
    const squat = await body<{ token: string }>(await join(postReq("/api/join", { slot: "B", name: "Mallory" })));
    const fresh = await body<{ token: string; name: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya" }, presenter)));
    expect(fresh.token).not.toBe(squat.token);
    await createCheck(postReq("/api/checks", LUMEN, presenter));
    await expectError(await insiderPage(getReq(""), ctx({ token: squat.token })), 404, "not_found");
    await expectError(await answer(postReq("", { rateRange: "$2,000+" }), ctx({ token: squat.token })), 404, "not_found");
    expect(await body(await insiderPage(getReq(""), ctx({ token: fresh.token })))).toMatchObject({ state: "open", you: { name: "Priya" } });
    expect((await answer(postReq("", { rateRange: "$2,000+" }), ctx({ token: fresh.token }))).status).toBe(200);
  });

  it("name is optional (defaults to Judge A/B); an old token is 404 after reset", async () => {
    const a = await body<{ name: string; token: string }>(await join(postReq("/api/join", { slot: "A" })));
    expect(a.name).toBe("Judge A");
    const b = await body<{ name: string }>(await join(postReq("/api/join", { slot: "B", name: "  " })));
    expect(b.name).toBe("Judge B");
    expect((await joinStatus(getReq(""), ctx({ token: a.token }))).status).toBe(200);
    await adminReset(postReq("", {}, adminHeaders));
    await expectError(await joinStatus(getReq(""), ctx({ token: a.token })), 404, "not_found");
  });

  it("phones follow the active check (made through the API), not just the newest row", async () => {
    const jb = await body<{ token: string }>(await join(postReq("/api/join", { slot: "B", name: "Priya" })));
    const res = await createCheck(postReq("/api/checks", LUMEN, presenter));
    const { checkId } = await body<{ checkId: string }>(res);
    const mine = listRoutesForCheck(env.db, checkId).find((r) => r.insider_id === SEED_IDS.judgeB)!;

    // A newer check that did not come through the presenter API must not capture the judges.
    createCheckWithRoutes(env.db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "rogue", now: new Date(Date.now() + 60_000) });
    expect((await body<{ ready: boolean }>(await joinStatus(getReq(""), ctx({ token: jb.token })))).ready).toBe(true);
    const page = await body<{ state: string; goal: string }>(await insiderPage(getReq(""), ctx({ token: jb.token })));
    expect(page).toMatchObject({ state: "open", goal: "paid reel deal" });
    expect(env.db.prepare("SELECT value FROM app_state WHERE key = 'active_check_id'").pluck().get()).toBe(mine.check_id);

    await adminReset(postReq("", {}, adminHeaders));
    expect(env.db.prepare("SELECT count(*) FROM app_state WHERE key <> 'session_epoch'").pluck().get()).toBe(0);
  });
});

describe("rate limits", () => {
  it("at most 3 offer checks per check -> 429", async () => {
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", LUMEN, presenter)));
    for (let i = 0; i < 3; i++) expect((await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: checkId }))).status).toBe(200);
    await expectError(await offer(postReq("", { offerText: "Offer 4" }, presenter), ctx({ id: checkId })), 429, "rate_limited");
  });

  it("an unknown brand does not use up a check slot", async () => {
    (globalThis as { __appLimits?: unknown }).__appLimits = { checks: MAX_CHECKS_PER_PROCESS - 1, offers: new Map() };
    await expectError(await createCheck(postReq("/api/checks", { brand: "Nowhere Brand Co", goal: "x" }, presenter)), 404, "not_found");
    expect((await createCheck(postReq("/api/checks", LUMEN, presenter))).status).toBe(201);
    await expectError(await createCheck(postReq("/api/checks", LUMEN, presenter)), 429, "rate_limited");
  });

  it("a hard cap on checks per process -> 429", async () => {
    (globalThis as { __appLimits?: unknown }).__appLimits = { checks: MAX_CHECKS_PER_PROCESS, offers: new Map() };
    await expectError(await createCheck(postReq("/api/checks", LUMEN, presenter)), 429, "rate_limited");
  });
});

describe("SSE connection cap", () => {
  it("returns 503 above the per-check cap and frees the slot on abort", async () => {
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", LUMEN, presenter)));
    const aborts: AbortController[] = [];
    for (let i = 0; i < SSE_MAX_PER_CHECK; i++) {
      const a = new AbortController();
      aborts.push(a);
      expect((await stream(getReq("", {}, a.signal), ctx({ id: checkId }))).status).toBe(200);
    }
    expect(openSseCount(checkId)).toBe(SSE_MAX_PER_CHECK);
    await expectError(await stream(getReq(""), ctx({ id: checkId })), 503, "unavailable");
    aborts[0].abort();
    expect(openSseCount(checkId)).toBe(SSE_MAX_PER_CHECK - 1);
    const again = new AbortController();
    aborts.push(again);
    expect((await stream(getReq("", {}, again.signal), ctx({ id: checkId }))).status).toBe(200);
    for (const a of aborts) a.abort();
    expect(openSseCount()).toBe(0);
  });

  it("presenter streams are exempt, so outsiders filling the caps cannot lock out the board", async () => {
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", LUMEN, presenter)));
    const aborts: AbortController[] = [];
    for (let i = 0; i < SSE_MAX_PER_CHECK; i++) {
      const a = new AbortController();
      aborts.push(a);
      await stream(getReq("", {}, a.signal), ctx({ id: checkId }));
    }
    await expectError(await stream(getReq(""), ctx({ id: checkId })), 503, "unavailable");
    const cookie = await presenterCookie();
    const p = new AbortController();
    aborts.push(p);
    const res = await stream(getReq("", { cookie }, p.signal), ctx({ id: checkId }));
    expect(res.status).toBe(200);
    expect(openSseCount(checkId)).toBe(SSE_MAX_PER_CHECK); // not counted against the cap
    for (const a of aborts) a.abort();
    expect(openSseCount()).toBe(0);
  });

  it("enforces the total cap across checks; release is idempotent", () => {
    const a = acquireSseSlot("c1", { total: 2, perCheck: 5 })!;
    const b = acquireSseSlot("c2", { total: 2, perCheck: 5 })!;
    expect(acquireSseSlot("c3", { total: 2, perCheck: 5 })).toBeNull();
    a();
    a();
    expect(openSseCount()).toBe(1);
    b();
    expect(openSseCount()).toBe(0);
  });
});

describe("request bodies", () => {
  it("413 when Content-Length is over the cap, before reading", async () => {
    const req = new Request("http://test.local/api/join", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) },
      body: "{}",
    });
    await expectError(await join(req), 413, "payload_too_large");
  });

  it("413 when a streamed body without Content-Length passes the cap", async () => {
    const chunk = new TextEncoder().encode("x".repeat(16 * 1024));
    let sent = 0;
    const big = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ >= 10) c.close();
        else c.enqueue(chunk);
      },
    });
    const req = new Request("http://test.local/api/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: big,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    await expectError(await join(req), 413, "payload_too_large");
    expect(sent).toBeLessThanOrEqual(6); // stopped soon after 64 KB, not at 160 KB
  });

  it("415 for a non-JSON body (cross-site simple POST); a bodyless {} is fine", async () => {
    const form = new Request("http://test.local/api/join", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ slot: "A", name: "Eve" }),
    });
    await expectError(await join(form), 415, "unsupported_media_type");
    const { checkId } = await body<{ checkId: string }>(await createCheck(postReq("/api/checks", LUMEN, presenter)));
    const route = listRoutesForCheck(env.db, checkId)[0];
    const bare = new Request("http://test.local/x", { method: "POST" });
    expect(await body(await forward(bare, ctx({ token: route.token_mutual })))).toEqual({ status: "forwarded" });
  });
});
