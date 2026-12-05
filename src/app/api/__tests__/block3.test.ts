// Block 3 "demo strength": ai.step events, privacy redaction before an insider answers,
// the one-tap answer, the brief page after a replay, offer-slot give-back, the scheduler's
// "no candidate" mark, and the persisted presenter-session epoch.
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BoardSnapshotSchema,
  BriefPageSchema,
  InsiderPageSchema,
  MutualPageSchema,
  OFFER_CHECKS_PER_CHECK,
  type AiStep,
  type BoardSnapshot,
} from "@/lib/api/contracts";
import { closeDb, getDb } from "@/lib/db/connection";
import { getAppState, hasNoRerouteCandidate, listRoutesForCheck, listStalledRoutesAwaitingReroute, type RouteRow } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { configureLlm, getLlmRuntime, readLlmConfig, type ChatTransport } from "@/lib/llm";
import { DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { isOpen } from "@/lib/graph";
import { resetDemo, startReplay } from "@/lib/server/admin";
import { goldenPath, loadGolden, saveGolden } from "@/lib/server/golden";
import { OFFER_ATTEMPTS_PER_CHECK } from "@/lib/server/limits";
import { matchReason, scrubPrivate } from "@/lib/server/match-candidates";
import { rerouteAfterStall, stallRoute, stopPendingReroutes } from "@/lib/server/route-flow";
import { createSessionValue, verifySessionValue } from "@/lib/server/session";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { GET as briefGet } from "../brief/[id]/route";
import { GET as mutualPage } from "../f/[token]/route";
import { GET as insiderPage } from "../a/[token]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as adminBuildBrief } from "../admin/build-brief/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, REHEARSED_TAPS, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

async function newCheck(): Promise<{ checkId: string; routes: RouteRow[] }> {
  const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  return { checkId, routes: listRoutesForCheck(env.db, checkId) };
}
const by = (routes: RouteRow[], insider: string) => routes.find((r) => r.insider_id === insider)!;
async function snapshot(checkId: string): Promise<BoardSnapshot> {
  return BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
}
const stepOf = (s: BoardSnapshot, step: AiStep["step"]) => s.aiSteps.find((x) => x.step === step);

/** Private specifics that must not show before an insider answers. */
const PRIVATE = /\$\s?\d|1,?800|net-?60|dana@|\b58 ?d|paid in/i;

describe("ai.step: what the AI did", () => {
  it("create-check emits parseTarget and matchEvidence, honestly labelled demo, private-safe", async () => {
    const { checkId } = await newCheck();
    const s = await snapshot(checkId);
    const parse = stepOf(s, "parseTarget")!;
    expect(parse).toMatchObject({ id: "ai_parse", source: "demo" });
    expect(parse.summary).toBe("Read “Lumen Skincare” as lumenskincare.example (skincare brand), agency Glow Agency");
    const match = stepOf(s, "matchEvidence")!;
    expect(match.source).toBe("demo");
    expect(match.summary).toMatch(/^Matched \d+ of \d+ records to Lumen Skincare or Glow Agency$/);
    expect(match.details.length).toBeGreaterThan(0);
    for (const d of match.details) {
      expect(d.reason).toBeTruthy();
      expect(`${d.text} ${d.reason}`).not.toMatch(PRIVATE);
    }
    expect(JSON.stringify(s.aiSteps).toLowerCase()).not.toContain("token");
  });

  it("designQuestions is emitted once per check, and /a lists rate first, contact second", async () => {
    const { checkId, routes } = await newCheck();
    const tok = by(routes, SEED_IDS.judgeB).token_insider;
    const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(""), ctx({ token: tok }))));
    await insiderPage(getReq(""), ctx({ token: tok }));
    if (page.state === "waiting") throw new Error("expected a ready page");
    expect(page.questions.slice(0, 2).map((q) => q.field)).toEqual(["rate_range", "contact"]);
    const s = await snapshot(checkId);
    const q = s.aiSteps.filter((x) => x.step === "designQuestions");
    expect(q).toHaveLength(1);
    expect(q[0].details.map((d) => d.text)).toEqual(page.questions.map((x) => x.label));
  });

  it("brief: synthesizeBrief (model) + grounding (code) steps; the dropped line reaches brief.ready and /brief", async () => {
    const { checkId, routes } = await newCheck();
    await answer(postReq("", REHEARSED_TAPS), ctx({ token: by(routes, SEED_IDS.judgeB).token_insider }));
    // A live "model" that drafts one cited line and one line citing a record that doesn't exist.
    const fake: ChatTransport = {
      provider: "openrouter",
      modelFor: () => "test-model",
      chat: async (req) => {
        if (req.schemaName !== "synthesizeBrief") throw new Error("not in this test");
        return {
          content: JSON.stringify({
            items: [
              { kind: "ask_for", text: "Ask for $1,800 for one reel.", citations: ["ev_lumen_invoice_1"] },
              { kind: "ask_for", text: "Lumen pays bonuses over 50K views.", citations: ["ev_does_not_exist"] },
            ],
          }),
        };
      },
    };
    configureLlm({ config: { ...readLlmConfig(), demoMode: false, apiKey: "test-key-not-real", retries: 0 }, transports: { primary: fake } });
    const built = await body<{ itemCount: number; droppedCount: number }>(await adminBuildBrief(postReq("", { checkId }, adminHeaders)));
    expect(built).toEqual({ itemCount: 1, droppedCount: 1 });

    const s = await snapshot(checkId);
    expect(stepOf(s, "synthesizeBrief")).toMatchObject({ source: "model", summary: expect.stringMatching(/^Drafted 2 brief lines/) });
    const g = stepOf(s, "grounding")!;
    expect(g.source).toBe("code");
    expect(g.details).toEqual([{ text: "Lumen pays bonuses over 50K views.", reason: "Cited a source we don't have" }]);
    expect(s.brief.dropped).toEqual([{ kind: "ask_for", text: "Lumen pays bonuses over 50K views.", reason: "unknown_source" }]);
    const page = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(page.brief.dropped).toHaveLength(1);
    expect(page.brief.items.map((i) => i.text)).toEqual(["Ask for $1,800 for one reel."]);
  });

  it("the cache source is reported as cache on a repeat call", async () => {
    const { checkId } = await newCheck();
    const first = await snapshot(checkId);
    expect(stepOf(first, "parseTarget")!.source).toBe("demo");
    // DEMO_MODE never writes the cache, so prove the cache path by priming it via a live fake.
    const fake: ChatTransport = {
      provider: "openrouter",
      modelFor: () => "test-model",
      chat: async () => ({
        content: JSON.stringify({ brand: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare", goal: "paid reel deal" }),
      }),
    };
    configureLlm({ config: { ...readLlmConfig(), demoMode: false, apiKey: "test-key-not-real", retries: 0 }, transports: { primary: fake } });
    const a = await snapshot((await newCheck()).checkId);
    expect(stepOf(a, "parseTarget")!.source).toBe("model");
    const b = await snapshot((await newCheck()).checkId);
    expect(stepOf(b, "parseTarget")!.source).toBe("cache");
    expect(getLlmRuntime().logger).toBeTypeOf("function");
  });
});

