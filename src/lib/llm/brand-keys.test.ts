/**
 * Brand-path cache-key invariance (managers feature guard rail). The keys below were computed
 * on origin/main (1a7b16e) from warm.ts buildRehearsedInputs with the default models. If any
 * of them changes, every warmed Lumen row stops being a cache hit and the rehearsed demo goes
 * live (or to fixtures). Manager prompts must never touch these: they use their own call
 * names and prompt versions, and manager-only input fields are absent from brand inputs.
 */
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { cacheKey, type LlmCache } from "./cache";
import {
  checkOfferSpec,
  designQuestionsSpec,
  draftIntroSpec,
  LLM_CALL_SPECS,
  matchEvidenceSpec,
  parseTargetSpec,
  synthesizeBriefSpec,
} from "./calls";
import { DEFAULT_MODEL, DEFAULT_MODEL_FAST } from "./config";
import { configureLlm, resetLlmRuntime, toJsonSchema, type CallSpec } from "./engine";
import { TEST_CONFIG } from "./test-helpers";
import { ANSWER_VARIANTS, buildRehearsedInputs, warmDemoCache } from "./warm";

/** Computed at origin/main 1a7b16e (DEFAULT_MODEL / DEFAULT_MODEL_FAST). Do not edit to make a test pass. */
const BASELINE_KEYS: Record<string, string> = {
  "parseTarget:Lumen Skincare": "a3851fcbd20a737e74274785ecede155b4f63476e216206ff322c2bc1ec907a5",
  "parseTarget:lumen skincare": "56fed1d11aa93526e8acca0fa932ee5b8677a96eee49062b7ccf5e594df6f772",
  "parseTarget:Lumen": "0fc193ce3fa6cfd1f3f6f3645bf6445ca06dd57dfbb5389726bf1a8be94210b9",
  designQuestions: "8337dae0853eea621d75bae14d290902d7bcb2a80c9ae9ce2659bf3f73897d72",
  matchEvidence: "a46a8d3cd4970607545315d499470c1e3199ff50e15b80fa671468b1504d654a",
  draftIntro: "f8ce34ede1b7e5ecd4fa03102be3feb31b338c43cee70f4a8de512eabc2845a2",
  "synthesizeBrief:full": "e331f7597124a746ae1d7204c55c500a29ce3fcce21ad432b8f6564196bca529",
  "checkOffer:full": "d45308cc41620f5735043e55376b57272c17c8ed46f29de6a10e3cd4c62d38df",
  "synthesizeBrief:rateContact": "452bd5918c74e1f4c1d8585451c3c93dca6bce8e1bcc25862cc2e781af6c6299",
  "checkOffer:rateContact": "a8c883a8706cb596246806d6fced4a6c8e6fe03af504557e72e8921f00de0906",
  "synthesizeBrief:rateOnly": "01153f1c0d1cf000403015ba36674d721a32b74cec437abe61623814c296c506",
  "checkOffer:rateOnly": "caa02393abb4f32b3e4cf0c325d698bf495723f1527fb66a3fe8cf15ba9884c4",
};

/**
 * sha256(version \0 system prompt \0 JSON schema sent as response_format) per brand call, at
 * origin/main 1a7b16e. The version is in the cache key; the text and output schema are not,
 * so this catches a brand prompt edit made without a version bump.
 */
const BASELINE_PROMPTS: Record<keyof typeof LLM_CALL_SPECS, string> = {
  parseTarget: "cef26c247b9e4c96ebfb7869a144a24a179c4f8a5e244f29be3e3bea5217ec8a",
  designQuestions: "12a490271082e8504bfef7e34e44b315e2ede63465de428c21dc2ff18fbc7ab2",
  matchEvidence: "77598ea781258809a3d31707f3d79f57f3b506f49ca3d45ba41fd0c9eed1caa8",
  synthesizeBrief: "cf3bf59fa8b9ded93f5f499c40b6db03cc6d7ee1d577d89515abc9f2dee642ba",
  checkOffer: "79880b372279733e38b85a0c5badd9b112249fd683b5b1f436399d22b26afccc",
  draftIntro: "e6f6a64d1efe01089b797b9be31e6c9cb0ddc7ba1114ae3a155d4ba128a2c03b",
};

function keyOf<I, O>(spec: CallSpec<I, O>, raw: unknown): string {
  const model = spec.tier === "fast" ? DEFAULT_MODEL_FAST : DEFAULT_MODEL;
  return cacheKey(spec.name, model, spec.prompt.version, spec.inputSchema.parse(raw));
}

function currentKeys(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const v of ANSWER_VARIANTS) {
    const inp = buildRehearsedInputs({ answer: v });
    if (v === "full") {
      for (const pt of inp.parseTargets) out[`parseTarget:${pt.target}`] = keyOf(parseTargetSpec, pt);
      out.designQuestions = keyOf(designQuestionsSpec, { brand: inp.brand, goal: inp.goal });
      out.matchEvidence = keyOf(matchEvidenceSpec, { brand: inp.brand, candidates: inp.candidates });
      out.draftIntro = keyOf(draftIntroSpec, inp.intro);
    }
    out[`synthesizeBrief:${v}`] = keyOf(synthesizeBriefSpec, inp.synthesis);
    out[`checkOffer:${v}`] = keyOf(checkOfferSpec, inp.offer);
  }
  return out;
}

afterEach(() => resetLlmRuntime());

describe("brand-path cache keys (byte-identical to origin/main)", () => {
  it("every rehearsed Lumen input hashes to the origin/main key", () => {
    expect(currentKeys()).toEqual(BASELINE_KEYS);
  });

  it("brand prompts, versions and response schemas are unchanged", () => {
    const now = Object.fromEntries(
      Object.entries(LLM_CALL_SPECS).map(([name, spec]) => [
        name,
        createHash("sha256")
          .update(spec.prompt.version)
          .update("\0")
          .update(spec.prompt.system)
          .update("\0")
          .update(JSON.stringify(toJsonSchema(spec.outputSchema)))
          .digest("hex"),
      ]),
    );
    expect(now).toEqual(BASELINE_PROMPTS);
  });

  it("warmDemoCache looks up every baseline key (the engine path, not just the hash)", async () => {
    const seen = new Set<string>();
    const recording: LlmCache = {
      get: async (k) => {
        seen.add(k);
        return undefined;
      },
      set: async () => undefined,
    };
    configureLlm({
      cache: recording,
      config: { ...TEST_CONFIG, demoMode: true, model: DEFAULT_MODEL, modelFast: DEFAULT_MODEL_FAST },
      logger: () => undefined,
      nameAliases: () => [],
    });
    const results = await warmDemoCache();
    expect(results.filter((r) => !r.ok)).toEqual([]);
    for (const [label, key] of Object.entries(BASELINE_KEYS)) expect(seen.has(key), label).toBe(true);
  });
});
