import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { getAnswer, insertAnswer, insertCheck, listCitableIdsForCheck, listRoutesForCheck, updateRouteStatus } from "@/lib/db/queries";
import { DEMO_IDS, SynthesizeBriefInputSchema, CheckOfferInputSchema, DraftIntroInputSchema, BrandRefSchema } from "@/lib/llm";
import { createCheckWithRoutes } from "./checks";
import {
  answerIdForInsider,
  buildBrandRef,
  buildCheckOfferInput,
  buildDraftIntroInput,
  buildSynthesisInput,
  DEMO_PUBLIC_FACTS,
} from "./synthesis-input";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

function lumenCheck(offerText?: string) {
  return createCheckWithRoutes(db, {
    requesterId: SEED_IDS.requester,
    brandId: SEED_IDS.lumen,
    goal: "paid reel deal",
    offerText,
    now: new Date(DEMO_NOW),
  });
}

function judgeBAnswers(checkId: string) {
  const route = listRoutesForCheck(db, checkId).find((r) => r.insider_id === SEED_IDS.judgeB)!;
  updateRouteStatus(db, route.id, "answered", ["pending", "forwarded"]);
  return insertAnswer(db, {
    id: answerIdForInsider(db, SEED_IDS.judgeB),
    routeId: route.id,
    rateRange: "$1,500-$2,000",
    daysToPayLabel: "46-75 days (net-60)",
    contact: "Dana, brand partnerships",
    again: "yes",
    redFlags: "None",
  });
}

describe("createCheckWithRoutes", () => {
  it("inserts the check and the 3 selected routes (Judge B first, via Judge A) with DEMO_TIMING deadlines", () => {
    const { check, routes, ranking } = lumenCheck();
    expect(check).toMatchObject({ requester_id: SEED_IDS.requester, brand_id: SEED_IDS.lumen, status: "running" });
    expect(routes.map((r) => r.insider_id)).toEqual([SEED_IDS.judgeB, SEED_IDS.insiderOnTime, SEED_IDS.insiderLate]);
    expect(JSON.parse(routes[0].path_json)).toEqual([SEED_IDS.requester, SEED_IDS.judgeA, SEED_IDS.judgeB]);
    // Judge route: no deadline; Noor (stall target): t0 + 100 s; Tessa (late answer): none.
    const stall = new Date(Date.parse(DEMO_NOW) + 100_000).toISOString();
    expect(routes.map((r) => r.deadline_at)).toEqual([null, stall, null]);
    for (const r of routes) expect(r.status).toBe("pending");
    expect(ranking.queue.length).toBeGreaterThan(0);
  });
});

describe("answers: days_to_pay_label", () => {
  it("stores the label verbatim and the parsed midpoint", () => {
    const { check } = lumenCheck();
    const a = judgeBAnswers(check.id);
    expect(getAnswer(db, a.id)).toMatchObject({ days_to_pay_label: "46-75 days (net-60)", days_to_pay: 60 });
  });

  it("an explicit daysToPay wins over the label", () => {
    const { routes } = lumenCheck();
    const a = insertAnswer(db, { routeId: routes[1].id, again: "yes", daysToPay: 42, daysToPayLabel: "30-45 days" });
    expect(getAnswer(db, a.id)).toMatchObject({ days_to_pay: 42, days_to_pay_label: "30-45 days" });
  });
});

describe("answerIdForInsider", () => {
  it("gives Judge B the fixed demo id once, then random ids; others always random", () => {
    expect(answerIdForInsider(db, SEED_IDS.insiderOnTime)).toMatch(/^ans_/);
    expect(answerIdForInsider(db, SEED_IDS.insiderOnTime)).not.toBe(DEMO_IDS.answers.judgeB);
    const { check } = lumenCheck();
    expect(judgeBAnswers(check.id).id).toBe(DEMO_IDS.answers.judgeB);
    expect(answerIdForInsider(db, SEED_IDS.judgeB)).not.toBe(DEMO_IDS.answers.judgeB);
  });
});

describe("listCitableIdsForCheck", () => {
  it("is scoped to this check's answers, the brand family's answers and evidence", () => {
    const { check } = lumenCheck();
    const before = listCitableIdsForCheck(db, check.id);
    expect(before.has(DEMO_IDS.answers.seedLate)).toBe(true);
    expect(before.has(DEMO_IDS.evidence.glowInvoiceLate)).toBe(true);
    expect(before.has("ev_10")).toBe(false); // Kettle & Crumb evidence
    expect(before.has(DEMO_IDS.answers.judgeB)).toBe(false);

    const live = judgeBAnswers(check.id);
    expect(listCitableIdsForCheck(db, check.id).has(live.id)).toBe(true);

    // A Kettle & Crumb check cannot cite Lumen rows.
    const other = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: "br_kettle", goal: "recipe video" });
    const ids = listCitableIdsForCheck(db, other.id);
    expect(ids.has(live.id)).toBe(false);
    expect(ids.has(DEMO_IDS.answers.seedLate)).toBe(false);
    expect([...ids].sort()).toEqual(["ev_10", "ev_11", "ev_23"]);
    expect(listCitableIdsForCheck(db, "chk_nope").size).toBe(0);
  });
});

