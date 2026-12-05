# Witness — HackAI 3.0 Toronto

Solo hackathon build. **Submission deadline: Sun Dec 6, 2026, 4:00 PM ET (target 3:00 PM).**
Source of truth, in priority order:

1. `docs/Witness_PRD.md` — what to build (features F1–F16, demo script, judge objections)
2. `docs/Witness_Build_Plan.md` — stack, data model, algorithms, routes, build order, cut order
3. `docs/HackAI_Context.md` — event rules (no Stan extension, invented names, public repo)
4. `docs/Witness_Stan_Addon.md` — **only** if organizers approve; never a dependency

If code and docs disagree, the docs win unless the user says otherwise. Record any deliberate deviation in `docs/DECISIONS.md`.

## Orchestration protocol

The main session is the **orchestrator** (full brief: `.claude/agents/orchestrator.md`; run `claude --agent orchestrator` to make it the main thread explicitly). It plans, delegates, integrates and enforces gates. It does not skip gates to save time; it cuts scope instead (cut order below).

### Builder agents (write code)

| Agent | Owns |
| --- | --- |
| `backend-data` | Next.js API routes, SQLite schema/migrations, seed data, event bus + SSE, events table, admin reset/replay |
| `graph-algorithms` | Insider scoring, Dijkstra path finder, route ranking, rerouting timers, grounding check — pure functions + unit tests |
| `llm-engineer` | OpenRouter client, zod schemas, the 6 structured calls, response cache, `DEMO_MODE` |
| `ui-designer` | Design system: tokens, typography, color, motion, component look; the "Best Design" bar |
| `frontend-engineer` | Pages (`/`, `/check/[id]`, `/f`, `/a`, `/brief`, `/join`, `/admin`), graph view, SSE client, mobile pages |
| `demo-ops` | Cloudflare Tunnel, QR join, `/admin` fallbacks, rehearsal scripts, screen-recording fallback |
| `launch-writer` | README, Devpost write-up, "Built with" list, Build-in-Public posts, video script |

### Quality agents (run throughout, never write feature code)

| Agent | When |
| --- | --- |
| `qa-engineer` | After **every** builder task: typecheck, lint, unit tests, build, plus new tests for what changed |
| `ui-reviewer` | After every task that touches UI: real browser (Playwright), desktop + 375px mobile, screenshots, a11y, empty/error/loading states |
| `security-privacy` | After any change to env, API routes, data handling, seed data, or deps; before every merge to main |
| `product-judge` | End of each build block: scores the app against the brief, PRD scope and the 4-minute demo as a judge would |
| `merge-reviewer` | Before **every** merge to `main`: full diff review, verdict APPROVE / REQUEST_CHANGES |

### Gates (non-negotiable)

1. Builder finishes → `qa-engineer` passes → (UI touched) `ui-reviewer` passes → (sensitive area) `security-privacy` passes.
2. A failing gate goes back to the same builder with the exact findings. Max 3 loops, then escalate to the user.
3. Work happens on branches `block/<n>-<slug>` or `fix/<slug>`. Never commit directly to `main`.
4. Merge to `main` only via `/merge-main`: local `merge-reviewer` verdict + green GitHub checks (`ci`, `secret-scan`, optional `claude-review`).
5. End of each build block: `product-judge` scores it; its top 3 gaps feed the next block's plan.

### Parallelism

Run independent builders in parallel only when their files don't overlap (e.g. `graph-algorithms` on `src/lib/graph/**` while `llm-engineer` works in `src/lib/llm/**`). Use `isolation: "worktree"` when two writers run at once. Quality agents can always run in parallel with each other.

## Keep it simple (user directive, applies to everything)

The user wants the product **not too complicated, smooth and straightforward**.

- **Product:** every screen has one obvious next step. A judge or creator should get it in 5 seconds without explanation. Minimal fields: brand + goal is enough to start; everything else is optional or hidden. Mobile pages are one tap. Plain words, no jargon ("insider", "path" only if the screen explains itself). Fewer, clearer elements beat more features. If a feature makes the main flow harder to follow, cut or hide it.
- **Code:** the simplest thing that works. No speculative abstractions, no extra layers, no config nobody asked for. Prefer deleting code to adding it.
- **Reviewers** (ui-reviewer, product-judge, merge-reviewer) flag unnecessary complexity as a finding, in the product and in the code.
- **Process:** gates are proportional. A small fix is verified by its builder plus one QA run; full ui/security re-runs only when their area materially changed. Docs-only commits never re-trigger gates. Polish goes to the backlog instead of another loop.

## Engineering rules

- **Product name is not final.** "Witness" is a working name. The user-facing name, tagline and short description live ONLY in `src/config/brand.ts` (`BRAND.name`, `BRAND.tagline`, `BRAND.description`) and are imported everywhere: page titles, metadata, copy, OG images, emails, QR pages. Never hard-code the name in UI text, package names, DB names, routes or env vars. Docs and agent files may say "Witness" until the user picks a name.

- TypeScript strict. No `any` without a comment saying why.
- Scoring, path-finding, ranking, rerouting and grounding are **deterministic code**, never the LLM.
- Every LLM call: zod schema, cached by input hash, works offline in `DEMO_MODE`.
- Every brief line cites an answer/evidence ID or is dropped (F9).
- Seed data: invented names only. No real people, brands or emails.
- Secrets live in `.env.local` only. Never print, log or commit a key. `.env.example` lists names with empty values.
- Mobile pages (`/f`, `/a`, `/join`) must work one-handed on a 375px phone over a tunnel.
- Never cut F3–F10. Cut order if behind: F16 → F13/F14 → F15 → F12.

## Commands (once scaffolded)

```
npm run dev        # Next.js dev server
npm run typecheck  # tsc --noEmit
npm run lint
npm test           # vitest
npm run build
npm run seed       # reset + seed SQLite
```