describe("privacy: no amounts before the insider answers", () => {
  it("board chips and /f 'why' carry type + recency only; Judge B's answer reveals only Judge B's chips", async () => {
    const { checkId, routes } = await newCheck();
    const before = await snapshot(checkId);
    for (const ins of before.insiders) {
      for (const c of ins.evidence) {
        expect(c).toMatchObject({ redacted: true, amountUsd: null, daysToPay: null });
        expect(c.detail).not.toMatch(PRIVATE);
      }
    }
    expect(JSON.stringify(before.insiders)).not.toMatch(PRIVATE);

    const jb = by(routes, SEED_IDS.judgeB);
    const f = MutualPageSchema.parse(await body(await mutualPage(getReq(""), ctx({ token: jb.token_mutual }))));
    if (f.state === "waiting") throw new Error("expected a ready page");
    expect(f.why).toMatch(/^Judge B sent Lumen Skincare an invoice \d+ days ago\.$/);
    expect(JSON.stringify(f)).not.toMatch(PRIVATE);

    await answer(postReq("", REHEARSED_TAPS), ctx({ token: jb.token_insider }));
    const after = await snapshot(checkId);
    const judgeB = after.insiders.find((i) => i.id === SEED_IDS.judgeB)!;
    expect(judgeB.evidence.find((c) => c.id === "ev_lumen_invoice_1")).toMatchObject({ redacted: false, amountUsd: 1800, daysToPay: 58 });
    for (const other of after.insiders.filter((i) => i.id !== SEED_IDS.judgeB)) {
      expect(other.evidence.every((c) => c.redacted && c.amountUsd === null)).toBe(true);
    }
    // The mutual's page never reveals it, even after the answer.
    const f2 = await body<{ why: string }>(await mutualPage(getReq(""), ctx({ token: jb.token_mutual })));
    expect(f2.why).not.toMatch(PRIVATE);
  });
});

