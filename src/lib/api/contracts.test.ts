import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import {
  ANSWER_FIELD_KEYS,
  API_ERROR_STATUS,
  API_PATHS,
  AdminBuildBriefRequestSchema,
  AdminBuildBriefResponseSchema,
  AdminDemoModeRequestSchema,
  AdminGoldenSaveRequestSchema,
  AdminGoldenSaveResponseSchema,
  AdminDemoModeResponseSchema,
  AdminSessionRequestSchema,
  AdminSessionResponseSchema,
  AdminOkResponseSchema,
  AdminReplayRequestSchema,
  AdminReplayResponseSchema,
  AdminResetRequestSchema,
  AdminStallRequestSchema,
  AdminStallResponseSchema,
  AdminStateResponseSchema,
  AdminTriggerAnswerRequestSchema,
  AdminTriggerAnswerResponseSchema,
  AnswerRequestSchema,
  AnswerResponseSchema,
  ApiErrorSchema,
  BoardEventSchema,
  BoardSnapshotSchema,
  BriefPageSchema,
  CONNECT_CSV_MAX_BYTES,
  CONNECT_CSV_MAX_CHARS,
  ConnectCsvRequestSchema,
  ConnectResponseSchema,
  ConnectSampleRequestSchema,
  CreateCheckRequestSchema,
  CreateCheckResponseSchema,
  DEMO_TIMING,
  EVENT_PAYLOAD_SCHEMAS,
  EVENT_TYPES,
  ForwardRequestSchema,
  ForwardResponseSchema,
  InsiderPageSchema,
  JoinRequestSchema,
  JoinResponseSchema,
  JoinStatusResponseSchema,
  MutualPageSchema,
  OfferRequestSchema,
  OfferResponseSchema,
  apiError,
  apiErrorFromZod,
  eventPayload,
  parseBoardEvent,
} from "./contracts";
import { applyEvents } from "./board-reducer";
import {
  DEMO_ADMIN_STATE,
  DEMO_CHECK_ID,
  DEMO_CREATE_CHECK,
  DEMO_EVENTS,
  DEMO_INSIDER_PAGE,
  DEMO_JOIN,
  DEMO_MUTUAL_PAGE,
} from "./demo-fixture";

/** parse(JSON round trip) must give back exactly the input. */
function roundTrip<T>(schema: z.ZodType<T>, value: unknown): void {
  const wire = JSON.parse(JSON.stringify(value)) as unknown;
  const r = schema.safeParse(wire);
  if (!r.success) throw new Error(JSON.stringify(r.error.issues, null, 2));
  expect(r.data).toEqual(value);
}

const finalBoard = applyEvents(null, DEMO_EVENTS)!;

