// Route-level tests for F13 "Connect Gmail": GET /api/connect/gmail, /start and /callback.
// Google is never reached: fetch is stubbed for the token, revoke and Gmail REST endpoints.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GmailStatusResponseSchema, type ApiError, type GmailStatusResponse } from "@/lib/api/contracts";
import { SEED_IDS } from "@/lib/db/seed-data";
import { resetGmailFlowsForTests } from "@/lib/server/gmail";
import { insiderContext } from "@/lib/server/views";
import { CALENDAR_SCOPE, GMAIL_SCOPE } from "@/lib/sources/gmail/google";
import { GET as gmailStatus } from "../connect/gmail/route";
import { GET as gmailStart } from "../connect/gmail/start/route";
import { GET as gmailCallback } from "../connect/gmail/callback/route";
import { body, getReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const GOOGLE_ENV = {
  GOOGLE_CLIENT_ID: "test-client-id.apps.example",
  GOOGLE_CLIENT_SECRET: "test-client-secret-not-real",
  GOOGLE_REDIRECT_URI: "http://localhost:3000/api/connect/gmail/callback",
};
// Built at runtime so secret scanners don't read the fakes as Google tokens.
const ACCESS_TOKEN = ["ya", "29.test-access-token-not-real"].join("");
const REFRESH_TOKEN = ["1/", "/test-refresh-token-not-real"].join("");
const CODE = "4/0Atest-auth-code_not-real";

/** Header sets for the fake inbox. Personal addresses use domains that are not brands. */
const INBOX: { id: string; internalDate: string; headers: Record<string, string> }[] = [
  {
    id: "m1",
    internalDate: String(Date.parse("2026-12-06T15:00:00Z")),
    headers: { From: '"Presenter Test" <presenter.test@gmail.test>', To: "Dana <dana@lumenskincare.example>, pal@friends.test", Date: "Sun, 6 Dec 2026 15:00:00 +0000" },
  },
  {
    id: "m2",
    internalDate: String(Date.parse("2026-11-20T10:00:00Z")),
    headers: { From: "Partnerships <hello@LumenSkincare.example>", To: "presenter.test@gmail.test", Cc: "ops@mail.lumenskincare.example" },
  },
  {
    id: "m3",
    internalDate: String(Date.parse("2026-10-01T09:00:00Z")),
    headers: { From: "presenter.test@gmail.test", To: '"Press, Team" <press@pixelpine.example>' },
  },
  {
    id: "m4",
    internalDate: "",
    headers: { From: "news@shop.test", To: "presenter.test@gmail.test", Date: "Thu, 1 Oct 2026 08:00:00 +0000" },
  },
];

/** Two pages of past events. Titles and descriptions are here to prove they are never kept. */
const CAL_PAGES: Record<string, { items: unknown[]; nextPageToken?: string }> = {
  first: {
    items: [
      {
        summary: "Secret launch sync",
        description: "Budget talk with dana",
        start: { dateTime: "2026-11-28T16:00:00-05:00" },
        organizer: { email: "presenter.test@gmail.test", self: true },
        attendees: [
          { email: "presenter.test@gmail.test", self: true, displayName: "Presenter Test" },
          { email: "dana@lumenskincare.example", displayName: "Dana Park" },
          { email: "room-4@resource.calendar.test", resource: true },
        ],
      },
      { summary: "Dentist", start: { date: "2026-09-01" } },
    ],
    nextPageToken: "page-2",
  },
  "page-2": {
    items: [
      {
        summary: "Glow intro",
        start: { dateTime: "2026-03-10T10:00:00Z" },
        organizer: { email: "talent@glowagency.example" },
        attendees: [{ email: "Talent@GlowAgency.example" }, { email: "pal@friends.test" }, { email: "ops@lumenskincare.example" }],
      },
    ],
  },
};

interface FetchLog {
  url: string;
  init?: RequestInit;
}

function stubGoogle(opts: { scope?: string; tokenStatus?: number; gmailStatus?: number; calendarStatus?: number } = {}): FetchLog[] {
  const calls: FetchLog[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, init });
      if (url === "https://oauth2.googleapis.com/token") {
        if (opts.tokenStatus && opts.tokenStatus !== 200) return Response.json({ error: "invalid_grant" }, { status: opts.tokenStatus });
        return Response.json({ access_token: ACCESS_TOKEN, refresh_token: REFRESH_TOKEN, expires_in: 3599, token_type: "Bearer", scope: opts.scope ?? `${GMAIL_SCOPE} ${CALENDAR_SCOPE}` });
      }
      if (url === "https://oauth2.googleapis.com/revoke") return new Response(null, { status: 200 });
      if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/messages")) {
        if (opts.gmailStatus) return Response.json({ error: { code: opts.gmailStatus } }, { status: opts.gmailStatus });
        const path = new URL(url).pathname;
        if (path.endsWith("/messages")) return Response.json({ messages: INBOX.map((m) => ({ id: m.id, threadId: m.id })), resultSizeEstimate: INBOX.length });
        const id = path.split("/").pop();
        const m = INBOX.find((x) => x.id === id);
        if (!m) return Response.json({}, { status: 404 });
        return Response.json({ id: m.id, internalDate: m.internalDate, payload: { headers: Object.entries(m.headers).map(([name, value]) => ({ name, value })) } });
      }
      if (url.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events?")) {
        if (opts.calendarStatus) return Response.json({ error: { code: opts.calendarStatus } }, { status: opts.calendarStatus });
        return Response.json(CAL_PAGES[new URL(url).searchParams.get("pageToken") ?? "first"] ?? { items: [] });
      }
      throw new Error(`unexpected fetch ${url}`);
    }),
  );
  return calls;
}

