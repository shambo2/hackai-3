import "server-only";
/**
 * Public API of the LLM layer (server-only: uses node:crypto and the OpenAI SDK).
 * Client components should import types/schemas from "@/lib/llm/schemas" instead.
 */
export {
  parseTarget,
  designQuestions,
  matchEvidence,
  synthesizeBrief,
  checkOffer,
  draftIntro,
  synthesizeManagerBrief,
  checkManagerOffer,
  draftReferralIntro,
  draftManagerIntro,
  LLM_CALL_SPECS,
  MANAGER_CALL_SPECS,
} from "./calls";
export { configureLlm, resetLlmRuntime, getLlmRuntime, type LlmRuntime, type CallName } from "./engine";
export { MemoryLlmCache, SqliteLlmCache, cacheKey, canonicalJson, LLM_CACHE_TABLE_SQL, type LlmCache } from "./cache";
export { readLlmConfig, DEFAULT_MODEL, DEFAULT_MODEL_FAST, type LlmConfig } from "./config";
export { LlmError, isLlmError, type LlmErrorCode } from "./errors";
export type { ChatTransport, ChatRequest, ChatResponse } from "./client";
export {
  DEMO_IDS,
  DEMO_CITATION_IDS,
  DEMO_ENTITIES,
  DEMO_OFFER_TEXT,
  DEMO_UNSOURCED_ID,
  DEMO_MANAGER_IDS,
  DEMO_MANAGER_ENTITIES,
  DEMO_MANAGER_OFFER_TEXT,
} from "./demo-ids";
export * from "./schemas";
