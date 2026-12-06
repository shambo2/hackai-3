// QA gaps for Stripe invoices on /connect: the busy guard (one import at a time), the
// per-process import cap, the status route never echoing the key, and the full Lumen
// fingerprint (lumen-baseline.json) still matching after an import that hits Lumen.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiError } from "@/lib/api/contracts";
import { listRoutesForCheck } from "@/lib/db";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { listCitableIdsForCheck } from "@/lib/db/queries";
import { createCheck } from "@/lib/server/create-check";
import { buildSnapshot } from "@/lib/server/snapshot";
import { resetStripeImportLimitsForTests, STRIPE_IMPORTS_PER_PROCESS } from "@/lib/server/stripe-import";
import {
  buildBrandRef,
  buildDraftIntroInput,
  buildSynthesisInput,
  listCitableIdsForOfferCheck,
  publicFactsForBrand,
} from "@/lib/server/synthesis-input";
import { insiderContext } from "@/lib/server/views";
import { POST as stripeImport } from "../connect/stripe/import/route";
import { GET as stripeStatus } from "../connect/stripe/status/route";
import { body, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const TEST_KEY = "sk_" + "test_" + "qaGapTestKeyNotReal0000";
const DAY = 86_400;
const T0 = 1_760_000_000;
const DUE = T0 + 30 * DAY;
const LUMEN_INVOICES = [
  { id: "in_q1", status: "paid", customer_email: "billing@lumenskincare.example", created: T0, due_date: DUE, status_transitions: { paid_at: DUE + 40 * DAY } },
  { id: "in_q2", status: "open", customer_email: "billing@lumenskincare.example", created: T0, due_date: DUE, status_transitions: { paid_at: null } },
];

let env: TestEnv;
let savedKey: string | undefined;
beforeEach(() => {
  savedKey = process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY = TEST_KEY;
  env = setupApiTest();
  resetStripeImportLimitsForTests();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  if (savedKey === undefined) delete process.env.STRIPE_SECRET_KEY;
  else process.env.STRIPE_SECRET_KEY = savedKey;
  resetStripeImportLimitsForTests();
  await env.restore();
});

/** True for the test-clock list call (answered empty; these tests count invoice-list calls). */
const isClockCall = (url: string) => url.includes("/v1/test_helpers/test_clocks");
const NO_CLOCKS = () => Response.json({ object: "list", data: [], has_more: false });
const invoiceCalls = (f: { mock: { calls: unknown[][] } }) => f.mock.calls.filter(([u]) => !isClockCall(String(u))).length;

const stubStripe = () => {
  const f = vi.fn(async (url: string) => (isClockCall(url) ? NO_CLOCKS() : Response.json({ object: "list", data: LUMEN_INVOICES, has_more: false })));
  vi.stubGlobal("fetch", f);
  return f;
};

describe("Stripe import guards (QA)", () => {
  it("a second import while one is running gets 409 conflict; Stripe is called once", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = vi.fn(async (url: string) => {
      if (isClockCall(url)) return NO_CLOCKS();
      await gate;
      return Response.json({ object: "list", data: LUMEN_INVOICES, has_more: false });
    });
    vi.stubGlobal("fetch", f);
    const first = stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    // Let the first request reach the fetch.
    await vi.waitFor(() => expect(invoiceCalls(f)).toBe(1));
    const second = await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    expect(second.status).toBe(409);
    expect((await body<ApiError>(second)).error.code).toBe("conflict");
    release();
    expect((await first).status).toBe(200);
    expect(invoiceCalls(f)).toBe(1);
    // Busy flag is cleared afterwards.
    expect((await stripeImport(postReq("/api/connect/stripe/import", {}, presenter))).status).toBe(200);
  });

  it(`stops after ${STRIPE_IMPORTS_PER_PROCESS} imports per process with rate_limited`, async () => {
    const f = stubStripe();
    for (let i = 0; i < STRIPE_IMPORTS_PER_PROCESS; i++) {
      expect((await stripeImport(postReq("/api/connect/stripe/import", {}, presenter))).status).toBe(200);
    }
    const over = await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    expect((await body<ApiError>(over)).error.code).toBe("rate_limited");
    expect(over.status).toBeGreaterThanOrEqual(400);
    expect(invoiceCalls(f)).toBe(STRIPE_IMPORTS_PER_PROCESS);
  });

  it("status with a configured key never contains the key", async () => {
    stubStripe();
    await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    const text = await (await stripeStatus(getReq("/api/connect/stripe/status", presenter))).text();
    expect(text).toContain('"configured":true');
    expect(text).not.toContain(TEST_KEY);
    expect(text).not.toContain("sk_test");
  });

  it("an import counts an open invoice past due as overdue (hand-checked)", async () => {
    stubStripe();
    const res = await stripeImport(postReq("/api/connect/stripe/import", {}, presenter));
    const r = await body<{ brands: { brandId: string; invoices: number; paid: number; unpaid: number; overdue: number; avgDaysLate: number | null; detail: string }[] }>(res);
    expect(r.brands).toHaveLength(1);
    expect(r.brands[0]).toMatchObject({ brandId: SEED_IDS.lumen, invoices: 2, paid: 1, unpaid: 1, overdue: 1, avgDaysLate: 40 });
    expect(r.brands[0].detail).toBe("Invoice evidence: 2 invoices to Lumen Skincare, paid 40 days after due, 1 unpaid, 1 past due (from Stripe)");
  });
});

