import { afterEach, describe, expect, it } from "vitest";
import { cacheKey } from "./cache";
import { checkOffer, designQuestions, draftIntro, matchEvidence, parseTarget, synthesizeBrief, synthesizeBriefSpec } from "./calls";
import { TransportError } from "./client";
import { readLlmConfig } from "./config";
import { extractJson, resetLlmRuntime } from "./engine";
import { LlmError } from "./errors";
import { mockTransport, setupRuntime, TEST_CONFIG } from "./test-helpers";

afterEach(() => resetLlmRuntime());

const goodTarget = { brand: "Acme Tea", domain: null, kind: "brand", category: "tea", goal: "paid video" };
const answers = [{ id: "a1", rateRange: "$700-$1,500", daysToPay: "30-45 days", note: "ask for Omar" }];
const evidence = [{ id: "e1", type: "invoice" as const, detail: "Acme Tea invoice", amountUsd: 1200, daysToPay: 38 }];
const goodBrief = { items: [{ kind: "ask_for", text: "Ask for $1,200.", citations: ["e1"] }] };

async function expectLlmError(p: Promise<unknown>, code: string): Promise<LlmError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(LlmError);
    expect((err as LlmError).code).toBe(code);
    return err as LlmError;
  }
  throw new Error(`expected LlmError(${code})`);
}

describe("happy path per call (mocked client)", () => {
  it("parseTarget returns the validated target and uses the fast model", async () => {
    const t = mockTransport([goodTarget]);
    setupRuntime({ primary: t });
    expect(await parseTarget("acme tea, paid video")).toEqual(goodTarget);
    expect(t.requests[0]?.model).toBe(TEST_CONFIG.modelFast);
    expect(t.requests[0]?.jsonSchema).toHaveProperty("type", "object");
  });

  it("designQuestions normalizes the `again` options", async () => {
    const qs = [
      { id: "rate", field: "rate_range", label: "Rate?", options: ["<$500", "$500+"] },
      { id: "pay", field: "days_to_pay", label: "Days?", options: ["<30", "30+"] },
      { id: "contact", field: "contact", label: "Who?", options: ["Brand", "Agency"] },
      { id: "again", field: "again", label: "Again?", options: ["Yes!", "Nope"] },
    ];
    setupRuntime({ primary: mockTransport([{ questions: qs }]) });
    const out = await designQuestions("Acme Tea", "paid video");
    expect(out).toHaveLength(4);
    expect(out.find((q) => q.field === "again")?.options).toEqual(["yes", "no", "unsure"]);
  });

  it("matchEvidence fills candidates the model skipped and keeps input order", async () => {
    const t = mockTransport([{ matches: [{ candidateId: "c2", matches: true, relation: "agency", reason: "payer" }] }]);
    setupRuntime({ primary: t });
    const out = await matchEvidence("Acme Tea", [
      { id: "c1", kind: "post", text: "sunrise" },
      { id: "c2", kind: "invoice_payer", text: "Leaf Agency" },
    ]);
    expect(out.map((m) => [m.candidateId, m.matches])).toEqual([
      ["c1", false],
      ["c2", true],
    ]);
  });

  it("matchEvidence repairs when the model invents a candidate id", async () => {
    const t = mockTransport([
      { matches: [{ candidateId: "zzz", matches: false, relation: "none", reason: "x" }] },
      { matches: [{ candidateId: "c1", matches: false, relation: "none", reason: "x" }] },
    ]);
    setupRuntime({ primary: t });
    await matchEvidence("Acme Tea", [{ id: "c1", kind: "post", text: "sunrise" }]);
    expect(t.requests).toHaveLength(2);
  });

  it("synthesizeBrief returns cited items and uses the quality model", async () => {
    const t = mockTransport([goodBrief]);
    setupRuntime({ primary: t });
    expect(await synthesizeBrief(answers, evidence)).toEqual(goodBrief.items);
    expect(t.requests[0]?.model).toBe(TEST_CONFIG.model);
  });

  it("checkOffer returns claims", async () => {
    const claims = [{ claim: "Net-15", status: "contradicted", citations: ["a1"], reason: "Insider got 30-45 days." }];
    setupRuntime({ primary: mockTransport([{ claims }]) });
    expect(await checkOffer("We pay net-15.", answers, [])).toEqual(claims);
  });

  it("draftIntro enforces naming the mutual and the word limit (via repair)", async () => {
    const long = Array.from({ length: 95 }, () => "word").join(" ");
    const t = mockTransport([
      { subject: "Hi", body: `Hi Jun, ${long}` },
      { subject: "Hi", body: "Hello there, could you forward this?" },
    ]);
    setupRuntime({ primary: t });
    await expectLlmError(
      draftIntro({ name: "Rae Okafor" }, { name: "Jun Park" }, { name: "Tomas Reyes" }, "paid video"),
      "schema",
    );
    const t2 = mockTransport([{ subject: "Quick forward?", body: "Hi Jun, could you forward this to Tomas? Rae" }]);
    setupRuntime({ primary: t2 });
    const ok = await draftIntro({ name: "Rae Okafor" }, { name: "Jun Park" }, { name: "Tomas Reyes" }, "paid video");
    expect(ok.body).toContain("Jun");
  });
});