describe("brief page after a replay", () => {
  it("builds items from the folded brief.item events when the replayed check has no brief_items rows", async () => {
    const { checkId, routes } = await newCheck();
    await answer(postReq("", REHEARSED_TAPS), ctx({ token: by(routes, SEED_IDS.judgeB).token_insider }));
    expect((await adminBuildBrief(postReq("", { checkId }, adminHeaders))).status).toBe(200);
    const original = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(original.brief.items.length).toBeGreaterThan(0);

    const run = startReplay(env.db, checkId, 20);
    await new Promise((r) => setTimeout(r, run.durationMs + 100));
    expect(env.db.prepare("SELECT COUNT(*) FROM brief_items WHERE check_id = ?").pluck().get(run.checkId)).toBe(0);
    const replayed = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: run.checkId }))));
    expect(replayed.brief.ready).toBe(true);
    expect(replayed.brief.items.map((i) => i.text)).toEqual(original.brief.items.map((i) => i.text));
  });
});

describe("offer slot", () => {
  it("a failed offer check gives its slot back; only successes count", async () => {
    const { checkId } = await newCheck();
    for (let i = 0; i < OFFER_CHECKS_PER_CHECK + 1; i++) {
      // DEMO_MODE has no fixture for this text -> 503, slot returned.
      expect((await offer(postReq("", { offerText: "Totally unrelated text" }, presenter), ctx({ id: checkId }))).status).toBe(503);
    }
    expect((await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: checkId }))).status).toBe(200);
    const s = await snapshot(checkId);
    const step = stepOf(s, "checkOffer")!;
    expect(step).toMatchObject({ id: "ai_offer_1", source: "demo" });
    expect(step.details.length).toBe(s.offerFlags.length);
  });
});

describe("scheduler: no reroute candidate", () => {
  it("marks a stalled route once, so the sweep stops re-ranking it", async () => {
    const { checkId } = await newCheck();
    const now = new Date();
    let lastStalled: string | null = null;
    for (let i = 0; i < 20; i++) {
      const open = listRoutesForCheck(env.db, checkId).find((r) => isOpen(r.status) && r.insider_id !== SEED_IDS.judgeB);
      if (!open) break;
      stallRoute(env.db, open.id, now, { force: true }); // gap 0 -> reroutes in the same call
      lastStalled = open.id;
    }
    stopPendingReroutes();
    expect(lastStalled).not.toBeNull();
    const stuck = listRoutesForCheck(env.db, checkId).filter((r) => r.status === "stalled");
    expect(stuck.length).toBeGreaterThan(0);
    for (const r of stuck) {
      expect(rerouteAfterStall(env.db, r.id, now)).toBeNull();
      expect(hasNoRerouteCandidate(env.db, r.id)).toBe(true);
    }
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(listStalledRoutesAwaitingReroute(env.db, future).filter((r) => r.check_id === checkId)).toEqual([]);
  });
});

describe("presenter session epoch", () => {
  it("survives a server restart and is rotated by an admin reset", async () => {
    const s = createSessionValue()!;
    expect(verifySessionValue(s.value)).toBe(true);
    expect(getAppState(getDb(), "session_epoch")).toMatch(/^[A-Za-z0-9_-]{8,32}$/);
    closeDb(); // "restart": the next read reopens the same DB file
    expect(verifySessionValue(s.value)).toBe(true);
    await resetDemo(getDb());
    expect(verifySessionValue(s.value)).toBe(false);
    expect(verifySessionValue(createSessionValue()!.value)).toBe(true);
  });
});

