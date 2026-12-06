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
| `security-privacy` | After any change to env, API routes, data handling, seed data, or deps; before every Full-tier merge to main (see Gate tiers) |
| `product-judge` | End of each build block: scores the app against the brief, PRD scope and the 4-minute demo as a judge would |
| `merge-reviewer` | Before **every** merge to `main`: full diff review, verdict APPROVE / REQUEST_CHANGES |

### Oversight (on top of everything)

| Agent | When |
| --- | --- |
| `overseer` | At the end of each block, once before the final demo prep (warm + golden save), and whenever something feels off. Not before each merge (user, 2026-12-06: "chomp down on reviews"). Reviews the whole process: gates actually followed, layers integrating, demo simplicity, schedule, unowned risks. Appends to `docs/OVERSIGHT.md`. A RED health stops feature work until fixed or escalated to the user. |

### Gates (non-negotiable)

1. Builder finishes → `qa-engineer`, (UI touched) `ui-reviewer`, (sensitive area) `security-privacy` and `merge-reviewer` all run **in parallel on the same sha**. All must pass before `/merge-main`.
2. A failing gate goes back to the same builder with the exact findings, all gates' findings in one fix round. After the fix, re-run on the delta: the gates that failed, `merge-reviewer`, and any gate whose area (UI; env/API/data/seed/deps) the delta touches. Gates that passed and whose area the delta doesn't touch stay valid. Max 3 loops, then escalate to the user.
3. Work happens on branches `block/<n>-<slug>` or `fix/<slug>`. Never commit directly to `main`.
4. Merge to `main` only via `/merge-main`: local `merge-reviewer` verdict + green GitHub checks (`ci`, `secret-scan`, optional `claude-review`).
5. End of each build block: `product-judge` scores it; its top 3 gaps feed the next block's plan.

### Gate tiers (user, 2026-12-05: "lighten small fixes")

Pick the tier when you plan the task; say it in the builder brief and in the PR body.

- **Small fix**: one area (one owning agent's files), roughly 50 changed lines of code or less (tests and docs don't count), and none of: DB schema/migration, API contract, LLM prompt/schema/cache key, seed data (`scripts/seed.ts`, `src/lib/db/seed-data.ts`), env/deps, build/CI config (`next.config.ts`, `tsconfig.json`, `playwright.config.ts`, `.github/**`), demo scripts (`scripts/demo/**`), scoring/path-finding/ranking/rerouting/grounding (`src/lib/graph/**`), the SSE/event bus, or a visible change to the Lumen demo path. Docs-only changes, and dev scripts outside that list, are small fixes too.
  - Gates: `qa-engineer` (typecheck, lint, unit, build, e2e **once**, affected specs plus core-flow; no e2e when the diff has no app code, only docs or dev scripts) → `merge-reviewer`. Add `ui-reviewer` only for visible copy/layout changes, scoped to the screens touched. Add `security-privacy` only if an API route or data handling changed. No `overseer` run.
- **Full**: everything else (blocks, features, anything in the list above).
  - Gates: the full chain above, run in parallel. e2e runs **once** (whole suite). Run it ×3 only when the diff touches SSE/the event bus, the phone pages (`/f`, `/a`, `/join`), the reroute timer, or an e2e spec itself (the flake-prone areas). No overseer per merge.
- If a small fix grows past the line, it becomes Full. When unsure, Full.
- **No re-review for docs/test-only deltas** (that add no `.only`/`.skip`) after a gate passed: CI (typecheck, lint, tests, build) covers them. Say so in the PR body.
- **ui-reviewer scope**: only the screens the diff touches, at 1920 and 375; add 1440 only when board layout changed.
- **Builder self-check before hand-off** (all tiers): UI builders screenshot what they changed at 1920 and 375 and run unslop on every new string; LLM builders read back real outputs. This catches review findings in the first loop instead of the third.

### Unslop all user-facing text (user directive)

Every string a person reads goes through the `unslop` skill (`C:\Users\prodb\.claude\skills\unslop\SKILL.md` + `references/word-lists.md`): page copy, buttons, empty/loading/error states, toasts, the AI strip, brief templates and demo fixtures, phone pages, /admin, README, Devpost, video script, posts.
- Builders write new copy in unslop's write mode: plain everyday words, the checkable fact over the vague claim, no AI-stock phrases, no staged reveals, no em dashes in UI, no invented facts.
- `ui-reviewer` and `merge-reviewer` flag slop in UI copy as findings (P0/P1 block, P2 is polish). `launch-writer` runs unslop as the final pass on every public text.
- Never change meaning, numbers or honesty labels ("(demo)", "removed: no source") to make text read better.

### Commit often (user directive)

- Builders commit their own work at every step that passes typecheck and its tests, not just at the end. Commit with a pathspec so only your files go in, whatever else is staged: `git commit -m "..." -- <your files>` (add new files first with `git add <file>`). Never `git add -A` or `.`, never a bare `git commit` — other agents share the index. Small, clear messages ending with the Co-Authored-By line. If `index.lock` is busy, wait a few seconds and retry.
- Never commit on `main`, never push, never rewrite history. The orchestrator pushes the branch to GitHub after commits so work is safe off-machine.
- Quality agents commit only the test files they wrote, the same way.

### Parallelism

Run independent builders in parallel only when their files don't overlap (e.g. `graph-algorithms` on `src/lib/graph/**` while `llm-engineer` works in `src/lib/llm/**`). Use `isolation: "worktree"` when two writers run at once. Quality agents can always run in parallel with each other.

## Keep the demo simple (user directive)

The user wants the **demo** to be not too complicated, smooth and straightforward. (The rigorous build/review process stays as is.)

- Every screen has one obvious next step. A judge should get it in 5 seconds without explanation.
- Minimal input: brand + goal starts a check; everything else is optional or tucked away.
- Judges' phone pages are one tap: open link → tap → done. No sign-up, no typing unless optional.
- Plain words on screen. No jargon a judge would need explained.
- The 4-minute demo flows without hiccups: no waiting on spinners without feedback, no dead ends, every fallback invisible to the audience.
- Fewer, clearer elements beat more features. If something makes the main demo flow harder to follow, cut it or hide it.
- ui-reviewer and product-judge flag anything that makes the demo confusing or clunky as a finding.

## Engineering rules

- **Product name is not final.** "Witness" is a working name. The user-facing name, tagline and short description live ONLY in `src/config/brand.ts` (`BRAND.name`, `BRAND.tagline`, `BRAND.description`) and are imported everywhere: page titles, metadata, copy, OG images, emails, QR pages. Never hard-code the name in UI text, package names, DB names, routes or env vars. Docs and agent files may say "Witness" until the user picks a name.

- TypeScript strict. No `any` without a comment saying why.
- Scoring, path-finding, ranking, rerouting and grounding are **deterministic code**, never the LLM.
- Every LLM call: zod schema, cached by input hash, works offline in `DEMO_MODE`.
- Every brief line cites an answer/evidence ID or is dropped (F9).
- Seed data: invented names only. No real people, brands or emails.
- Secrets live in `.env.local` only. Never print, log or commit a key. `.env.example` lists names with empty values.
- Mobile pages (`/f`, `/a`, `/join`) must work one-handed on a 375px phone over a tunnel.
- **Projector target is 1920×1080** (user, 2026-12-05). Design and review the board for 1920×1080 first; 1440×900 must look good; 1280×720 only must not break (compact or inner scroll is fine).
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
