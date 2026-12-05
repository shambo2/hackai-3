# Oversight log

Appended by the `overseer` agent at each milestone. Newest last.

## 2026-12-05T03:06-05:00 — overseer @ block/2-live-demo cf9481f
Health: YELLOW
Schedule: about 9 h ahead. Build Plan Blocks 1–3 (planned to finish Sat 12 PM) are merged to main at 03:07 (#1, squash cacec02). Next milestone: a live end-to-end demo (plan Blocks 4–7, planned Sat 12 PM to Sun 1 AM). No cuts needed.
Process: mostly ok. typecheck clean, 256/256 tests pass, tree clean, PR #1 checks green (ci, secret-scan, claude-review), no direct commits to main, loops within 3. Gaps:
- The product-judge gate (gate 5, end of block) did not run for Block 1. PROGRESS shows "—" and there is no docs/JUDGE_REPORT.md. No waiver is recorded.
- The merge-reviewer APPROVE (loop 3) is not written in PROGRESS with its SHA. Rows 2 and 3 still say "built (in block 1 branch)" with Merged empty, though they shipped in #1.
- The QA SHA is one commit stale: qa PASS@c4f0199, then QA's own 2f9d058 added migration-upgrade.test.ts (test only; it passes now).
- block/2-live-demo is stacked on the unsquashed block/1 commits, and #1 was squash-merged. Diffing against main will show all of Block 1 again, and the Block 2 merge-reviewer would review that whole diff. The local origin/main is stale (4e7f796).
Integration: no drift yet, but the boundary is not typed yet.
- src/lib/api/contracts.ts and board-reducer.ts do not exist in the working tree, and there is no extra git worktree. Either backend-data has not started or it is writing somewhere else. Check before frontend-engineer starts.
- WitnessEvent payloads are `unknown` (src/lib/events/types.ts:22). Emitters and board-reducer will drift unless one payload union keyed by EventType is the single source.
- Duplicated enums: RouteStatus in src/lib/db/types.ts:18, src/lib/graph/types.ts:12 and src/components/ui/tokens.ts:8. AnswerAgain in src/lib/graph/types.ts:14 and src/components/ui/Feed.tsx:95. BriefItemKind in src/lib/graph/types.ts:16 and src/lib/llm/schemas.ts:172. They are identical today.
- The deterministic boundary and the server-only boundary hold: no db, llm or server imports under src/app or src/components. F9 is enforced on the write path (insertGroundedBriefItems plus migration 3 triggers). Grounding on render is still to be built.
Demo (simplicity + flow): walk of the PRD demo against main:
- 0:30 pick target: missing (no page, no POST /api/checks). parse is cached (fallback ready).
- 1:00 board + paths: missing UI. Ranking works, and the seed test confirms Judge B via Judge A, Noor and Tessa with distinct first hops.
- 1:45 judges forward and answer: missing. **Design bug:** createCheckWithRoutes (src/lib/server/checks.ts:51) gives every route the same 45 s deadline from check creation, and forward does not extend it. Judges act about 45–90 s after the check starts, so Judge A's route can time out and reroute before Judge A taps.
- 2:30 one stall + the "97 days late" answer: missing. Nothing decides which route stalls or when the seeded insider's answer arrives live.
- 3:00 brief + intro: missing. Nothing in the plan says what triggers synthesizeBrief and draftIntro.
- 3:30 red flags: F12 is planned for Block 8 but is in the demo. checkOffer is already built.
- Join flow gap: a judge scans the QR before the check exists. Unless /join auto-advances to that judge's /f or /a page when their route is created or forwarded, the presenter has to hand out links mid-demo, which is a dead end.
- Simplicity: "judge picks a slot" adds a choice. Two pre-bound QR codes (A and B) are one tap. A board with map, chips, routes, feed and brief all at once is a lot on a projector.
Risks nobody owns: the demo timing script (deadlines, scripted stall, live seeded answer); the brief trigger; the join waiting room; SSE through Cloudflare Tunnel (buffering) not tested until Block 7; product name still not final for the video and Devpost; Build-in-Public post #1 (Sat morning) not dispatched; backend-data and frontend-engineer writing at once in the same tree without worktree isolation (CLAUDE.md Parallelism).
Actions for the orchestrator (ranked, each with an owner agent):
1. orchestrator: before backend-data commits anything, fetch and rebase block/2-live-demo onto origin/main (cacec02), keeping only 878c50e, 7acd1aa and cf9481f. Run frontend-engineer in `isolation: "worktree"`, and start it only after contracts.ts is committed.
2. backend-data (with graph-algorithms for any reroute.ts change): write a demo timing spec into contracts and DECISIONS, then implement it. Judge routes get no deadline, or a long one that resets on forward. Exactly one non-judge route (Noor or Tessa) stalls on a timer that lands at about 2:30 and reroutes. The seeded insider's "97 days late" answer arrives live on a timer as a normal route.answered. Brief synthesis plus draftIntro starts automatically once Judge B's answer and the seeded answer are in, with an /admin "build brief now" fallback. All timers are env-tunable, and /admin can fire each one by hand.
3. backend-data: make contracts.ts the single source. Use a discriminated payload union per EventType, shared by the emitters, the SSE route and board-reducer. Re-export RouteStatus, AnswerAgain and BriefItemKind from one module, plus a type-level equality test against the db, llm and ui copies. Include the join API, a creator-scoped "your ask is ready" signal for /join, and the brief and offer endpoints.
4. frontend-engineer: build /join as a one-tap waiting room. Use two pre-bound links (`/join?slot=a|b`), with the name optional and capped at 40 characters. Show "You're in. Waiting for the ask", then switch to /f or /a by itself. Keep F12 as a single "Paste an offer" box on the brief panel, not a field on /.
5. demo-ops: as soon as the SSE route exists, smoke-test it through cloudflared on a real phone with `next build && next start`, before the pages are finished. Produce two QR codes, one per slot.
6. orchestrator: update PROGRESS. Record merge-reviewer APPROVE with its SHA, the final QA SHA 2f9d058, and Blocks 2 and 3 as merged in #1. Replace the old Blocks 4–7 rows with the Block 2 live-demo plan and owners. Record why the Block 1 product-judge run was skipped (no demo surface yet), and require it at the end of Block 2.
7. product-judge: at the end of Block 2, walk the 4-minute demo for real. Count steps per screen and flag anything that needs explaining, especially how busy the board is on the projector.
8. launch-writer: draft Build-in-Public post #1 (idea plus "why small creators negotiate blind") for the user to post Saturday morning. List the open product-name decision for the user before Block 10.