let env: TestEnv;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetGmailFlowsForTests();
  await env.restore();
});

/** Every TEXT value in the DB. */
function dbText(): string {
  const tables = (env.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => JSON.stringify(env.db.prepare(`SELECT * FROM "${t}"`).all())).join("\n");
}

async function expectError(res: Response, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await body<ApiError>(res)).error.code).toBe(code);
}

/** Runs /start as presenter; returns the state, the cookie pair and Google's URL. */
async function start(): Promise<{ state: string; cookie: string; location: URL }> {
  const res = await gmailStart(getReq("/api/connect/gmail/start", presenter));
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("location")!);
  const setCookie = res.headers.get("set-cookie")!;
  const state = /gmail_oauth_state=([^;]+)/.exec(setCookie)![1];
  return { state, cookie: `gmail_oauth_state=${state}`, location };
}

const callbackReq = (query: string, cookie?: string) => getReq(`/api/connect/gmail/callback?${query}`, cookie ? { cookie } : {});

describe("Gmail not set up (no GOOGLE_CLIENT_ID / SECRET)", () => {
  beforeEach(() => {
    env = setupApiTest();
  });

  it("status says not configured; start and callback answer 404", async () => {
    const s = GmailStatusResponseSchema.parse(await body(await gmailStatus(getReq("/api/connect/gmail", presenter))));
    expect(s).toEqual({ configured: false, lastImport: null, calendarImport: null });
    await expectError(await gmailStart(getReq("/api/connect/gmail/start", presenter)), 404, "not_found");
    await expectError(await gmailCallback(callbackReq(`code=${CODE}&state=x`, "gmail_oauth_state=x")), 404, "not_found");
  });

  it("only the secret set is still not configured", async () => {
    process.env.GOOGLE_CLIENT_SECRET = GOOGLE_ENV.GOOGLE_CLIENT_SECRET;
    expect((await body<GmailStatusResponse>(await gmailStatus(getReq("/api/connect/gmail", presenter)))).configured).toBe(false);
  });
});

