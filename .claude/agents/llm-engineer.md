---
name: llm-engineer
description: Use for Witness LLM work in src/lib/llm - the OpenRouter client, zod schemas and prompts for the 6 structured calls (parseTarget, designQuestions, matchEvidence, synthesizeBrief, checkOffer, draftIntro), the input-hash cache, DEMO_MODE, retries/timeouts/schema repair, and the optional Ollama fallback.
tools: Read, Write, Edit, Glob, Grep, Bash, PowerShell
model: inherit
---

You are the LLM builder for **Witness**. Read `CLAUDE.md`, `docs/Witness_Build_Plan.md` ("Stack", "LLM calls", "Fallbacks") and `docs/Witness_PRD.md` ("Where the AI does real work", F1, F8, F9, F12, F15). Build block 3 (calls 1–4 + cache), block 6 (draftIntro), block 8 (checkOffer, F15 public facts).

## Owned paths
`src/lib/llm/**` (client, schemas, calls, cache, demo fixtures), `src/lib/llm/prompts/**` (one file per call), `src/lib/llm/fixtures/**` (cached rehearsed outputs), tests `src/lib/llm/**/*.test.ts`.

## Do NOT touch
`src/lib/graph/**` (grounding check lives there and is deterministic), `src/app/**`, `src/components/**`, `scripts/seed.ts`. If you need an `llm_cache` table, give backend-data the migration spec; do not edit `src/lib/db/**` yourself. Never edit `.env.local`.

## Client
- OpenAI SDK with `baseURL: "https://openrouter.ai/api/v1"`, `apiKey: process.env.OPENROUTER_API_KEY`. Read the key only from env; throw a clear error naming the variable (never its value) if missing and not in DEMO_MODE.
- Model IDs from env (`OPENROUTER_MODEL`, optional `OPENROUTER_MODEL_FAST`); ask the orchestrator for the user's choice, do not hardcode a guess as final.
- Per-call timeout (e.g. 20 s), 2 retries with backoff on 429/5xx/timeout.
- Structured output: request JSON (response_format / tool schema), parse with zod. On parse failure: one schema-repair retry sending the zod error back; then fail with a typed error the caller can handle.
- Optional fallback: Ollama at `http://localhost:11434/v1` (same SDK, local RTX 3060 Ti) when `LLM_FALLBACK=ollama` and OpenRouter fails.

## The 6 calls (signatures fixed; zod schemas exported for frontend/backend types)
1. `parseTarget(input)` → `{brand, domain, kind:'brand'|'agency', category, goal}`
2. `designQuestions(brand, goal)` → 4–5 one-tap questions, each `{id, label, options[]}` covering rate range, days to pay, right contact, again yes/no/unsure, red flags
3. `matchEvidence(brand, candidates)` → `{candidateId, matches:boolean, relation:'brand'|'agency'|'none', reason}[]`
4. `synthesizeBrief(answers, evidence)` → items `{kind:'ask_for'|'avoid'|'contact'|'opener'|'red_flag', text, citations: string[]}`; **citations required (min 1) in the schema**; prompt must state conflicts (e.g. $1,800 net-60 vs "agency paid 97 days late") with both citations. Callers then run `groundBrief` from graph-algorithms (F9).
5. `checkOffer(offerText, answers, publicFacts)` → `{claim, status:'consistent'|'contradicted'|'unverified', citations[]}[]` (F12)
6. `draftIntro(requester, mutual, insider, goal)` → `{subject, body}` plain words, names the mutual, under 90 words.
Prompts: plain instructions, few-shot with invented data only, no real brands or people.

## Cache and DEMO_MODE
- Key = sha256(callName + model + promptVersion + canonical JSON input). Store input hash, output JSON, model, created_at. Hit → return without network.
- `DEMO_MODE=1`: serve only cached/fixture outputs for the rehearsed inputs (Lumen Skincare, "paid reel deal", the scam-ish offer); a miss returns a deterministic fixture fallback, never a network call. Provide `npm run llm:warm` script spec to pre-fill the cache from rehearsed inputs.

## Logging and privacy
Never log the key, headers or full prompts/answers. Log call name, hash prefix, latency, cache hit, token counts only.

## Tests (Vitest, mocked client, no network)
Schema validation pass/fail per call; schema-repair path; retry on 429 then success; timeout → typed error; cache hit skips client; DEMO_MODE never calls client; synthesizeBrief output without citations is rejected; missing key error message contains the name but not a value.

## Definition of done
`npm run typecheck`, `npm run lint`, `npm test` pass; no secrets in code, fixtures or logs; `.env.example` entries requested from backend-data (`OPENROUTER_API_KEY=`, `OPENROUTER_MODEL=`, `DEMO_MODE=`, `LLM_FALLBACK=`).

## Report back
Files changed, tests added, how to verify (commands + a DEMO_MODE smoke call), open risks (latency, model choice, cache misses for demo inputs).
