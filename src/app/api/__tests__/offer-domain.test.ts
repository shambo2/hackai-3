// Offer check + domain registration lines (src/lib/server/domain-age.ts): the Lumen sample
// makes zero RDAP calls; a real domain adds one code-built, cited line after the model's
// claims without touching the model's input. Zero real network: fetch is mocked or stubbed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, BriefPageSchema, type BoardSnapshot } from "@/lib/api/contracts";
import { configureLlm, readLlmConfig, type ChatTransport } from "@/lib/llm";
import { DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { dataBlocksOf } from "@/lib/llm/test-helpers";
import { submitOffer } from "@/lib/server/offer";
import { domainFactId, type FetchLike } from "@/lib/server/domain-age";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { GET as briefGet } from "../brief/[id]/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await env.restore();
});

const NOW = new Date("2026-12-06T15:00:00.000Z");
const daysBefore = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

async function newCheck(): Promise<string> {
  const res = await createCheck(postReq("/api/checks", { brand: "Lumen Skincare", goal: "paid reel deal" }, presenter));
  expect(res.status).toBe(201);
  return (await body<{ checkId: string }>(res)).checkId;
}
async function snapshot(checkId: string): Promise<BoardSnapshot> {
  return BoardSnapshotSchema.parse(await body(await getCheck(getReq(""), ctx({ id: checkId }))));
}

function rdapFetch(dates: Record<string, string>) {
  return vi.fn<FetchLike>(async (url) => {
    const domain = url.pathname.split("/").pop()!;
    if (!dates[domain]) return new Response("", { status: 404 });
    return new Response(JSON.stringify({ events: [{ eventAction: "registration", eventDate: dates[domain] }] }), { status: 200 });
  });
}

/** A live fake model for checkOffer that records what it was sent. */
function fakeModel(claims: unknown[]) {
  const seen: Record<string, unknown>[] = [];
  const t: ChatTransport = {
    provider: "openrouter",
    modelFor: () => "test-model",
    chat: async (req) => {
      seen.push(dataBlocksOf(req));
      return { content: JSON.stringify({ claims }) };
    },
  };
  configureLlm({ config: { ...readLlmConfig(), demoMode: false, apiKey: "test-key-not-real", retries: 0 }, transports: { primary: t } });
  return seen;
}

describe("offer check: domain registration line", () => {
  it("the Lumen sample offer makes zero RDAP calls and adds no domain line", async () => {
    const global = vi.fn();
    vi.stubGlobal("fetch", global);
    const checkId = await newCheck();
    const res = await offer(postReq("", { offerText: DEMO_OFFER_TEXT }, presenter), ctx({ id: checkId }));
    expect(res.status).toBe(200);
    expect(global).not.toHaveBeenCalled();
    // Same text through submitOffer with an injected fetch: still never called.
    const injected = rdapFetch({});
    const flags = await submitOffer(env.db, await newCheck(), DEMO_OFFER_TEXT, () => NOW, { domainLookup: { fetchImpl: injected } });
    expect(injected).not.toHaveBeenCalled();
    expect(flags.some((f) => f.citations.some((c) => c.id.startsWith("pf_domain_")))).toBe(false);
    expect(env.db.prepare("SELECT COUNT(*) FROM domain_lookups").pluck().get()).toBe(0);
  });

  it("a young real domain adds a Contradicted line citing the registration record, after the model's claims", async () => {
    const checkId = await newCheck();
    const seen = fakeModel([{ claim: "Paid $900 for one reel", status: "unverified", citations: [], reason: "No insider named a rate yet." }]);
    const fetchImpl = rdapFetch({ "brandname-collabs.com": daysBefore(16) });
    const text = "Hi, we'd love a reel for $900. Reply to deals@brandname-collabs.com";
    const flags = await submitOffer(env.db, checkId, text, () => NOW, { domainLookup: { fetchImpl } });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(flags).toHaveLength(2);
    expect(flags[0].claim).toBe("Paid $900 for one reel");
    expect(flags[1]).toMatchObject({
      claim: "Offer gives an email at brandname-collabs.com",
      status: "contradicted",
      reason: "brandname-collabs.com was registered 16 days ago, on 2026-11-20. A domain this new is a common sign of a fake offer.",
      citations: [{
        id: domainFactId("brandname-collabs.com"),
        kind: "post",
        kindLabel: "Public source",
        label: "Public source: domain registration record",
        excerpt: "brandname-collabs.com was registered on 2026-11-20 (16 days before this offer).",
      }],
    });
    // The model never saw the domain fact: its input (and so its cache key) is unchanged.
    expect(JSON.stringify(seen)).not.toMatch(/collabs.com was registered|pf_domain_|2026-11-20|domain registration record/);

    // On the board and on the shared brief page, through the stored offer.flag events.
    const s = await snapshot(checkId);
    expect(s.offerFlags.map((f) => f.claim)).toEqual(["Paid $900 for one reel", "Offer gives an email at brandname-collabs.com"]);
    const page = BriefPageSchema.parse(await body(await briefGet(getReq(""), ctx({ id: checkId }))));
    expect(page.offerFlags.at(-1)?.citations[0]?.label).toBe("Public source: domain registration record");
    // The AI strip describes only the model's step.
    expect(s.aiSteps.find((a) => a.step === "checkOffer")?.details).toHaveLength(1);
  });

  it("an old domain is a neutral Unverified line; a second paste reads the cache", async () => {
    const checkId = await newCheck();
    fakeModel([{ claim: "Paid $900 for one reel", status: "unverified", citations: [], reason: "No insider named a rate yet." }]);
    const fetchImpl = rdapFetch({ "old-brand.com": "1997-09-15T04:00:00Z" });
    const text = "Apply at https://www.old-brand.com/creators for a $900 reel.";
    const [, line] = await submitOffer(env.db, checkId, text, () => NOW, { domainLookup: { fetchImpl } });
    expect(line).toMatchObject({ claim: "Offer links to the domain old-brand.com", status: "unverified" });
    expect(line.reason).toBe("old-brand.com was registered on 1997-09-15, 29 years ago. Its age alone doesn't prove who sent the offer.");
    await submitOffer(env.db, checkId, text, () => NOW, { domainLookup: { fetchImpl } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("a lookup that hangs never delays the check past the budget or shows an error", async () => {
    const checkId = await newCheck();
    fakeModel([{ claim: "Paid $900 for one reel", status: "unverified", citations: [], reason: "No insider named a rate yet." }]);
    const fetchImpl = vi.fn<FetchLike>(() => new Promise(() => {}));
    const t0 = Date.now();
    const flags = await submitOffer(env.db, checkId, "Reply to a@slow-host.com", () => NOW, { domainLookup: { fetchImpl, budgetMs: 40 } });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(flags.map((f) => f.claim)).toEqual(["Paid $900 for one reel"]);
  });

  it("a failed model call still fails the check the same way (no domain-only result)", async () => {
    const checkId = await newCheck();
    const fetchImpl = rdapFetch({ "brandname-collabs.com": daysBefore(16) });
    // DEMO_MODE has no fixture for this text -> llm_unavailable.
    await expect(submitOffer(env.db, checkId, "Reply to deals@brandname-collabs.com", () => NOW, { domainLookup: { fetchImpl } })).rejects.toMatchObject({ code: "llm_unavailable" });
  });
});