describe("buildSynthesisInput", () => {
  it("returns null for an unknown check", () => {
    expect(buildSynthesisInput(db, "chk_nope")).toBeNull();
  });

  it("before any answer: background answers, family evidence, mutual of the best open route", () => {
    const { check } = lumenCheck();
    const input = buildSynthesisInput(db, check.id)!;
    expect(SynthesizeBriefInputSchema.parse(input)).toBeTruthy();
    expect(input.answers.map((a) => a.id)).toEqual([DEMO_IDS.answers.seedOk, DEMO_IDS.answers.seedLate]);
    expect(input.answers.every((a) => a.live === false)).toBe(true);
    expect(input.context).toEqual({ brand: "Lumen Skincare", goal: "paid reel deal", mutualName: "Judge A", liveAnswerIds: [] });
    expect(input.evidence.map((e) => e.id).sort()).toEqual(
      ["ev_03", "ev_06", "ev_07", "ev_08", "ev_09", "ev_glow_invoice_1", "ev_lumen_email_1", "ev_lumen_invoice_1", "ev_lumen_post_1"].sort(),
    );
  });

  it("after Judge B answers: live answer last, label as daysToPay, dealtWith per insider, ids all citable", () => {
    const { check } = lumenCheck();
    judgeBAnswers(check.id);
    const input = buildSynthesisInput(db, check.id)!;
    const [ok, late, live] = input.answers;
    expect(ok).toMatchObject({ id: DEMO_IDS.answers.seedOk, insiderName: "Noor Haddad", daysToPay: 42, dealtWith: "Lumen Skincare", live: false });
    expect(late).toMatchObject({ id: DEMO_IDS.answers.seedLate, insiderName: "Tessa Okafor", daysToPay: 97, dealtWith: "Glow Agency", again: "no" });
    expect(live).toMatchObject({
      id: DEMO_IDS.answers.judgeB,
      insiderName: "Judge B",
      rateRange: "$1,500-$2,000",
      daysToPay: "46-75 days (net-60)",
      contact: "Dana, brand partnerships",
      dealtWith: "Lumen Skincare",
      live: true,
    });
    expect(input.context.liveAnswerIds).toEqual([DEMO_IDS.answers.judgeB]);
    expect(input.context.mutualName).toBe("Judge A");
    const citable = listCitableIdsForCheck(db, check.id);
    for (const id of [...input.answers.map((a) => a.id), ...input.evidence.map((e) => e.id)]) expect(citable.has(id)).toBe(true);
    expect(citable.size).toBe(input.answers.length + input.evidence.length);
  });

  it("is deterministic across two fresh seeded DBs (cache keys match)", () => {
    const build = (d: Db) => {
      const { check } = createCheckWithRoutes(d, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal" });
      const route = listRoutesForCheck(d, check.id)[0];
      insertAnswer(d, { id: answerIdForInsider(d, route.insider_id), routeId: route.id, again: "yes", daysToPayLabel: "30-45 days" });
      return buildSynthesisInput(d, check.id);
    };
    const first = build(db);
    const other = openTempDb();
    try {
      resetAndSeed(other.db);
      expect(build(other.db)).toEqual(first);
    } finally {
      other.cleanup();
    }
  });
});

describe("other builders", () => {
  it("buildCheckOfferInput uses the stored or given offer text and the demo public facts", () => {
    const { check } = lumenCheck();
    expect(buildCheckOfferInput(db, check.id)).toBeNull(); // no offer text yet
    const input = buildCheckOfferInput(db, check.id, { offerText: "  Pay a $149 starter fee  " })!;
    expect(CheckOfferInputSchema.parse(input)).toBeTruthy();
    expect(input.offerText).toBe("Pay a $149 starter fee");
    expect(input.publicFacts).toEqual(DEMO_PUBLIC_FACTS);
    expect(input.answers).toEqual(buildSynthesisInput(db, check.id)!.answers);

    const withOffer = lumenCheck("Stored offer").check;
    expect(buildCheckOfferInput(db, withOffer.id)!.offerText).toBe("Stored offer");
  });

  it("buildDraftIntroInput names requester, mutual and insider for a route", () => {
    const { routes } = lumenCheck();
    const input = buildDraftIntroInput(db, routes[0].id)!;
    expect(DraftIntroInputSchema.parse(input)).toBeTruthy();
    expect(input).toEqual({
      requester: { name: "Riley Moreau", niche: "beauty" },
      mutual: { name: "Judge A" },
      insider: { name: "Judge B" },
      goal: "paid reel deal with Lumen Skincare",
    });
    expect(buildDraftIntroInput(db, "rt_nope")).toBeNull();
  });

  it("buildBrandRef includes the agency as related", () => {
    const ref = buildBrandRef(db, SEED_IDS.lumen)!;
    expect(BrandRefSchema.parse(ref)).toBeTruthy();
    expect(ref).toEqual({
      name: "Lumen Skincare",
      domain: "lumenskincare.example",
      kind: "brand",
      related: [{ name: "Glow Agency", domain: "glowagency.example", kind: "agency" }],
    });
    expect(buildBrandRef(db, "br_kettle")).toEqual({ name: "Kettle & Crumb", domain: "kettleandcrumb.example", kind: "brand" });
    expect(buildBrandRef(db, "nope")).toBeNull();
  });
});