describe("security gate fixes", () => {
  it("[MEDIUM] a live model's free-text match reasons never reach the board; only fixed sentences do", async () => {
    const nasty = [
      "Dana at Lumen paid $1,800 on 60-day terms",
      "Invoice for 1.8k, USD 1800, paid after 3 reminders",
      "Emailed dana@lumenskincare.example, net-60, took 8 weeks",
      "Paid 1800 dollars in two months via @dana.lumen",
    ];
    const fake: ChatTransport = {
      provider: "openrouter",
      modelFor: () => "test-model",
      chat: async (req) => {
        if (req.schemaName === "parseTarget") {
          return { content: JSON.stringify({ brand: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare", goal: "paid reel deal" }) };
        }
        const user = req.messages.map((m) => m.content).join("\n");
        const ids = [...new Set([...user.matchAll(/"id":\s*"(ev_[^"]+)"/g)].map((m) => m[1]))];
        return {
          content: JSON.stringify({
            matches: ids.map((id, i) => ({ candidateId: id, matches: true, relation: i % 2 ? "agency" : "brand", reason: nasty[i % nasty.length] })),
          }),
        };
      },
    };
    configureLlm({ config: { ...readLlmConfig(), demoMode: false, apiKey: "test-key-not-real", retries: 0 }, transports: { primary: fake } });
    const s = await snapshot((await newCheck()).checkId);
    const match = stepOf(s, "matchEvidence")!;
    expect(match.source).toBe("model");
    expect(match.details.length).toBeGreaterThan(1);
    const allowed = [
      "Refers to Lumen Skincare by name or domain.",
      "Refers to Glow Agency, the agency that runs Lumen Skincare's creator deals.",
    ];
    for (const d of match.details) expect(allowed).toContain(d.reason);
    expect(JSON.stringify(s.aiSteps)).not.toMatch(/dana|1,?800|1\.8k|usd|60-day|reminder|weeks|months|net-60/i);
  });

  it("scrubPrivate (second layer) removes adversarial specifics", () => {
    for (const t of [
      "Dana's invoice: $1,800",
      "paid 1.8k",
      "USD 1800 up front",
      "1800 dollars",
      "60-day terms",
      "net-60",
      "paid in 58 d",
      "after 3 reminders",
      "took 8 weeks",
      "two months late",
      "ask dana@lumenskincare.example",
      "ping @dana.lumen",
    ]) {
      expect(scrubPrivate(t), t).not.toMatch(/\d|dana@|@dana|weeks?|months?/i);
    }
    expect(matchReason("none", { name: "Lumen Skincare" })).toBeNull();
  });

  it("[LOW] offer attempts are capped per check even when every attempt fails", async () => {
    const { checkId } = await newCheck();
    for (let i = 0; i < OFFER_ATTEMPTS_PER_CHECK; i++) {
      expect((await offer(postReq("", { offerText: "Totally unrelated text" }, presenter), ctx({ id: checkId }))).status).toBe(503);
    }
    expect((await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: checkId }))).status).toBe(429);
  });

  it("[LOW] a golden run with unredacted chips before the answer is refused with a clear 409", async () => {
    const { checkId } = await newCheck();
    saveGolden(env.db, checkId);
    expect(loadGolden(env.db).events.length).toBeGreaterThan(0); // a fresh save is clean
    const file = JSON.parse(fs.readFileSync(goldenPath(), "utf8")) as { events: { type: string; payload: { insider?: { evidence: { redacted: boolean; amountUsd: number | null }[] } } }[] };
    const found = file.events.find((e) => e.type === "insider.found")!;
    found.payload.insider!.evidence[0] = { ...found.payload.insider!.evidence[0], redacted: false, amountUsd: 1800 };
    fs.writeFileSync(goldenPath(), JSON.stringify(file), "utf8");
    let err: unknown;
    try {
      loadGolden(env.db);
    } catch (e) {
      err = e;
    }
    expect(err).toMatchObject({ code: "conflict" });
    expect((err as Error).message).toMatch(/save the golden run again/i);
  });
});