describe("request/response schemas round-trip realistic demo bodies", () => {
  it("checks", () => {
    roundTrip(CreateCheckRequestSchema, DEMO_CREATE_CHECK);
    roundTrip(CreateCheckRequestSchema, { ...DEMO_CREATE_CHECK, offerText: "Pay a $49 fee" });
    roundTrip(CreateCheckResponseSchema, { checkId: DEMO_CHECK_ID });
    roundTrip(BoardSnapshotSchema, finalBoard);
  });

  it("offer + brief page", () => {
    roundTrip(OfferRequestSchema, { offerText: "Lumen partnership! $3,000 per reel. Pay a $49 onboarding fee." });
    roundTrip(OfferResponseSchema, { flags: finalBoard.offerFlags });
    const judgeRoute = finalBoard.routes.find((r) => r.id === "rt_demo_judgeb")!;
    roundTrip(BriefPageSchema, {
      checkId: DEMO_CHECK_ID,
      brand: { name: "Lumen Skincare", kind: "brand" },
      goal: "paid reel deal",
      requesterName: "Riley Moreau",
      createdAt: finalBoard.check.createdAt,
      brief: finalBoard.brief,
      offerFlags: finalBoard.offerFlags,
      intro: { mutualName: "Judge A", insiderName: "Judge B", ...judgeRoute.intro! },
    });
  });

  it("mutual + insider pages, forward + answer", () => {
    roundTrip(MutualPageSchema, DEMO_MUTUAL_PAGE);
    roundTrip(MutualPageSchema, { state: "waiting", you: { name: "Sam" } });
    roundTrip(InsiderPageSchema, DEMO_INSIDER_PAGE);
    roundTrip(InsiderPageSchema, { state: "waiting", you: { name: "Ava" } });
    roundTrip(ForwardRequestSchema, {});
    roundTrip(ForwardResponseSchema, { status: "forwarded" });
    roundTrip(AnswerRequestSchema, {
      rateRange: "$1,500-$2,000",
      daysToPay: "46-75 days (net-60)",
      contact: "Dana, brand partnerships",
      again: "yes",
      note: "Paid $1,800, net-60. Ask for Dana, not the agency.",
    });
    roundTrip(AnswerRequestSchema, { rateRange: "$1,500-$2,000" }); // the one required tap
    roundTrip(AnswerRequestSchema, { rateRange: "Under $500", contact: "Not sure", again: "unsure" });
    roundTrip(AnswerResponseSchema, { answerId: "ans_judgeB", status: "answered" });
  });

  it("every insider question field maps to an answer key", () => {
    if (DEMO_INSIDER_PAGE.state === "waiting") throw new Error("fixture");
    for (const q of DEMO_INSIDER_PAGE.questions) expect(ANSWER_FIELD_KEYS[q.field]).toBeTypeOf("string");
  });

  it("join", () => {
    roundTrip(JoinRequestSchema, { slot: "A", name: "Sam" });
    roundTrip(JoinResponseSchema, DEMO_JOIN);
    roundTrip(JoinStatusResponseSchema, { slot: "A", name: "Sam", url: DEMO_JOIN.url, ready: true });
    expect(JoinStatusResponseSchema.safeParse({ ...DEMO_JOIN, ready: false }).data).not.toHaveProperty("token");
  });

  it("admin", () => {
    roundTrip(AdminStateResponseSchema, DEMO_ADMIN_STATE);
    roundTrip(AdminResetRequestSchema, {});
    roundTrip(AdminOkResponseSchema, { ok: true });
    roundTrip(AdminReplayRequestSchema, { source: "check", checkId: DEMO_CHECK_ID, speed: 2 });
    expect(AdminReplayRequestSchema.parse({ checkId: DEMO_CHECK_ID })).toEqual({ source: "check", checkId: DEMO_CHECK_ID, speed: 1 });
    expect(AdminReplayRequestSchema.parse({ source: "golden", speed: 4 })).toEqual({ source: "golden", speed: 4 });
    expect(AdminReplayRequestSchema.safeParse({ source: "check" }).success).toBe(false);
    expect(AdminReplayRequestSchema.safeParse({}).success).toBe(false);
    expect(AdminReplayRequestSchema.safeParse({ source: "disk" }).success).toBe(false);
    roundTrip(AdminGoldenSaveRequestSchema, { checkId: DEMO_CHECK_ID });
    expect(AdminGoldenSaveRequestSchema.safeParse({}).success).toBe(false);
    roundTrip(AdminGoldenSaveResponseSchema, { checkId: DEMO_CHECK_ID, eventCount: 24, durationMs: 76_500, savedAt: "2026-12-06T15:05:00.000Z" });
    expect(API_PATHS.adminGoldenSave).toBe("/api/admin/golden/save");
    roundTrip(AdminReplayResponseSchema, { checkId: "chk_replay01", eventCount: 24, durationMs: 76_500 });
    roundTrip(AdminTriggerAnswerRequestSchema, { checkId: DEMO_CHECK_ID, who: "late" });
    expect(AdminTriggerAnswerRequestSchema.parse({ checkId: DEMO_CHECK_ID }).who).toBe("judge_b");
    roundTrip(AdminTriggerAnswerResponseSchema, { routeId: "rt_demo_judgeb", answerId: "ans_judgeB" });
    roundTrip(AdminStallRequestSchema, { checkId: DEMO_CHECK_ID });
    roundTrip(AdminStallResponseSchema, { routeId: "rt_demo_noor", nextRouteId: "rt_demo_dev", rerouteAt: null });
    roundTrip(AdminStallResponseSchema, { routeId: "rt_demo_noor", nextRouteId: null, rerouteAt: "2026-12-06T15:02:32.500Z" });
    roundTrip(AdminBuildBriefRequestSchema, { checkId: DEMO_CHECK_ID });
    roundTrip(AdminBuildBriefResponseSchema, { itemCount: 3, droppedCount: 1 });
    roundTrip(AdminDemoModeRequestSchema, { on: true });
    roundTrip(AdminDemoModeResponseSchema, { on: false });
    roundTrip(AdminSessionRequestSchema, {});
    expect(AdminSessionRequestSchema.safeParse({ secret: "x" }).success).toBe(false);
    roundTrip(AdminSessionResponseSchema, { ok: true, expiresAt: "2026-12-06T03:00:00.000Z" });
    expect(API_PATHS.adminSession).toBe("/api/admin/session");
  });

  it("errors", () => {
    roundTrip(ApiErrorSchema, apiError("not_found", "That link has expired."));
    roundTrip(ApiErrorSchema, apiError("field_too_long", "name is too long", "name"));
    expect(API_ERROR_STATUS).toMatchObject({ invalid_input: 400, field_too_long: 400, not_found: 404, conflict: 409, unauthorized: 401 });
    expect(API_ERROR_STATUS).toMatchObject({ payload_too_large: 413, unsupported_media_type: 415, rate_limited: 429, unavailable: 503 });
    roundTrip(ApiErrorSchema, apiError("rate_limited", "Slow down."));
  });
});