describe("schema validation and repair", () => {
  it("repairs once: sends the zod problems back and succeeds", async () => {
    const t = mockTransport([{ items: [{ kind: "ask_for", text: "Ask for more.", citations: [] }] }, goodBrief]);
    const { logs } = setupRuntime({ primary: t });
    expect(await synthesizeBrief(answers, evidence)).toEqual(goodBrief.items);
    expect(t.requests).toHaveLength(2);
    const repairMsg = t.requests[1]?.messages.at(-1);
    expect(repairMsg?.role).toBe("user");
    expect(repairMsg?.content).toMatch(/citation/);
    expect(logs.some((l) => l.outcome === "repair")).toBe(true);
  });

  it("synthesizeBrief output without citations is rejected after one repair", async () => {
    const bad = { items: [{ kind: "ask_for", text: "Ask for more." }] };
    const t = mockTransport([bad, bad]);
    setupRuntime({ primary: t });
    await expectLlmError(synthesizeBrief(answers, evidence), "schema");
    expect(t.requests).toHaveLength(2);
  });

  it("non-JSON reply goes through the repair path", async () => {
    const t = mockTransport(["sure! here you go", "```json\n" + JSON.stringify(goodTarget) + "\n```"]);
    setupRuntime({ primary: t });
    expect(await parseTarget("acme")).toEqual(goodTarget);
  });

  it("invalid input is a typed error and never reaches the client", async () => {
    const t = mockTransport([goodTarget]);
    setupRuntime({ primary: t });
    await expectLlmError(parseTarget({ target: "" }), "invalid_input");
    expect(t.requests).toHaveLength(0);
  });

  it("extractJson handles fences and surrounding prose", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here: {"a":1} done')).toEqual({ a: 1 });
    expect(() => extractJson("nope")).toThrow();
  });
});

describe("retries and timeouts", () => {
  it("retries on 429 then succeeds", async () => {
    const t = mockTransport([new TransportError("rate_limit", "rate limited", 429), goodTarget]);
    const { sleeps, logs } = setupRuntime({ primary: t });
    expect(await parseTarget("acme")).toEqual(goodTarget);
    expect(t.requests).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
    expect(logs.some((l) => l.outcome === "retry" && l.errorCode === "rate_limit")).toBe(true);
  });

  it("retries on 5xx; gives up after the configured retries with a typed error", async () => {
    const t = mockTransport([new TransportError("server", "boom", 502)]);
    setupRuntime({ primary: t });
    const err = await expectLlmError(parseTarget("acme"), "upstream");
    expect(err.status).toBe(502);
    expect(t.requests).toHaveLength(2); // 1 + 1 retry
  });

  it("does not retry 4xx client errors", async () => {
    const t = mockTransport([new TransportError("client", "bad request", 400)]);
    setupRuntime({ primary: t });
    await expectLlmError(parseTarget("acme"), "upstream");
    expect(t.requests).toHaveLength(1);
  });

  it("a hanging client times out with a typed error", async () => {
    const hang = () => new Promise<never>(() => {});
    const t = mockTransport([hang]);
    setupRuntime({ primary: t, config: { timeoutMs: 20, retries: 1 } });
    await expectLlmError(parseTarget("acme"), "timeout");
    expect(t.requests).toHaveLength(2);
    expect(t.requests[0]?.signal.aborted).toBe(true);
  });

  it("falls back to Ollama when OpenRouter fails", async () => {
    const primary = mockTransport([new TransportError("server", "down", 503)], "openrouter");
    const fallback = mockTransport([goodTarget], "ollama");
    const { cache } = setupRuntime({ primary, fallback });
    expect(await parseTarget("acme")).toEqual(goodTarget);
    expect(fallback.requests[0]?.model).toBe(TEST_CONFIG.ollamaModel);
    expect(cache.size).toBe(0); // fallback output is not cached under the primary key
  });

  it("reports the primary error when the fallback also fails", async () => {
    const primary = mockTransport([new TransportError("rate_limit", "429", 429)], "openrouter");
    const fallback = mockTransport([new TransportError("network", "refused")], "ollama");
    setupRuntime({ primary, fallback });
    await expectLlmError(parseTarget("acme"), "rate_limited");
  });
});