// Same fingerprint as lumen-regression.test.ts, taken AFTER an import that matches Lumen.
function normalise(value: unknown): unknown {
  const seen = new Map<string, string>();
  const json = JSON.stringify(value, (key, v: unknown) => {
    if (key === "token_mutual" || key === "token_insider" || key === "token") return v === null ? null : "<token>";
    return v;
  });
  const replaced = json.replace(/\b(chk|rt|ans|bi)_[A-Za-z0-9_-]{12}(?![A-Za-z0-9_-])/g, (m) => {
    if (!seen.has(m)) seen.set(m, `<${m.split("_")[0]}#${seen.size + 1}>`);
    return seen.get(m)!;
  });
  return JSON.parse(replaced) as unknown;
}

describe("Lumen baseline after a Stripe import (QA)", () => {
  it("the full Lumen fingerprint still matches lumen-baseline.json", async () => {
    stubStripe();
    expect((await stripeImport(postReq("/api/connect/stripe/import", {}, presenter))).status).toBe(200);
    vi.unstubAllGlobals();

    const now = new Date(DEMO_NOW);
    const db = env.db;
    const checkId = await createCheck(db, { brand: "Lumen Skincare", goal: "paid reel deal" }, now);
    const routes = listRoutesForCheck(db, checkId);
    const ctx = insiderContext(db, SEED_IDS.lumen, now);
    const snapshot = buildSnapshot(db, checkId);
    const fingerprint = normalise({
      insiderScores: ctx.scores,
      familyIds: ctx.familyIds,
      routes: routes.map((r) => ({ insider: r.insider_id, path: r.path_json, score: r.score, status: r.status, deadline: r.deadline_at })),
      snapshot,
      mapNodeIds: snapshot?.graph.nodes.map((n) => n.id) ?? [],
      mapLinkIds: snapshot?.graph.links.map((l) => l.id) ?? [],
      evidenceIds: snapshot?.insiders.flatMap((i) => i.evidence.map((e) => e.id)) ?? [],
      brandRef: buildBrandRef(db, SEED_IDS.lumen),
      publicFacts: publicFactsForBrand(db, SEED_IDS.lumen),
      synthesisInput: buildSynthesisInput(db, checkId),
      introInputs: routes.map((r) => buildDraftIntroInput(db, r.id)),
      citable: [...listCitableIdsForCheck(db, checkId)].sort(),
      citableOffer: [...listCitableIdsForOfferCheck(db, checkId)].sort(),
    });
    const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "lumen-baseline.json"), "utf8")) as { fingerprint: unknown };
    expect(fingerprint).toEqual(baseline.fingerprint);
  });
});