describe("validation", () => {
  it("rejects empty and over-cap input with the right code", () => {
    const empty = CreateCheckRequestSchema.safeParse({ brand: "  ", goal: "x" });
    expect(empty.success).toBe(false);
    expect(apiErrorFromZod(empty.error!).error).toMatchObject({ code: "invalid_input", field: "brand" });

    const long = JoinRequestSchema.safeParse({ slot: "B", name: "x".repeat(41) });
    expect(apiErrorFromZod(long.error!).error).toMatchObject({ code: "field_too_long", field: "name" });
    expect(JoinRequestSchema.safeParse({ slot: "B", name: "x".repeat(40) }).success).toBe(true);
    expect(JoinRequestSchema.safeParse({ slot: "C", name: "Sam" }).success).toBe(false);
    expect(JoinRequestSchema.safeParse({ slot: "A" }).success).toBe(true); // name optional; server defaults to Judge A

    const note = AnswerRequestSchema.safeParse({ rateRange: "$2,000+", note: "n".repeat(FIELD_CAPS.note + 1) });
    expect(apiErrorFromZod(note.error!).error).toMatchObject({ code: "field_too_long", field: "note" });
    expect(AnswerRequestSchema.safeParse({ again: "yes" }).success).toBe(false); // rateRange required
    expect(AnswerRequestSchema.safeParse({ rateRange: "   " }).success).toBe(false);
    expect(AnswerRequestSchema.safeParse({ rateRange: "$2,000+", again: "maybe" }).success).toBe(false);
    expect(ForwardRequestSchema.safeParse({ token: "x" }).success).toBe(false);
    expect(AdminReplayRequestSchema.safeParse({ checkId: "c", speed: 0 }).success).toBe(false);
  });
});

describe("events", () => {
  it("has a payload schema for every event type", () => {
    expect(Object.keys(EVENT_PAYLOAD_SCHEMAS).sort()).toEqual([...EVENT_TYPES].sort());
  });

  it("the demo run covers every event type and each event round-trips", () => {
    const seen = new Set(DEMO_EVENTS.map((e) => e.type));
    // answer.added is reserved; tie.added only comes from the optional buyer upload (F14).
    for (const t of EVENT_TYPES) if (t !== "answer.added" && t !== "tie.added" && t !== "tie.removed" && t !== "person.renamed") expect(seen, t).toContain(t);
    for (const e of DEMO_EVENTS) {
      roundTrip(BoardEventSchema, e);
      expect(parseBoardEvent(JSON.stringify(e))).toEqual(e);
    }
    roundTrip(BoardEventSchema, {
      id: 99,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:03:00.000Z",
      type: "answer.added",
      payload: { answer: { ...finalBoard.answers[1], routeId: null } },
    });
  });

  it("tie.added round-trips and adds the link to the map (F14)", () => {
    const ev = {
      id: 500,
      checkId: DEMO_CHECK_ID,
      ts: "2026-12-06T15:04:00.000Z",
      type: "tie.added" as const,
      payload: {
        link: { id: "tie_sb_cr_18_cr_you", source: "cr_18", target: "cr_you", kind: "tie" as const, tieType: "shared_buyers" as const, weight: 0.84 },
        change: "added" as const,
        sharedCount: 18,
        label: "You and Ravi Menon share 18 buyers",
      },
    };
    roundTrip(BoardEventSchema, ev);
    expect(parseBoardEvent(JSON.stringify(ev))).toEqual(ev);
    const after = applyEvents(finalBoard, [ev])!;
    expect(after.graph.links.filter((l) => l.id === ev.payload.link.id)).toEqual([ev.payload.link]);
    expect(after.lastEventId).toBe(500);
    // upsert: the same link again (updated weight) replaces, never duplicates
    const again = applyEvents(after, [{ ...ev, id: 501, payload: { ...ev.payload, change: "updated" as const, link: { ...ev.payload.link, weight: 0.9 } } }])!;
    expect(again.graph.links.filter((l) => l.id === ev.payload.link.id).map((l) => l.weight)).toEqual([0.9]);
    expect(parseBoardEvent(JSON.stringify({ ...ev, payload: { ...ev.payload, sharedCount: 0 } }))).toBeNull();
  });

  it("parseBoardEvent drops malformed and unknown events", () => {
    expect(parseBoardEvent("not json")).toBeNull();
    expect(parseBoardEvent(JSON.stringify({ ...DEMO_EVENTS[0], type: "route.teleported" }))).toBeNull();
    expect(parseBoardEvent(JSON.stringify({ ...DEMO_EVENTS[0], payload: {} }))).toBeNull();
  });

  it("eventPayload validates before emit", () => {
    expect(() => eventPayload("check.status", { status: "running", stage: "writing_brief" })).not.toThrow();
    // @ts-expect-error wrong payload shape is a type error and a runtime error
    expect(() => eventPayload("check.status", { stage: "nope" })).toThrow();
  });

  it("no event or snapshot carries a token", () => {
    const text = JSON.stringify(DEMO_EVENTS) + JSON.stringify(finalBoard);
    expect(text.toLowerCase()).not.toContain("token");
  });
});