describe("cache", () => {
  it("a cache hit skips the client", async () => {
    const t = mockTransport([goodTarget]);
    const { logs } = setupRuntime({ primary: t });
    await parseTarget("acme");
    await parseTarget({ target: "acme" });
    expect(t.requests).toHaveLength(1);
    expect(logs.filter((l) => l.cacheHit)).toHaveLength(1);
  });

  it("a pre-filled cache entry is served without any client", async () => {
    const t = mockTransport([new Error("must not be called")]);
    const { cache } = setupRuntime({ primary: t });
    const key = cacheKey(
      "synthesizeBrief",
      TEST_CONFIG.model,
      synthesizeBriefSpec.prompt.version,
      { answers, evidence },
    );
    await cache.set(key, goodBrief);
    expect(await synthesizeBrief(answers, evidence)).toEqual(goodBrief.items);
    expect(t.requests).toHaveLength(0);
  });

  it("an invalid cached value is ignored and refetched", async () => {
    const t = mockTransport([goodTarget]);
    const { cache } = setupRuntime({ primary: t });
    await parseTarget("acme");
    // overwrite the entry with garbage
    const k = cacheKey("parseTarget", TEST_CONFIG.modelFast, "parseTarget@1", { target: "acme" });
    await cache.set(k, { nope: true });
    expect(await parseTarget("acme")).toEqual(goodTarget);
    expect(t.requests).toHaveLength(2);
  });
});

describe("config and secrets", () => {
  it("missing key: error names the variable, not a value", async () => {
    setupRuntime({ config: { apiKey: undefined } });
    const err = await expectLlmError(parseTarget("acme"), "config");
    expect(err.message).toContain("OPENROUTER_API_KEY");
    expect(err.message).not.toContain(TEST_CONFIG.apiKey as string);
  });

  it("logs never contain the key or prompt text", async () => {
    const t = mockTransport([new TransportError("rate_limit", "429", 429), goodTarget]);
    const { logs } = setupRuntime({ primary: t });
    await parseTarget("secret-brand-name-xyz");
    const dump = JSON.stringify(logs);
    expect(dump).not.toContain(TEST_CONFIG.apiKey as string);
    expect(dump).not.toContain("secret-brand-name-xyz");
    for (const l of logs) {
      expect(Object.keys(l).sort()).toEqual(
        expect.arrayContaining(["call", "model", "keyPrefix", "latencyMs", "cacheHit", "outcome"]),
      );
    }
  });

  it("readLlmConfig parses env flags and defaults", () => {
    const c = readLlmConfig({ DEMO_MODE: "true", OPENROUTER_API_KEY: "  " });
    expect(c.demoMode).toBe(true);
    expect(c.apiKey).toBeUndefined();
    expect(readLlmConfig({ DEMO_MODE: "false" }).demoMode).toBe(false);
    expect(readLlmConfig({ DEMO_MODE: "1", OPENROUTER_MODEL: "x/y" }).modelFast).toBe("x/y");
  });
});
