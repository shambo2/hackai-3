# Progress

Deadline: Sun Dec 6, 2026, 4:00 PM ET (target 3:00 PM). Maintained by the orchestrator.

| Block | Planned | Status | Gates (qa / ui / sec / judge) | Merged |
| --- | --- | --- | --- | --- |
| 0 Agents, repo, CI, merge gate | Sat | done | — | yes |
| 1 Scaffold, schema, seed, .gitignore | Sat 1–3 AM | done | qa PASS@c4f0199 / ui PASS@c4f0199 / sec PASS@a7c9b9b / — | yes (#1, cacec02) |
| 2 Scoring, path finding, ranking | Sat 3–6 AM | built (in block 1 branch) | qa PASS@c4f0199 | |
| 3 OpenRouter client, calls 1–4, cache | Sat 9 AM–12 PM | built, all 6 calls (in block 1 branch) | qa PASS@c4f0199 | |
| 4 Board UI, graph, SSE | Sat 12–4 PM | todo | | |
| 5 Mobile /f /a, join, rerouting | Sat 4–7 PM | todo | | |
| 6 Brief, grounding, intro, e2e | Sat 7–10 PM | todo | | |
| 7 Admin, DEMO_MODE, tunnel | Sat 10 PM–1 AM | todo | | |
| 8 P1 red flags, Gmail/CSV | Sun 8–11 AM | todo | | |
| 9 Design polish | Sun 11 AM–1 PM | todo | | |
| 10 Video, README, Devpost | Sun 1–3 PM | todo | | |
| 11 Rehearsal x3 | Sun 3–4:30 PM | todo | | |

## Carry-over for the API/pages blocks

- Join API: cap display names at ~40 chars (zod); extreme names break the DEMO_MODE intro fixture (QA minor).
- /f page: handle `demo_miss` from draftIntro with a plain fallback intro, never an error state.
- Security requirements for API routes: ADMIN_SECRET constant-time check on /admin + /api/admin/*, zod safeParse + `.max()` on every route, SSE filtered by check id with no other routes' tokens, map FieldTooLongError to 400, creator tokens via newToken() and never listed.
- Answer route: id via `answerIdForInsider`, store tapped labels as-is; ground the brief with `listCitableIdsForCheck`, offer claims with `listCitableIdsForOfferCheck`.
- POST /api/checks must emit events around `createCheckWithRoutes`; call `initServer()` at the top of every route.
- Routes panel needs ≥40rem or internal scroll at 1280×720 (taller PathTrail badge row).
- Page code imports `@/lib/db`, never `@/lib/db/queries` (unguarded for CLIs).

## Block 9 polish backlog (from ui-reviewer r2, non-blocking)

- Board status/chip label colours at 6.0–6.8:1; bump lightness to ≥7:1 for the projector.
- 1-hop routes: badge row leaves an empty band; centre badge on the line or tighten the gap.
- Wrapped citation marks: 44px hit areas overlap by a few px (passes WCAG 2.5.8).
- Demo must run `next build && next start` (never `next dev`) behind the tunnel; /dev/ui is only gated in production builds.
- Warm with the names judges actually type at join; never commit warmed DBs.
- Block 9/10: SHA-pin gitleaks-action and claude-code-action.