describe("connect (F14)", () => {
  it("validates the upload bodies", () => {
    expect(ConnectCsvRequestSchema.safeParse({ csvText: "email\na@b.example" }).success).toBe(true);
    expect(ConnectCsvRequestSchema.safeParse({ csvText: "" }).success).toBe(false);
    expect(ConnectCsvRequestSchema.safeParse({}).success).toBe(false);
    expect(ConnectCsvRequestSchema.safeParse({ csvText: "x".repeat(CONNECT_CSV_MAX_CHARS + 1) }).success).toBe(false);
    expect(CONNECT_CSV_MAX_CHARS).toBeLessThan(CONNECT_CSV_MAX_BYTES);
    expect(ConnectSampleRequestSchema.safeParse({}).success).toBe(true);
    expect(ConnectSampleRequestSchema.safeParse({ csvText: "x" }).success).toBe(false);
    expect(API_PATHS.connectCsv).toBe("/api/connect/csv");
    expect(API_PATHS.connectSample).toBe("/api/connect/sample");
  });

  it("the response carries counts only", () => {
    const res = {
      rows: 60,
      uniqueEmails: 57,
      duplicates: 2,
      invalid: 1,
      truncated: false,
      matches: [
        { creatorId: "cr_18", name: "Ravi Menon", sharedCount: 18, tie: "added", tieId: "tie_sb_cr_18_cr_you", weight: 0.84 },
        { creatorId: "cr_05", name: "Maya Lindqvist", sharedCount: 14, tie: "unchanged", tieId: "tie_002", weight: 0.72 },
      ],
      newTies: 1,
      updatedTies: 0,
      belowThreshold: 1,
    };
    roundTrip(ConnectResponseSchema, res);
    expect(ConnectResponseSchema.safeParse({ ...res, matches: [{ ...res.matches[0], sharedCount: 0 }] }).success).toBe(false);
    expect(ConnectResponseSchema.safeParse({ ...res, matches: [{ ...res.matches[0], tie: "merged" }] }).success).toBe(false);
    // Below-threshold creators are never listed (no name, no exact small count).
    expect(ConnectResponseSchema.safeParse({ ...res, matches: [{ ...res.matches[0], sharedCount: 2 }] }).success).toBe(false);
    expect(ConnectResponseSchema.safeParse({ ...res, matches: [{ ...res.matches[0], tie: "too_few", tieId: null, weight: null }] }).success).toBe(false);
    const { belowThreshold: _b, ...noBelow } = res;
    void _b;
    expect(ConnectResponseSchema.safeParse(noBelow).success).toBe(false);
  });
});

describe("demo timing spec", () => {
  it("documents env names and sane defaults", () => {
    expect(DEMO_TIMING.stallAfter.defaultMs).toBeLessThan(DEMO_TIMING.lateAnswerAfter.defaultMs);
    expect(DEMO_TIMING.judgeRouteTimeout.defaultMs).toBe(0);
    for (const t of Object.values(DEMO_TIMING)) expect(t.env).toMatch(/^[A-Z_]+_MS$/);
  });
});

describe("client safety", () => {
  it("contract modules import only client-safe modules", () => {
    const allowed = new Set([
      "zod",
      "./enums",
      "./contracts",
      "@/lib/llm/schemas",
      "@/lib/db/field-caps",
      "@/lib/db/types",
      "@/lib/events/types",
    ]);
    for (const f of ["contracts.ts", "board-reducer.ts", "enums.ts", "demo-fixture.ts"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      const imports = [...src.matchAll(/^import[^"']*["']([^"']+)["']/gm)].map((m) => m[1]);
      for (const i of imports) expect(allowed, `${f} imports ${i}`).toContain(i);
    }
    // and those dependencies stay import-light
    for (const f of ["../db/types.ts", "../db/field-caps.ts", "../events/types.ts", "../llm/schemas.ts"]) {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      expect(src, f).not.toMatch(/server-only|better-sqlite3|node:/);
    }
  });

  it("API paths encode ids", () => {
    expect(API_PATHS.checkStream("chk_1", 7)).toBe("/api/checks/chk_1/stream?after=7");
    expect(API_PATHS.answer("a/b")).toBe("/api/routes/a%2Fb/answer");
  });
});
