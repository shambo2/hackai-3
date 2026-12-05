# Decisions

Deliberate deviations from the PRD / Build Plan, newest first.

- 2026-12-05 — DB IDs (backend-data): TEXT IDs everywhere. Seed rows use readable fixed IDs (`cr_you`, `cr_judge_a`, `br_lumen`, `ev_01`, `tie_001`, `ans_seed_1`) so tests and DEMO_MODE caches can name them; runtime rows use `<prefix>_<nanoid(12)>`. Exception: `events.id` is INTEGER AUTOINCREMENT because it is the SSE `id:` / Last-Event-ID cursor and must be monotonic. Route tokens are 144-bit random base64url, generated at insert time (never in seed data or fixtures).
- 2026-12-05 — Schema details not fixed by the Build Plan: `checks.status` ∈ running|complete|failed; ties stored once per pair with `a_id < b_id` (CHECK) and a UNIQUE (a_id, b_id); `answers.route_id` UNIQUE (one answer per route, rejects double answers at the DB level). Migrations are TS strings in `src/lib/db/migrations.ts`, versioned by `PRAGMA user_version`. DB path from `DATABASE_PATH` (default `data/app.db`).
- 2026-12-05 — Seeded background answers live in a real completed check (`chk_seed_bg`, requester cr_10, target Lumen) with two answered routes, because `answers` requires `route_id`. They are found for any new Lumen check via `listAnswersForBrands`. `evidence.weight` is per-item strength 0..1; the per-type multiplier is `TYPE_WEIGHTS` in src/lib/graph.
- 2026-12-05 — Multi-agent setup: orchestrator + builder + quality agents in `.claude/agents/`; all merges to `main` go through `/merge-main` (merge-reviewer + CI).