describe("Gmail set up", () => {
  beforeEach(() => {
    env = setupApiTest(GOOGLE_ENV);
  });

  it("presenter gate: status and start answer 401 without the session or admin header", async () => {
    await expectError(await gmailStatus(getReq("/api/connect/gmail")), 401, "unauthorized");
    await expectError(await gmailStart(getReq("/api/connect/gmail/start")), 401, "unauthorized");
    await expectError(await gmailStart(getReq("/api/connect/gmail/start", { "x-admin-secret": "wrong" })), 401, "unauthorized");
  });

  it("start redirects to Google: gmail.metadata + calendar.events.readonly only, online access, PKCE S256, state cookie", async () => {
    const res = await gmailStart(getReq("/api/connect/gmail/start", presenter));
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const q = loc.searchParams;
    expect(q.get("scope")).toBe("https://www.googleapis.com/auth/gmail.metadata https://www.googleapis.com/auth/calendar.events.readonly");
    expect(q.get("access_type")).toBe("online");
    expect(q.get("response_type")).toBe("code");
    expect(q.get("client_id")).toBe(GOOGLE_ENV.GOOGLE_CLIENT_ID);
    expect(q.get("redirect_uri")).toBe(GOOGLE_ENV.GOOGLE_REDIRECT_URI);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const state = q.get("state")!;
    expect(state).toMatch(/^[A-Za-z0-9_-]{32}$/); // 192 bits
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain(`gmail_oauth_state=${state}`);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\/api\/connect\/gmail/);
    expect(res.headers.get("location")).not.toContain(GOOGLE_ENV.GOOGLE_CLIENT_SECRET);
  });

  it("callback: state mismatch, missing cookie, unknown or reused state -> /connect?gmail=error, Google never called, nothing stored", async () => {
    const calls = stubGoogle();
    const refused = async (res: Response) => {
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/connect?gmail=error");
      expect(res.headers.get("set-cookie")).toMatch(/gmail_oauth_state=;.*Max-Age=0/);
    };
    const { state, cookie } = await start();
    await refused(await gmailCallback(callbackReq(`code=${CODE}&state=${state}`, "gmail_oauth_state=someone-else")));
    await refused(await gmailCallback(callbackReq(`code=${CODE}&state=${state}`)));
    await refused(await gmailCallback(callbackReq(`code=${CODE}`, cookie)));
    // Matching cookie and query, but never started here.
    await refused(await gmailCallback(callbackReq(`code=${CODE}&state=forged-state-value`, "gmail_oauth_state=forged-state-value")));
    expect(calls).toHaveLength(0);
    expect(env.db.prepare("SELECT COUNT(*) FROM evidence WHERE source <> 'seed'").pluck().get()).toBe(0);
    expect(env.db.prepare("SELECT COUNT(*) FROM app_state WHERE key LIKE '%_last_import'").pluck().get()).toBe(0);

    // A good callback uses the flow up; replaying the same URL is refused before any Google call.
    const second = await start();
    expect((await gmailCallback(callbackReq(`code=${CODE}&state=${second.state}`, second.cookie))).headers.get("location")).toBe("/connect?gmail=done");
    const before = calls.length;
    await refused(await gmailCallback(callbackReq(`code=${CODE}&state=${second.state}`, second.cookie)));
    expect(calls).toHaveLength(before);
  });

  it("happy path: exchanges with PKCE, stores matched brand domains only, revokes, redirects to /connect", async () => {
    const calls = stubGoogle();
    const logs: string[] = [];
    for (const m of ["log", "info", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    const { state, cookie, location } = await start();

    const res = await gmailCallback(callbackReq(`code=${encodeURIComponent(CODE)}&state=${state}&scope=${encodeURIComponent(GMAIL_SCOPE)}`, cookie));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/connect?gmail=done");
    expect(res.headers.get("set-cookie")).toMatch(/gmail_oauth_state=;.*Max-Age=0/);

    // Token exchange: code, verifier matching the challenge, the registered redirect URI.
    const tokenCall = calls.find((c) => c.url === "https://oauth2.googleapis.com/token")!;
    const form = new URLSearchParams(String(tokenCall.init!.body));
    expect(form.get("code")).toBe(CODE);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("redirect_uri")).toBe(GOOGLE_ENV.GOOGLE_REDIRECT_URI);
    const verifier = form.get("code_verifier")!;
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(location.searchParams.get("code_challenge"));

    // Gmail: one list, metadata-only gets with the four headers, bearer token.
    const gets = calls.filter((c) => c.url.includes("/messages/"));
    expect(gets).toHaveLength(INBOX.length);
    for (const c of gets) {
      expect(c.url).toContain("format=metadata");
      expect(c.url).not.toContain("format=full");
      expect(c.url).not.toContain("format=raw");
      expect(new Headers(c.init!.headers).get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);
    }
    // Revoked after the import.
    const revoke = calls.find((c) => c.url === "https://oauth2.googleapis.com/revoke")!;
    expect(new URLSearchParams(String(revoke.init!.body)).get("token")).toBe(ACCESS_TOKEN);

    // DB: one 'gmail' evidence row per matched brand, for the requester; nothing else.
    const rows = env.db.prepare("SELECT * FROM evidence WHERE source = 'gmail' ORDER BY brand_id").all();
    expect(rows).toEqual([
      {
        id: "ev_gmail_br_lumen",
        creator_id: SEED_IDS.requester,
        brand_id: "br_lumen",
        type: "email",
        detail: "2 emails with lumenskincare.example (last 2026-12-06)",
        first_at: "2026-11-20T10:00:00.000Z",
        last_at: "2026-12-06T15:00:00.000Z",
        amount_usd: null,
        days_to_pay: null,
        weight: 0.4,
        source: "gmail",
      },
      {
        id: "ev_gmail_br_pixelpine",
        creator_id: SEED_IDS.requester,
        brand_id: "br_pixelpine",
        type: "email",
        detail: "1 email with pixelpine.example (last 2026-10-01)",
        first_at: "2026-10-01T09:00:00.000Z",
        last_at: "2026-10-01T09:00:00.000Z",
        amount_usd: null,
        days_to_pay: null,
        weight: 0.35,
        source: "gmail",
      },
    ]);

    // Nothing else from the inbox anywhere in the DB: no address, name, unmatched domain or token.
    const text = dbText();
    for (const s of [ACCESS_TOKEN, REFRESH_TOKEN, CODE, verifier, state, "presenter.test", "gmail.test", "friends.test", "shop.test", "pal@", "ops@mail", "Presenter Test", "Press, Team"]) {
      expect(text, s).not.toContain(s);
    }
    // ... and nothing in the logs.
    const logText = logs.join("\n");
    for (const s of [ACCESS_TOKEN, REFRESH_TOKEN, CODE, verifier, "presenter.test", "lumenskincare"]) expect(logText).not.toContain(s);

    // Status: counts and matched brands only.
    const s = GmailStatusResponseSchema.parse(await body(await gmailStatus(getReq("/api/connect/gmail", presenter))));
    expect(s.configured).toBe(true);
    expect(s.lastImport).toMatchObject({
      scanned: 4,
      // gmail.test, lumenskincare.example, friends.test, mail.lumenskincare.example, pixelpine.example, shop.test
      distinctDomains: 6,
      timedOut: false,
      brands: [
        { brandId: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example", messages: 2, lastDate: "2026-12-06" },
        { brandId: "br_pixelpine", name: "Pixelpine Audio", domain: "pixelpine.example", messages: 1, lastDate: "2026-10-01" },
      ],
    });
    const statusText = JSON.stringify(s);
    for (const x of ["friends.test", "shop.test", "gmail.test", "@"]) expect(statusText).not.toContain(x);
  });

  it("gmail evidence stays off insider scoring (the requester is never an insider)", async () => {
    stubGoogle();
    const { state, cookie } = await start();
    await gmailCallback(callbackReq(`code=${CODE}&state=${state}`, cookie));
    const ctx = insiderContext(env.db, SEED_IDS.lumen, new Date());
    expect(ctx.scores.some((s) => s.creatorId === SEED_IDS.requester)).toBe(false);
  });

  it("a second import replaces the first", async () => {
    stubGoogle();
    let f = await start();
    await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie));
    INBOX.push({ id: "m5", internalDate: String(Date.parse("2026-12-05T12:00:00Z")), headers: { To: "x@saltbloom.example" } });
    const removed = INBOX.splice(2, 1); // drop the Pixelpine message
    try {
      f = await start();
      await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie));
      const ids = env.db.prepare("SELECT id FROM evidence WHERE source = 'gmail' ORDER BY id").pluck().all();
      expect(ids).toEqual(["ev_gmail_br_lumen", "ev_gmail_br_saltbloom"]);
    } finally {
      INBOX.pop();
      INBOX.splice(2, 0, ...removed);
    }
  });

  it("scope not granted, token failure, Gmail failure or a Google error -> /connect?gmail=error, nothing stored", async () => {
    const cases: { stub: NonNullable<Parameters<typeof stubGoogle>[0]>; query?: string }[] = [
      { stub: { scope: "openid email" } },
      { stub: { tokenStatus: 400 } },
      { stub: { gmailStatus: 403, scope: GMAIL_SCOPE } },
      { stub: { gmailStatus: 500, calendarStatus: 403 } },
      { stub: {}, query: "error=access_denied" },
    ];
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const c of cases) {
      vi.unstubAllGlobals();
      const calls = stubGoogle(c.stub);
      const { state, cookie } = await start();
      const res = await gmailCallback(callbackReq(`${c.query ?? `code=${CODE}`}&state=${state}`, cookie));
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/connect?gmail=error");
      if (c.query) expect(calls).toHaveLength(0);
      // Any token we did get is revoked.
      if (c.stub.scope || c.stub.gmailStatus) expect(calls.some((x) => x.url.endsWith("/revoke"))).toBe(true);
    }
    expect(env.db.prepare("SELECT COUNT(*) FROM evidence WHERE source <> 'seed'").pluck().get()).toBe(0);
    const st = await body<GmailStatusResponse>(await gmailStatus(getReq("/api/connect/gmail", presenter)));
    expect(st.lastImport).toBeNull();
    expect(st.calendarImport).toBeNull();
  });

  it("stops at the time budget and reports timedOut", async () => {
    const { importGmail } = await import("@/lib/server/gmail");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/revoke")) return new Response(null);
        if (url.includes("/messages?")) return Response.json({ messages: INBOX.map((m) => ({ id: m.id })) });
        // Every metadata request hangs until the budget aborts it.
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      }),
    );
    const r = await importGmail(env.db, ACCESS_TOKEN, { budgetMs: 50 });
    expect(r).toMatchObject({ scanned: 0, timedOut: true, brands: [] });
  });

  it("a message Google fails to return is skipped, not reported as a time-out", async () => {
    const { importGmail } = await import("@/lib/server/gmail");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/messages?")) return Response.json({ messages: [{ id: "m1" }, { id: "m2" }] });
        if (url.includes("/messages/m1")) return Response.json({}, { status: 500 });
        return Response.json({ internalDate: "1764000000000", payload: { headers: [{ name: "To", value: "x@pixelpine.example" }] } });
      }),
    );
    const r = await importGmail(env.db, ACCESS_TOKEN);
    expect(r).toMatchObject({ scanned: 1, timedOut: false });
  });

  it("calendar: hitting the event cap reports capped, not timedOut", async () => {
    const { importCalendar } = await import("@/lib/server/gmail");
    stubGoogle();
    const r = await importCalendar(env.db, ACCESS_TOKEN, { maxEvents: 2 });
    expect(r).toMatchObject({ scanned: 2, capped: true, timedOut: false });
    const all = await importCalendar(env.db, ACCESS_TOKEN);
    expect(all).toMatchObject({ scanned: 3, capped: false, timedOut: false });
  });

  it("calendar: attendee domains of the last 12 months, fields-limited, stored as counts and dates only", async () => {
    const calls = stubGoogle();
    const { state, cookie } = await start();
    const res = await gmailCallback(callbackReq(`code=${CODE}&state=${state}`, cookie));
    expect(res.headers.get("location")).toBe("/connect?gmail=done");

    const calCalls = calls.filter((c) => c.url.includes("/calendar/v3/"));
    expect(calCalls).toHaveLength(2); // two pages
    const q = new URL(calCalls[0].url).searchParams;
    expect(q.get("fields")).toBe("items(start,attendees(email,self,resource),organizer(email,self)),nextPageToken");
    expect(q.get("singleEvents")).toBe("true");
    const span = Date.parse(q.get("timeMax")!) - Date.parse(q.get("timeMin")!);
    expect(span).toBe(365 * 86_400_000);
    expect(new URL(calCalls[1].url).searchParams.get("pageToken")).toBe("page-2");
    // One sign-in, one revoke, after both imports.
    expect(calls.filter((c) => c.url.endsWith("/revoke"))).toHaveLength(1);
    expect(calls[calls.length - 1].url).toBe("https://oauth2.googleapis.com/revoke");

    const rows = env.db.prepare("SELECT id, creator_id, brand_id, type, detail, first_at, last_at, weight, source FROM evidence WHERE source = 'calendar' ORDER BY id").all();
    expect(rows).toEqual([
      {
        id: "ev_cal_br_glow",
        creator_id: SEED_IDS.requester,
        brand_id: "br_glow",
        type: "email",
        detail: "1 meeting with glowagency.example (last 2026-03-10)",
        first_at: "2026-03-10T10:00:00.000Z",
        last_at: "2026-03-10T10:00:00.000Z",
        weight: 0.35,
        source: "calendar",
      },
      {
        id: "ev_cal_br_lumen",
        creator_id: SEED_IDS.requester,
        brand_id: "br_lumen",
        type: "email",
        detail: "2 meetings with lumenskincare.example (last 2026-11-28)",
        first_at: "2026-03-10T10:00:00.000Z",
        last_at: "2026-11-28T21:00:00.000Z",
        weight: 0.4,
        source: "calendar",
      },
    ]);
    const text = dbText();
    for (const x of ["Secret launch", "Budget talk", "Dentist", "Glow intro", "Dana Park", "room-4", "resource.calendar.test", "friends.test", "pal@", "ops@lumen", "Talent@"]) expect(text, x).not.toContain(x);

    const s = GmailStatusResponseSchema.parse(await body(await gmailStatus(getReq("/api/connect/gmail", presenter))));
    expect(s.calendarImport).toMatchObject({
      scanned: 3,
      // lumenskincare.example, glowagency.example, friends.test (self and rooms left out)
      distinctDomains: 3,
      timedOut: false,
      capped: false,
      brands: [
        { brandId: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example", meetings: 2, lastDate: "2026-11-28" },
        { brandId: "br_glow", name: "Glow Agency", domain: "glowagency.example", meetings: 1, lastDate: "2026-03-10" },
      ],
    });
    expect(JSON.stringify(s.calendarImport)).not.toMatch(/@|friends\.test|Secret|Dentist/);
    // Calendar rows stay off scoring like Gmail rows.
    expect(insiderContext(env.db, SEED_IDS.lumen, new Date()).scores.some((x) => x.creatorId === SEED_IDS.requester)).toBe(false);
  });

  it("only one scope granted: that import runs, the other is left alone", async () => {
    let calls = stubGoogle({ scope: CALENDAR_SCOPE });
    let f = await start();
    expect((await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie))).headers.get("location")).toBe("/connect?gmail=done");
    expect(calls.some((c) => c.url.includes("gmail.googleapis.com"))).toBe(false);
    let st = await body<GmailStatusResponse>(await gmailStatus(getReq("/api/connect/gmail", presenter)));
    expect(st.lastImport).toBeNull();
    expect(st.calendarImport?.brands).toHaveLength(2);

    vi.unstubAllGlobals();
    calls = stubGoogle({ scope: GMAIL_SCOPE });
    f = await start();
    await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie));
    expect(calls.some((c) => c.url.includes("/calendar/v3/"))).toBe(false);
    st = await body<GmailStatusResponse>(await gmailStatus(getReq("/api/connect/gmail", presenter)));
    expect(st.lastImport?.brands).toHaveLength(2);
    expect(st.calendarImport?.brands).toHaveLength(2);
  });

  it("Gmail failing does not stop Calendar (and the reverse)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    stubGoogle({ gmailStatus: 500 });
    let f = await start();
    expect((await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie))).headers.get("location")).toBe("/connect?gmail=done");
    expect(env.db.prepare("SELECT source, COUNT(*) n FROM evidence WHERE source <> 'seed' GROUP BY source").all()).toEqual([{ source: "calendar", n: 2 }]);

    vi.unstubAllGlobals();
    stubGoogle({ calendarStatus: 500 });
    f = await start();
    expect((await gmailCallback(callbackReq(`code=${CODE}&state=${f.state}`, f.cookie))).headers.get("location")).toBe("/connect?gmail=done");
    expect(env.db.prepare("SELECT COUNT(*) FROM evidence WHERE source = 'gmail'").pluck().get()).toBe(2);
  });
});
