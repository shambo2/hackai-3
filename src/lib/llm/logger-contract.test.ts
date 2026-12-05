/**
 * Contract that src/lib/server/ai-steps.ts relies on to label "what the AI did" (ai.step
 * source): every successful call logs exactly one `outcome: "ok"` event, before the call
 * resolves, whose provider is "cache", "demo" or the transport that produced the output.
 * Failed calls log no "ok" event. Retries/repairs log other outcomes only.
 */
import { afterEach, describe, expect, it } from "vitest";
import { parseTarget } from "./calls";
import { resetLlmRuntime } from "./engine";
import type { LlmLogEvent } from "./logger";
import { mockTransport, setupRuntime } from "./test-helpers";

afterEach(() => resetLlmRuntime());

const TARGET = { brand: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare", goal: "paid reel deal" };
const INPUT = { target: "Lumen Skincare", goal: "paid reel deal" };

/** Runs one call and returns the "ok" events logged before it resolved. */
async function okEventsDuring(logs: LlmLogEvent[], run: () => Promise<unknown>): Promise<LlmLogEvent[]> {
  const start = logs.length;
  await run();
  return logs.slice(start).filter((e) => e.outcome === "ok");
}

describe("logger contract for ai.step labelling", () => {
  it("model, then cache: one ok event each, provider = transport then cache", async () => {
    const t = mockTransport(["not json", TARGET], "openrouter"); // one repair, then ok
    const { logs } = setupRuntime({ primary: t });
    const first = await okEventsDuring(logs, () => parseTarget(INPUT));
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ call: "parseTarget", provider: "openrouter", cacheHit: false });
    expect(logs.some((e) => e.outcome === "repair")).toBe(true);

    const second = await okEventsDuring(logs, () => parseTarget(INPUT));
    expect(second).toEqual([expect.objectContaining({ provider: "cache", cacheHit: true })]);
  });

  it("DEMO_MODE fixture: one ok event with provider demo", async () => {
    const { logs } = setupRuntime({ primary: mockTransport([new Error("no network")]), config: { demoMode: true, apiKey: undefined } });
    const ok = await okEventsDuring(logs, () => parseTarget(INPUT));
    expect(ok).toEqual([expect.objectContaining({ call: "parseTarget", provider: "demo", cacheHit: false })]);
  });

  it("fallback transport: the ok event names the fallback provider", async () => {
    const primary = mockTransport([Object.assign(new Error("down"))], "openrouter");
    const fallback = mockTransport([TARGET], "ollama");
    const { logs } = setupRuntime({ primary, fallback });
    const ok = await okEventsDuring(logs, () => parseTarget(INPUT));
    expect(ok).toEqual([expect.objectContaining({ provider: "ollama" })]);
  });

  it("a failed call logs no ok event", async () => {
    const { logs } = setupRuntime({ primary: mockTransport([new Error("no network")]), config: { demoMode: true, apiKey: undefined } });
    await expect(parseTarget({ target: "Some Unknown Brand", goal: "x" })).rejects.toMatchObject({ code: "demo_miss" });
    expect(logs.filter((e) => e.outcome === "ok")).toEqual([]);
  });
});
