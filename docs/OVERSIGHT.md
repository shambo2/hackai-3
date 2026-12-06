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

## 2026-12-05T04:40-05:00 — overseer @ block/2-live-demo 8f8c6e9 (code frozen at 06e0e15)
Health: GREEN
Schedule: about 20 h ahead. Build Plan Blocks 4–7 (planned to finish Sun 1 AM) are merge-ready at Sat 04:40. Next milestone: the "demo strength" block (the judge's top 3), then Block 8. No cuts needed. Deadline is Sun 4:00 PM, target 3:00 PM.
Previous actions (04:06 entry):
1. Rebase onto cacec02: done. merge-base HEAD origin/main = cacec02, 34 commits ahead, so merge-reviewer sees only Block 2. Frontend ran in a worktree (merged as 2b7282c).
2. Demo timing spec: done (DECISIONS, `DEMO_TIMING` in contracts, demo-run.test.ts drives it through the real routes). The 45 s deadline bug is fixed.
3. contracts.ts as the single source: done. There is a payload schema per event type, and enums come from `src/lib/api/enums.ts` with a drift test. Grep finds no leftover enum copies.
4. One-tap /join with slots a|b, optional name: done.
5. Tunnel smoke test: partly done. Quick tunnels drop SSE, so the board and /admin run on localhost and the phones poll. That is a sound design. LAN mode is verified on home Wi-Fi. **Real phones over a hotspot or tunnel are still not tested** (runbook line 82, line 130).
6. PROGRESS: done.
7. Product-judge at the end of Block 2: done (6/10 @06e0e15).
8. Launch post #1 and naming: drafted (docs/launch/build-in-public-01.md, naming.md). PROGRESS does not show that the user has posted it or picked a name. `BRAND.name` is still "Witness".
Process: ok. typecheck is clean, and vitest passes 405/405 in 46 files. The tree is clean and in sync with origin/block/2-live-demo. There are no commits on main. Every commit carries Co-Authored-By. Since 06e0e15 the only changes are e2e/*, playwright.config.ts (a test-only `DEMO_GOLDEN_PATH` isolation) and docs, so the gate SHAs are not stale. The only gate still to run is merge-reviewer plus CI on the PR (expected next step). Housekeeping: the stale worktree `.claude/worktrees/agent-a7801bae15a015c29` (5ae203f, already merged) and the local branches `block/1-foundation` and `worktree-agent-a7801bae15a015c29` are leftovers. They are gitignored and harmless, but remove them after the merge.
Integration: ok. The server-only boundary holds. The only client imports from `@/lib/db` are `field-caps`, which is on the allowlist in src/test/server-boundary.test.ts. F9 is enforced on write (insertGroundedBriefItems plus triggers), on read (listGroundedBriefItems) and on render (src/components/ui/Brief.tsx:38 returns null for uncited lines). Scoring, paths, rerouting and grounding stay in src/lib/graph. The LLM layer has no ordering or scoring logic. No `any` was found outside tests.
Demo (simplicity + flow): it runs end to end with no dead ends, and the judge confirms 1-tap /join and /f. Open issues are all owned in PROGRESS "Next block": Judge B's required tap carries no rate, the $1,800 shows before the answer, the projector map, the visible AI, and the offer paste text. One risk is not covered there: the fixture board plays "$49 onboarding fee", but the real server only matches `DEMO_OFFER_TEXT`. If the presenter rehearses on the fixture and pastes that text live, the offer check misses. Gap 1 covers this only if the runbook prints the exact text, so make that explicit.
Merge now, or fix the judge's gaps first: **merge now.** Nothing in the judge's report blocks a merge. The judge found no F3–F10 red alerts, no broken steps and no security issue. The "$1,800 visible to Judge A" point uses invented seed data in a demo storyline, so it is a product and privacy-story fix, not a data leak. Every gap is a demo-strength improvement. If you fix them first, all four gates at 06e0e15 have to run again on a 12.5k-line diff. Merging gives main a gated, demo-able fallback point (useful if a later block breaks something), and the gaps get a small, reviewable block/3 diff.
Risks nobody owns:
- The OpenRouter key is a user action, and gap 2 (Most AI Native, the lowest score at 4) depends on it. Ask now so warm.ps1 can run early, not at Block 10.
- No full run on two real phones yet. This needs the user, phones and a cloudflared install (needs approval). Book a slot before Block 9 rather than at the Sun 3 PM rehearsal.
- The product name is still not final. It blocks the video and the Devpost from Block 10.
- The ~2 s blank frame on /f after Forward was seen on the dev build. Nobody is assigned to recheck it on `next start`.
- "Where does the network come from?" goes unanswered on screen until F13/F14. F14 (CSV) is cheap and we are 20 h ahead, so it is worth doing in Block 8. Keep F13 (Gmail) last.
Actions for the orchestrator (ranked, each with an owner agent):
1. orchestrator: continue /merge-main. Run merge-reviewer against origin/main (cacec02..8f8c6e9), open the PR, and wait for green ci and secret-scan. Record merge APPROVE@<sha> and the PR number in PROGRESS.
2. orchestrator → user: ask now for (a) `OPENROUTER_API_KEY` in .env.local, (b) a product-name pick from docs/launch/naming.md, (c) cloudflared install approval and a 15-minute two-phone rehearsal slot, (d) whether post #1 went out.
3. orchestrator: branch `block/3-demo-strength` from the new main and run the judge's gaps in its order. frontend-engineer and demo-ops take gap 1 (0.75 h; the runbook prints the exact Judge B taps and `DEMO_OFFER_TEXT`, and the fixture offer text is changed to match it). llm-engineer and frontend-engineer take gap 2 (key first, then warm.ps1). ui-designer then frontend-engineer take gap 3. Re-run product-judge at the end. The target is 7.5+.
4. ui-reviewer: on `next build && next start`, recheck the /f blank frame after Forward. Add it to the block/3 carry-over.
5. orchestrator: after the merge, remove the stale worktree and the merged local branches (`git worktree remove`, `git branch -d`). Do not force.
6. Block 8 planning: put F14 CSV import ahead of F13 Gmail. F12 offer robustness (the real-mode paste field) is already in carry-over.

## 2026-12-05T10:34-05:00 — overseer @ block/3-demo-strength-r 99595da (code frozen at 74a349d, was 76e5efb)
Health: GREEN
Schedule: about 22 h ahead. It is Sat 10:34. Build Plan Block 8 (P1 red flags, Gmail/CSV) starts Sun 8 AM. F12 is already done, and the judge's 3 demo-strength gaps are closed except the key. There are 29.5 h to the deadline (28.5 h to the 3 PM target). Next milestone: merge Block 3, then Block 4 (F14, polish). No cuts needed.
Previous actions (04:40 entry):
1. Merge Block 2: done (#2, fcffd08).
2. User asks: still open. There is no key, `BRAND.name` is still "Witness", PROGRESS does not show post #1 was posted, and no two-phone run has happened.
3. Block 3 on the judge's gaps: done. The judge score went 6 to 7. Gaps 2 (runbook) and 3 (close state) are fixed after the score.
4. /f blank frame after Forward on `next start`: **not done**. The judge says it was "not rechecked this round".
5. Cleanup: worktree removed. The local branches `block/1-foundation` and `block/2-live-demo` are still there (upstream gone). Also, the remote `block/3-demo-strength` is now a stale pre-rebase copy.
6. F14 ahead of F13: adopted.
Process: ok, with bookkeeping.
- typecheck clean, 467/467 tests in 52 files, tree clean, in sync with origin/block/3-demo-strength-r. No commits on main.
- SHA map for PROGRESS (pre-rebase → rebased): ab4059f→3318023, d936f18→deedf72, 160eda7→9de6aba, 76e5efb→74a349d, 724a8f4→cbe9a3f. PROGRESS "Block 3 results" still cites only pre-rebase SHAs, and the Block 3 row in the table is missing. After 74a349d the only changes are e2e and docs, so the qa and ui SHAs are not stale.
- Shared-index race evidence: 9de6aba (was 160eda7) has the message "Offer paste: ..." but holds demo-ops' DEMO_RUNBOOK.md and rehearse.ps1 changes. 68d74ff is the real OfferBox commit. The squash merge hides this. Write the true contents in the PR body so merge-reviewer isn't misled. The pathspec rule in CLAUDE.md:55 is the right fix.
- merge-reviewer and CI are not run yet (expected next). The merge-reviewer diff is origin/main..HEAD: 82 files, +3438/−513.
Security delta since the security gate (ab4059f..99595da):
- deedf72, the fixes: I read the diff and they are sound.
  - matchReason shows only fixed sentences built from the `relation` enum, never model text.
  - The SQL prefix is now a bound parameter (queries.ts:209).
  - There is a hard cap of 10 offer attempts per check, cleared on reset.
  - loadGolden refuses runs that leaked chips before the answer.
  - block3.test.ts adds 88 lines covering these.
  Gate rule 1 still asks for security-privacy to confirm its own findings. Make it a 10-minute delta check on deedf72 only, not a full re-gate.
- The rest needs no security look. It is UI and copy only, with no new route, data or dependency:
  - d0a3dec: AI strip copy, plus an "AI output" line on /admin, which is behind the secret.
  - 74a349d: the close layout. It shows the already-gated dropped-line text after answers.
  - 1e51d14: /a contact moved under details.
  - 68d74ff: OfferBox focus.
- vitest testTimeout 20 s comes from main (fcffd08), not this block.
Integration: ok.
- No client import of db, llm or server.
- F9 holds on write, on read and on render: Brief.tsx:43 returns null without citations, and dropped lines render only as "removed: no source".
- Grounding and matchReason are code. The LLM decides nothing about scoring or order.
Demo (simplicity + flow): works end to end on fixtures. The close now keeps the brief visible, has one Share brief, and leads contradicted claims with their reason. Two open points:
- **The planted dropped line versus the warmed cache.** The struck-through line comes only from the DEMO_MODE fixture (src/lib/llm/demo.ts:337, DEMO_UNSOURCED_ID). Once the user's key arrives and warm fills the cache with real synthesizeBrief output, that line will probably disappear. Then "removed: no source" and "Dropped 1" vanish from the demo, and runbook line 142 ("only call it a caught hallucination if cached or live") never applies. Nobody owns choosing between:
  (a) keep the beat only under demo, with the presenter line already written;
  (b) when 0 lines are dropped, show "Every line cited (code)" and change the runbook beat;
  (c) seed the model input with one unverifiable rumour, so a real model can plausibly draft an uncited line. Don't force it.
  Decide this before warm runs, so the rehearsal script matches what the board shows.
- d0a3dec moved the cached/live/demo label off the strip headline into each step's card and /admin. This is fine for "fallbacks invisible". The presenter needs one tap to answer "is any AI actually running?", so the runbook should name that tap.
Next block: I agree with F14, then Block 9 polish, then video/README/Devpost, with these guardrails.
- F14 stays off the 4-minute main path. Make it an optional "Add your buyers (CSV)" step that adds shared-buyer ties to the map. Show it in 10 s or in the video and Devpost only. It must add no field to `/` and no step for judges.
- Hash in the browser, so raw emails never leave the device. Use HMAC with a per-deployment salt, not a bare SHA-256 (bare email hashes can be reversed by dictionary). Cap the file size and row count. Use invented `.example` emails in a committed sample CSV.
- It is a new data-handling surface, so the full security-privacy gate applies.
- Timebox F14 to 3 h. If it isn't merge-ready by Sun 8 AM, cut it (cut order F16 → F13/F14).
- F16 and F13 are not planned. Leave them cut.
Risks nobody owns:
- The planted-line decision above.
- The user items:
  - The OpenRouter key: the single biggest score lever. Most AI Native is still 6.
  - The product name, which blocks the video and Devpost from Sun 1 PM.
  - Post #1.
  - The two-phone run over hotspot or tunnel on `next build && next start`. It is still never done. Judge B's 5 s Send delay was seen on dev only.
- If the cache is warmed with the judges' real typed names, the warmed DB must not be committed (PROGRESS backlog). demo-ops should own this at warm time.
Actions for the orchestrator (ranked, each with an owner agent):
1. security-privacy: 10-minute delta confirm of deedf72 against its 4 findings. Record "sec PASS@deedf72" in PROGRESS. Then merge-reviewer on origin/main..99595da plus green ci and secret-scan, and merge. Put the 9de6aba mislabel in the PR body.
2. orchestrator: update PROGRESS. Add a Block 3 row with rebased SHAs (qa@74a349d + e2e 99595da, ui@74a349d, sec@deedf72, judge 7/10@3318023, merge APPROVE@<sha>) and replace the pre-rebase SHAs. After the merge, delete the stale remote `block/3-demo-strength` and the local `block/1-foundation` and `block/2-live-demo` with `-d`, not force.
3. orchestrator → user, again and in one message: the key (unblocks 1.5 judge points), the product name by Sun 11 AM at the latest, post #1, and a 15-minute two-phone slot today.
4. llm-engineer + demo-ops: decide the planted-line behaviour (a/b/c above) before warm runs. Then on key arrival: warm, walk `next start`, confirm the strip reads cached for every LLM step, and update runbook lines 115–142 and the "is the AI real" tap.
5. backend-data + frontend-engineer: Block 4 = F14 with the guardrails above, on `block/4-network-csv`. backend-data does contracts and the hash/match API first. frontend-engineer then works in a worktree. Full gates including security-privacy.
6. ui-reviewer: on `next start`, recheck the /f blank frame after Forward and the /a Send latency. This was carried over twice; close it in Block 4.
7. ui-designer → frontend-engineer: Block 9 polish from the PROGRESS backlog (contrast ≥7:1, AI strip popover, contradicted claim tag) once F14 is merged or cut. launch-writer starts the README and Devpost skeleton now, in parallel, with `BRAND.name` as a placeholder.

## 2026-12-05T12:49-05:00 — overseer @ block/4-network-polish 711bb4c (pre-merge, /merge-main step 4)
Health: GREEN. It can merge once security-privacy confirms a671807 (action 1).
Schedule: about 20 h ahead. It is Sat 12:49 PM. The Build Plan has Block 8 (Gmail/CSV) at Sun 8–11 AM and video/README/Devpost from Sun 1 PM; both are now done or drafted. There are 27.2 h to the deadline (26.2 h to the 3 PM target). Next milestone: merge Block 4, then Block 5 (final launch docs, which need the name and the key) and Block 6 (rehearsal). No cuts needed. F13 and F16 stay cut, per the cut order.
Previous actions (10:34 entry):
1. Security delta on deedf72, then merge Block 3: done (d2357ff).
2. PROGRESS Block 3 row with rebased SHAs: done. Branch cleanup is only partial: the local `block/2-live-demo` and `block/3-demo-strength-r` are still there. The stale remote is gone.
3. User asks: all still open. There is no key. `BRAND.name` is "Witness" (src/config/brand.ts:4) and README.md:1 still says "# [NAME]". There is no LICENSE (README.md:199 TODO). build-in-public-01.md:4 says "Nothing here has been posted". There has been no two-phone run.
4. Planted dropped line: decided as option (a), DEMO_MODE only. DEMO_RUNBOOK.md:144 and :212 cover the cached and live cases. OK.
5. F14 with guardrails: done. It deviates on purpose by hashing on the server, not in the browser. DECISIONS.md:7 explains why (a salt shipped to the browser would be public). The runbook objection at :215 and video-script.md:73 are honest about it. I accept this. F14 is off the 4-minute path: it is an optional beat after the run (runbook :170–183), with an explicit warning that an upload during a live check changes the reroute from Owen to Ravi. Reset reseeds, so a rehearsal upload can't leak into the real run.
6. /f blank frame and /a Send latency on `next start`: partly covered. e2e now runs on `next build && next start` (playwright.config webServer) and is 3/3 green. Real-phone latency over the tunnel is still unmeasured, so it is folded into the user's two-phone rehearsal.
7. Block 9 polish and launch skeleton: done (778bb7e, d92339a; README and Devpost drafted with [NAME]).
Process: ok, with one gap.
- typecheck is clean, 562/562 tests in 58 files pass, the tree is clean and pushed, and main holds only squash merges.
- Gate SHAs against code: there are no code changes after a671807 (2ad3ebe is e2e only, 711bb4c is docs only). qa@a671807 is current. ui@d92339a is valid because a671807 is server-only (views.ts and its test).
- **Security was not re-confirmed for a671807.** PROGRESS.md:13 says "sec PASS@d92339a + redaction fix a671807", which is not a PASS at that SHA. I read the diff. `evidenceExcerpt` (views.ts:315–323) now returns `REDACTED_DETAIL[type](brand)` for every evidence type until that insider has answered on this check. Full detail, plus the invoice amount, appears only after the answer. This is a strict tightening, with a test (citation-label.test.ts +19). The gate rule still requires security-privacy to confirm its own MEDIUM, as with deedf72 in Block 3.
- Demo impact of the redaction, which I checked: every record the demo brief cites belongs to someone who has answered by 3:00 (ev_lumen_invoice_1 and ev_lumen_email_1 are Judge B's; ev_glow_invoice_1 is cr_02's, covered by the seeded late answer). Citation popovers therefore still show full sources at the close. If a live or cached brief ever cites a record from someone who hasn't answered, its popover shows only the generic line while the brief text may carry the fact (the LLM input gets full detail, synthesis-input.ts:107). That is the accepted trade-off in DECISIONS.md:9 ("Amounts still show in the brief"). llm-engineer should check it once at warm time.
- Failure loops: none past 3. Gate findings are fixed or listed in the "Block 4 polish backlog" (PROGRESS.md:66).
Integration: ok.
- `tie.added` is defined once (events/types.ts:19, contracts.ts:1028). `ConnectResponse` comes only from contracts.ts and is used by the routes, buyers.ts, client/connect.ts and ConnectView.
- No client import of db, llm or server. `field-caps` was already imported by StartForm and OfferBox on main; it imports types and llm/schemas only, both client-safe.
- All three /api/connect routes check `isPresenterRequest`.
- The deterministic boundary holds: the tie weight curve, the threshold hiding and the reroute recompute are all code.
- F9 is unchanged this block.
Demo (simplicity + flow): ok.
- The judge's post-778bb7e gaps 2 and 3 were addressed after the score: d92339a (two-line close at 1280, new-connection news, strip focus ring) and ad7f2c5 (/connect as the scripted network answer).
- `/` gained no fields. /connect takes 2 taps.
- What remains is the "AI (demo):" label on the real board. Only the key fixes it.
Hygiene: no secrets. warm-cli.test.ts:44 builds a fake key at runtime. `.env.example` is the only env file tracked, and no .db file is committed. Seed data is fictional (`.example` emails, invented names).
Risks nobody owns:
- The user's items now gate Blocks 5 and 6, and all are still open:
  - the key, the only lever left for Most AI Native (6 → about 8);
  - the name (README [NAME], BRAND "Witness");
  - LICENSE (a public repo without one reads as unfinished);
  - post #1;
  - the two-phone run on `next start` over the tunnel. Phone latency has never been measured.
- The video script must use the real taps (a rate band, not "$1,800 · 60d · Dana"), as the judge noted (JUDGE_REPORT, Low).
- With a key, the judge names typed into the warm cache must not be committed (carried over).
Actions for the orchestrator (ranked, each with an owner agent):
1. security-privacy: a 5–10 min delta confirm of a671807 against its MEDIUM. Record "sec PASS@a671807" in PROGRESS.md:13. Then run merge-reviewer on origin/main..711bb4c (92 files, +3562/−256), with green CI and secret-scan, and merge.
2. orchestrator → user, in one message and with times attached:
   - the OpenRouter key now (needs about 1 h of warming before Block 6);
   - the name by Sun 11 AM, or launch ships as "Witness";
   - a LICENSE choice (MIT is the default; launch-writer can add it once the user says yes);
   - post #1 (the draft is ready);
   - a 20-min two-phone slot today.
3. llm-engineer + demo-ops: as soon as the key lands, warm the cache, then walk `next start`. Confirm the strip shows no "(demo)". Confirm the brief's citations point only at records from insiders who answered. Re-run the product-judge (expect AI Native up).
4. launch-writer: Block 5. Swap in the final name everywhere: README, Devpost, video script, and BRAND.name in one commit. Video taps must match the real /a band flow. Add LICENSE once the user picks one, plus the README screenshot TODO (README.md:10).
5. demo-ops: Block 6 rehearsal with the user. Two phones, tunnel, timed against the 3:50 budget, then `golden.ps1 -Save`.
6. orchestrator: after the merge, `git branch -d block/2-live-demo block/3-demo-strength-r block/4-network-polish`.

## 2026-12-05T15:58-05:00 — overseer @ block/5-launch 47c1594 (pre-merge, /merge-main step 4; last code 6b7c79b)
Health: GREEN. It can merge after a short security-privacy confirm of the commits after c5dc745 (action 1) and merge-reviewer.
Schedule: about 18 h ahead. It is Sat 3:58 PM, 24 h to the deadline (23 h to the 3 PM target). The Build Plan still has design polish Sun 11 AM–1 PM, video/README/Devpost Sun 1–3 PM and rehearsal Sun 3–4:30 PM. Polish is done; launch docs are drafted on real output. No cuts needed; F13 and F16 stay cut. Next milestone: merge Block 5, then the glass decision, then the two-phone rehearsal and the video recording on the final build.
Previous actions (12:49 entry):
1. sec confirm of a671807, merge Block 4: done (a27c3fc).
2. User asks: key done (real models, 12/12 warm); LICENSE done (MIT, 532a3ce); name deferred ([NAME] kept, PROGRESS.md:87); post #1 and the two-phone slot still open.
3. Warm + walk on `next start`, every step "cached": done (PROGRESS.md:86). The product-judge re-score with real AI has NOT been run (still 7/10@778bb7e, AI Native was the weak score).
4. Video taps match the /a rate band flow: done (runbook :127 points at video-script.md).
5. Rehearsal: open.
6. Branch cleanup: done for local branches (only main, block/5-launch and the worktree branch remain).
Process: ok, with one gap.
- typecheck clean, lint clean, 580/580 tests in 60 files, tree clean and pushed; main holds only squash merges; no direct commits to main.
- Gate SHAs vs code: after 35ee9eb only docs, scripts/demo/warm.ps1 (062e317, output counting only) and tsconfig/eslint excludes (406b276, I re-ran typecheck and lint at HEAD: clean). qa delta@35ee9eb covers 343f4f0 and 6b7c79b. ui@c5dc745 is valid: nothing after it touches UI.
- **Security last passed at c5dc745.** After it: two prompt changes (343f4f0, 6b7c79b), warm.ts/warm-cli.ts, tsconfig/eslint, and public launch text now quoting real model output. I read the diffs: the prompts change wording only; the LLM input (synthesis-input) is unchanged, no new data leaves the machine, no new env names, nothing logs the key (warm-cli prints call name + ok/error code + a note). By the trigger list (env, routes, data handling, seed, deps) a prompt change does not strictly need security, but CLAUDE.md requires security-privacy before every merge to main. So: a 5-min delta on c5dc745..47c1594, focused on the public README/Devpost/video text (only `.example` addresses and invented names; I saw none real) and the new warm.ps1 Tee of stdout.
- `.env.local` and `data/app.db` are ignored (.gitignore:3, :41); the only tracked env file is `.env.example`. No warmed DB is committed.
- Failure loops: none past 3. Gate findings are fixed or in the Block 5 backlog (PROGRESS.md:88).
Integration: ok.
- designQuestions@2 pins exactly the labels the fixture already uses (demo-fixtures/designQuestions.json) and that answer-options/seed compare on, so the live, cached and fixture paths now agree. The warmer fails loudly (`rehearsed_tap_missing`) if the cached questions would not offer Judge B's tap. Good guard.
- synthesizeBrief@2 is wording only; grounding (F9) is unchanged and still code. Real brief line 2 "net-45" is grounded (seed-data.ts:417, "paid in 42 days (net-45)").
- Deterministic boundary and server-only boundary unchanged this block.
Demo (simplicity + flow): ok, with one real fragility.
- **The cache key includes the judges' names, so the runbook puts a 55 s live re-warm (`warm.ps1 -FromServer`, DEMO_RUNBOOK.md:106) between the judges joining and the check starting.** That is a network-dependent step in front of the judges. If the venue network or OpenRouter is slow, the brief, offer and intro fall back to "(demo)" and the intro says "Hi Judge,". It breaks "every fallback invisible". A small code fix removes it: before hashing and before the model call, replace the two judge display names in synthesizeBrief/draftIntro (and checkOffer if it carries them) with fixed tokens, then put the real names back into the output text in code. That is deterministic, keeps F9 (citations are IDs, not names), and makes the default-name warm valid for any names. Then the T-2 step goes away.
- Brief shows both "net-45" (line 2) and "net-60" (line 4). Both are cited and true, and the spoken line only uses net-60. Fine; don't add a number to the script.
- Real output has no struck-through line, so the runbook correctly uses case (c), "Every line cited". OK.
Risks nobody owns:
- Glass redesign (worktree agent-a58c5bd681929cbeb, based on b2802f2): about 10 files across globals.css and every ui primitive, all **uncommitted** (breaks the commit-often rule; a crash loses it). It touches every screen, so landing it means full ui-review (desktop + 375 px), e2e x3, a new golden save, and a re-shot video and README screenshot. If it lands after the rehearsal or the recording, those are wasted. It needs a hard decision time.
- The product-judge has not scored real AI. AI Native was the lever; we don't know if it moved.
- User-owned, all still open and now on the critical path: name (deferred; [NAME] is in README, Devpost, video script; BRAND.name is "Witness"), post #1, the two-phone rehearsal (phone latency over the tunnel never measured), the video recording, the Devpost submission itself.
- Re-warming after any prompt, model, seed or tap change also changes the runbook's quoted brief lines (DEMO_RUNBOOK.md:145–157). Whoever re-warms must re-read them in.
- Carry-over: SHA-pin gitleaks-action and claude-code-action (PROGRESS.md:36), still open.
Actions for the orchestrator (ranked, each with an owner agent):
1. security-privacy: 5-min delta on c5dc745..47c1594 (prompts, warm.ts, warm.ps1, public launch text). Record "sec PASS@47c1594". Then merge-reviewer on origin/main..47c1594, green ci + secret-scan, merge.
2. llm-engineer (then qa-engineer, security-privacy delta): on a fix/ branch, make the brief/intro/offer cache keys name-independent by swapping the judge names for fixed tokens before hashing and the model call, and restoring them in code after. Add a test: warm with default names, run with "Priya"/"Marcus", every step "cached", intro says "Hi Priya,". demo-ops then deletes the T-2 `-FromServer` step from the runbook (keep it as a fallback only). Target: before the rehearsal.
3. orchestrator → user, one message, with times: (a) glass redesign: approve the screenshots by Sat 9 PM or it is dropped for this submission; (b) name by Sun 11 AM or ship as "Witness"; (c) a 20-min two-phone rehearsal slot; (d) post #1; (e) who records the video, and when (after the glass decision and action 2).
4. ui-designer: commit the glass work-in-progress on its worktree branch now (pathspec), so it is safe, even if it is never merged.
5. product-judge: re-score after the merge on the real cached build (`next start`, DEMO_MODE on, warmed). Its top 3 gaps feed Sunday morning.
6. demo-ops: after actions 2–3 land, rehearsal x3 on two phones over the tunnel on the final SHA, `golden.ps1 -Save`, the screen recording, then the runbook brief lines read back from that build.
7. launch-writer: final name swap (one commit) once the user names it; README screenshot and video only from the final UI.
8. demo-ops (low): SHA-pin the two GitHub actions.

## 2026-12-05T17:05-05:00 — overseer @ block/6-final 68890c4 (pre-merge; last code f74fa98)
Health: GREEN. Block 6 can merge once the running security delta on 77d6947..f74fa98 passes and merge-reviewer approves. Two docs gaps below should be fixed before or right after the merge (README images, one stale runbook line).
Schedule: about 2 h ahead of what is left. It is Sat 5:05 PM: 23 h to the deadline, 22 h to the 3 PM target. Features and polish are done. Everything left is the glass merge and launch work (name, rehearsal, video, images, posts, Devpost), about 7 to 8 h of work Sunday plus the glass gates. No feature cuts are needed. The risk is the glass merge eating Sunday morning. Next milestone: merge Block 6 tonight, then the glass go/no-go at 9 PM.
Previous actions (15:58 entry):
1. sec delta and Block 5 merge: done (e6a53b5).
2. Name-independent cache keys: done (10c2c29 aliases, engine.ts:341 masks before the hash and restores on every return path). The runbook dropped the live `-FromServer` re-warm (DEMO_RUNBOOK.md:152 says any names hit the same cache). Done, with a test (e2e/judge-names.spec.ts, warm-live.test.ts).
3. User asks: glass is still waiting for approval (the 9 PM cutoff stands). Name still deferred, due Sun 11 AM. Rehearsal slot, post #1 and the video owner are still open.
4. Glass work committed on its branch: done (a176a13..e39604b, 8 commits).
5. product-judge re-score on real AI: done, 8/10 (bcf165f, JUDGE_REPORT.md). It is pre-Block 6, which is fine because Block 6 only changes copy and names.
6. Rehearsal: open.
7. Name swap and final images: open (blocked on the name and the glass decision).
8. SHA-pin the GitHub actions: open (low).
Process: ok.
- At HEAD: typecheck clean, 607/607 tests in 61 files, tree clean, origin/block/6-final = 68890c4 (pushed). No direct commits to main. main holds only squash merges e6a53b5..cacec02.
- Gate SHAs vs code: qa PASS@f74fa98 covers all code. f74fa98..68890c4 is only e2e/judge-names.spec.ts (qa's own test commit) and PROGRESS.md. sec last passed at 77d6947. After it come 7b2dedd (join.ts, name rejection), 0647290 and 6f9db7c (aliases) and f74fa98 (new event `person.renamed`, join.ts emit, board-reducer, contracts, brief-page). join.ts is an API data path, so the delta now running is required. Record "sec PASS@f74fa98" (or @68890c4) in PROGRESS.md before /merge-main.
- No UI files changed in Block 6 (no src/components or src/app pages in the diff), so not running ui-reviewer is correct.
- Failure loops: none past 3. The Block 5 backlog is carried in PROGRESS.md:88.
Integration: ok.
- `person.renamed` is wired through every layer: events/types.ts:21, the contracts.ts:1053 zod payload (name capped at JOIN_NAME_MAX), join.ts:66 emit only while a check is active, board-reducer.ts:210 with an exhaustive `never` default, and brief-page.ts:6 reads intro names from the folded routes. renamePerson rewrites only names and server-built "X's " AI-strip lines. It leaves LLM text alone, which is correct because the aliases already restore current names at call time.
- Aliases keep the deterministic boundary: masking and restoring are literal, single-pass code, citations are IDs (ID_FIELDS is never rewritten), so F9 is unaffected, and fitToSchema clips restored names to the schema caps.
- brief@3 and offer@3 match every public doc. The runbook (:120, :152, :182, :269), video-script (:60, :70, :73), devpost (:46) and README (:57) all say: no opener line, two contradicted (look-alike reply domain + $149 fee), with net-15 and $2,500 unverified. The demo fixture matches (77d6947).
- Server-only boundary: the client components import only `@/lib/db/field-caps` (constants) and `@/lib/client/*`. server-boundary.test passes.
- The product name never enters an LLM input (BRAND isn't used in src/lib/llm or the synthesis inputs), so the name swap on Sunday will not invalidate the warmed cache.
Demo (simplicity + flow): ok.
- The runbook lost its riskiest step (the live re-warm in front of judges). Judges can type a real first name and the intro says "Hi Priya," from the cache.
- Stale line: DEMO_RUNBOOK.md:120 says "(until that UI change lands the button reads 'Got an offer? Paste it to check it')". The button already reads "Paste an offer" (OfferBox.tsx:72). Delete the parenthetical so the presenter doesn't hesitate.
- **README.md references 7 images under docs/images/ (header, board, paths, phones, brief, offer, connect at :3, :38, :74, :89, :105, :119, :134), and that folder does not exist.** After this merge the public repo's front page shows 7 broken images, starting with the header. Judges open the repo. Either hold the README `<img>` blocks until the shots exist, or merge and treat the shots as a hard Sunday item (below). They must be in before the Devpost submit.
Glass merge (worktree-agent-a58c5bd681929cbeb @ e39604b):
- Textual merge with block/6-final: clean. git merge-tree shows no file changed on both sides. Glass touches only src/components, src/app pages, globals.css, tokens and DESIGN.md. Block 6 touches no components.
- Semantic risk: glass folds older answers and the "why" (4f439c5, 627ebe7). Block 6's e2e (judge-names.spec.ts, core-flow.spec.ts) asserts on names and answer cards on the board. Folded content can break those selectors or hide "Hi Priya" or the band card. So the gate on the merged result has to be e2e ×3, not unit tests alone.
- Ownership: b31017e has ui-designer editing page and phone files that frontend-engineer owns ("for integration"). That's acceptable since it is labelled and frontend-engineer isn't touching them now, but the ui-reviewer pass must cover /f, /a, /join at 375 px because of it.
Risks nobody owns:
- README images (above). No owner and no time slot yet.
- The [NAME] placeholder appears 15 times across README and docs/launch, and BRAND.name = "Witness". If the user doesn't name it by 11 AM, someone still has to replace [NAME] with "Witness". Otherwise the Devpost text and the video end card ship with "[NAME]".
- The two-phone tunnel latency has still never been measured. It is the only untested part of the live demo.
- golden.ps1 -Save has to be re-run on the final UI SHA, because the /admin replay fallback is part of "invisible fallbacks".
- SHA-pin the two GitHub actions (carried since Block 1, low).
Sunday timeline (owners; times ET):
- Sat by 7 PM: security-privacy delta → PROGRESS → merge-reviewer → /merge-main Block 6 (orchestrator). demo-ops deletes the stale runbook line (fix rides in the same block or a fix/ branch).
- Sat 9 PM, hard: user approves or rejects glass (orchestrator asks, with screenshots). If approved: frontend-engineer/ui-designer merges main into the glass branch tonight (expected clean), qa-engineer typecheck + unit tests tonight.
- Sun 8:00–10:00: glass gates on the merged SHA. qa-engineer e2e ×3. ui-reviewer at 1920 / 1280 / 375 (board, brief, /f, /a, /join, /connect, empty/error states, contrast of the softened button). security-privacy (short; UI only). merge-reviewer. Then /merge-main.
- **Sun 10:00 is the glass cutoff.** If it isn't merged by then, drop it whole for this submission (no partial cherry-picks) and continue on main.
- 10:00–10:30: demo-ops runs `next start` on the final SHA, checks every model step reads Cached, then `golden.ps1 -Save`. product-judge does a quick re-score only if glass landed.
- 11:00: name due (user). 11:00–11:30: launch-writer swaps the name in one commit (BRAND.name + all [NAME]; "Witness" if no answer), on a fix/ branch, then qa quick + merge-reviewer → merge.
- 11:30–12:15: two-phone rehearsal ×3 over the tunnel (demo-ops + user). Measure phone latency and fix only blockers.
- 12:15–12:45, in parallel: ui-reviewer takes the 7 README shots from the final build with Playwright (1920, invented data only), and launch-writer commits them to docs/images on fix/readme-images → merge.
- 12:15–1:30: video recording + edit (user, with demo-ops running windows per video-script.md).
- 1:30–2:15: launch-writer runs the final unslop pass on Devpost and the posts, user uploads the video, posts go out.
- 2:15–3:00: final /merge-main of any docs, then the user submits on Devpost by 3:00 PM. 3–4 PM is buffer only.
If glass slips: cut the glass (whole), not launch items. Then, in order: post #2+ (keep one post), the video edit polish (a straight screen recording with captions is fine), the product-judge re-score, then the 1280 px checks. Never cut the rehearsal, README images, name swap or Devpost. F3–F10 and F12 (in the demo) stay. F13/F16 are already cut.
Actions for the orchestrator (ranked, each with an owner agent):
1. security-privacy: finish the delta on 77d6947..f74fa98 (join.ts name rejection, person.renamed emit, aliases). Record sec PASS@<sha> in PROGRESS.md, then merge-reviewer and /merge-main Block 6 by 7 PM.
2. launch-writer (or orchestrator before the merge): either comment out the 7 README `<img>` blocks until the shots exist, or put the shots on the schedule at Sun 12:15 with ui-reviewer taking them. Don't let the public repo sit with broken images through submission.
3. orchestrator → user, one message now: glass approval by 9 PM tonight (cutoff Sun 10 AM merged, or dropped), name by Sun 11 AM ("Witness" otherwise), the 11:30 rehearsal slot, and who records the video at 12:15.
4. frontend-engineer + qa-engineer (if glass is approved): merge main into the glass branch tonight. e2e ×3 on the merged SHA must cover judge-names.spec.ts, because folded answers could hide names or the band card. Then ui-reviewer at 1920/1280/375 including /f, /a, /join.
5. demo-ops: delete the stale parenthetical at DEMO_RUNBOOK.md:120. After the final UI merge: Cached check, `golden.ps1 -Save`, then the two-phone rehearsal ×3 with measured latency.
6. launch-writer: one-commit name swap at 11:00 (BRAND.name + 15 [NAME]). The cache is unaffected.
7. demo-ops (low): SHA-pin gitleaks-action and claude-code-action.

## 2026-12-05T18:15-05:00 — overseer @ worktree-agent-a58c5bd681929cbeb 02f3b94 (pre-merge, glass redesign)
Health: GREEN. Safe to merge tonight once merge-reviewer approves and the PR checks (ci, secret-scan) are green. No re-run of ui-reviewer needed before the merge (reason below).
Schedule: about 15 h ahead of the 22be5aa timeline. That timeline put the glass gates at Sun 8–10 AM with a 10 AM cutoff. It is Sat 6:15 PM and every gate except merge-reviewer has passed. Next milestone: /merge-main glass tonight. Then Sun 10:00 golden save on the final UI and Sun 11:00 name.
Process: ok.
- At HEAD: typecheck clean, 633/633 tests in 62 files, tree clean, origin branch = 02f3b94 (pushed). origin/main b8122ec is an ancestor of HEAD (459d3ad), so the PR diff is only glass: 36 files, all under src/components, src/app pages, globals.css, tokens and docs (DESIGN.md, PROGRESS.md). No API, lib, LLM, DB, seed, env or dependency change.
- Gate SHAs vs code: qa PASS@d5ba563 covers all code. d5ba563..02f3b94 is qa's test commit (655e3af, folding.test.ts) and PROGRESS. sec PASS@655e3af covers everything. ui PASS@d534ba6. d5ba563 comes after it and changes 4 files: Brief.tsx (line-clamp-3 for compact red_flag, whitespace-nowrap around the citation groups), a Chip swap on /dev/ui, one CSS indent and a test. These are class-only changes that fix ui-reviewer's own findings, with a unit test (primitives.test.ts:174) and e2e ×3 at d5ba563. **A full ui-reviewer re-run is not needed.** The one visual risk (nowrap overflowing at 375 on /brief) gets covered by the post-merge screenshot pass in action 3, not by a separate gate.
- Still required: the merge-reviewer verdict and the PR checks. Not done yet.
- Failure loops: none. The qa minors are carried in PROGRESS.md:105.
Integration: ok. The deterministic boundary, server-only boundary (no client import of db/llm/server) and contracts are unchanged. The diff touches no lib code. F9: the BriefItem return-null on empty citations (Brief.tsx:46) is intact, and only the styling around it changed.
Demo (simplicity + flow): ok. The folding helps.
- Answer folding (FeedPanel.tsx:78): only the newest or a fresh answer is open. Older answers fold to "rate · Nd to pay". Judge B's card is the newest when it lands, so the runbook beat (DEMO_RUNBOOK.md:117, card shows "$1,500-$2,000") shows open. Even if another answer lands later and folds it, the gist still shows the band. One focal card reads faster for a judge. Good.
- Why-text folding: only the best open path shows its "why". The rest sit under "Why this path". The presenter never needs to open one, and the "Why <name>" label survives (folding.test.ts, core-flow e2e). Good.
- Pasted offer text hidden at the compact close (Board.tsx:229, :238). closeCompact = offerActive && desktop && !briefOpen, so it is hidden at 1920 too, not just 1280. That is acceptable for the demo. The presenter just pasted the text in front of the room, the claims quote it, and the heading keeps a hover title. Don't change it tonight. The runbook spoken line doesn't refer to the pasted text.
- Accepted: at 1440×900 the compact red flag's third line pushes the last Unverified claim below the fold. 1920 shows everything. The runbook says not to quote a claim count, so nothing on stage depends on it.
Risks nobody owns:
- **README still has 14 references to docs/images/, and the folder doesn't exist.** It was flagged at 22be5aa and still has no owner. After this merge it is the only thing blocking final screenshots, so it now has a clear slot (action 3).
- golden.ps1 -Save was last made on pre-glass UI. Until it is re-saved, the /admin Replay fallback shows the old look, which would be a visible fallback.
- product-judge 8/10 is from e6a53b5 (pre-glass). Design is a judged category, and we don't know if glass moved it.
- Carried, user-owned: name (Sun 11 AM), two-phone tunnel rehearsal (latency never measured), video, post #1, Devpost. Low: SHA-pin gitleaks-action and claude-code-action.
Actions for the orchestrator (ranked, each with an owner agent):
1. merge-reviewer on origin/main..02f3b94 (UI-only diff, with attention to slop in the new copy: "Show answer", "Why this path", /dev/ui captions). Then open the PR, wait for green ci + secret-scan, and /merge-main tonight.
2. demo-ops, right after the merge on main: `start-demo.ps1 -DemoMode on`, check that every model step reads Cached (glass changed no LLM input, so the cache should hold), `golden.ps1 -Save`, then one full runbook walk at 1920. During the walk, confirm three things: Judge B's band card is open on arrival, the close shows both contradicted flags without scrolling, and nothing reads "(demo)".
3. ui-reviewer, Sun morning, on the merged main SHA: take the 7 README shots (Playwright, 1920, invented data). In the same pass, spot-check /brief at 375 px for citation-group overflow (d5ba563 nowrap) and the 1920 close. launch-writer commits the shots to docs/images on fix/readme-images. Do this before the name swap only if the name is already known, otherwise right after it (the shots show BRAND.name).
4. product-judge: quick re-score on merged main with real cached AI. Its top 3 gaps go into the Sunday plan, and copy fixes only (no new features).
5. frontend-engineer (post-demo backlog, do not do tonight): stall-headline test, `<44px` summaries, sr-only label for the empty-gist "Show answer", the "Ask for / Ask for…" label repetition.

## 2026-12-05T23:52-05:00 — overseer @ fix/brief-cites-live-answers b5ab09a (pre-merge, Full tier; last code 9c3727e)
Health: GREEN for this merge, once two conditions are met: (a) the e2e ×3 that is running @b5ab09a passes, and (b) PROGRESS.md records the gate SHAs. The whole build is YELLOW because of the managers block (below). That is a schedule and integration risk, not a reason to stop.
Schedule: about 12 h ahead of the Build Plan for the core demo. F3–F10, F12 and F14 are on main, gated, with a warmed cache. It is Sat 11:52 PM. The next milestones are Sun 11:00 name, 11:30 two-phone rehearsal, 12:15 video, 3:00 PM Devpost. Nothing on the Sunday critical path depends on the managers block.
Process: ok, with one gap.
- Branch only, no direct main commits. origin/main b9132af is an ancestor of b5ab09a. PR diff vs main: 8 files, +407/-2. App code is calls.ts (1 line) and the new cite-support.ts (63 lines). The rest is tests (2 unit files, 1 e2e assertion) and docs (DECISIONS, DEMO_RUNBOOK, video-script).
- Gate SHAs vs code: 9c3727e..b5ab09a is only main's #10/#11 merged in (CLAUDE.md, agent docs, health.ps1, worktree-setup.ps1, judge-names e2e). No app code. So ui PASS@9c3727e and qa PASS@9c3727e still cover all of the fix's code. The final e2e ×3 @b5ab09a is the right last QA pass. security-privacy is not required: there is no API, env, deps or seed change. cite-support only adds ids that are already in the citable set. listCitableIdsForCheck (queries.ts:402) and the synthesis answers (synthesis-input.ts:6-8) cover the same answers, this check's plus the brand family's. So an added id can never make grounding drop a line as unknown_citation.
- **Gap: PROGRESS.md on b5ab09a has no section for this fix** (it is identical to main's). Also missing: #11 merged and #10's merge result. Before /merge-main, record qa @9c3727e + e2e ×3 @b5ab09a, ui PASS@9c3727e, merge-reviewer and overseer.
- Overseer quick health (temp detached worktrees, removed): origin/main b9132af: typecheck clean, 637/637 tests (62 files). b5ab09a: typecheck clean, 676/676 tests (64 files). git status clean.
- Loops: the managers ui-reviewer pass that is next is loop 3 of 3. If it fails, escalate to the user. Do not run a 4th loop.
Integration: ok for this fix.
- Deterministic boundary holds. The model picks citations. Code (cite-support.ts) adds only answer ids whose figure matches the line text (rate band or "N days"). It never removes citations and never touches the text, and groundBrief still runs afterwards. F9 holds on the write path. The cache key and prompt version are unchanged, so no re-warm is needed.
- **Cross-branch conflict to plan for now:** a 3-way merge of this fix with origin/block/7-managers-r2-ui conflicts in 3 files: `src/lib/llm/calls.ts` (the same `return out.items` line in synthesizeBrief; managers adds the manager spec switch there), `docs/DECISIONS.md` (top of the list) and `src/lib/client/forms.test.ts` (imports; that one comes from #8, not this fix). Resolve calls.ts as `return attachMatchingAnswers(out.items, answers, context?.liveAnswerIds)` after the spec switch.
- **Semantic break after managers lands:** managers' DECISIONS entry changes the citation author from "<Full Name> (insider)" to "Insider at <brand>". This fix's new e2e assertion (`e2e/core-flow.spec.ts`, `toContainText(\`${judgeBName} (insider)\`)`) will then fail. DEMO_RUNBOOK's "Sources starts '1. Judge B's answer'" line must also be re-checked against the new label. Whoever merges main into managers owns this.
- The managers block (all of its branches) is based on 1a7b16e. It lacks #8, #9, #10, #11 and this fix: 110 files, +11.6k lines vs main.
Demo (simplicity + flow): ok, and better. The runbook beat "Judge B's one tap is source 1 on the rate line" is now true on screen. Before, no brief citation pointed at an on-board answer. The video script and runbook agree. One fallback now shows something different: **the golden replay (saved 23:34Z on 1a7b16e) holds the brief event from before this fix.** Its Sources would start with Amara, not Judge B. If the presenter falls back to /admin Replay and says "source 1 is Judge B", the screen will contradict them.
Risks nobody owns:
- Golden re-save after this merge (and again after any later merge that changes the board or brief). Owner: demo-ops.
- Managers block timing. It is not in the PRD, it is large, and it is still not merged with main at midnight. The user lifted the cutoff ("no cutoff until I say so"), but the Sunday rehearsal and video must run on one final SHA. If managers lands after 11:30, the rehearsal, golden save and video all have to be redone. This needs a user decision, not an agent default.
- Carried: README images in docs/images (check they landed). [NAME] swap at 11 AM. Two-phone tunnel latency has never been measured. SHA-pin gitleaks/claude-code actions (low).
Actions for the orchestrator (ranked, each with an owner agent):
1. orchestrator: when e2e ×3 @b5ab09a is green, add the fix's gate SHAs (and #11 merged) to PROGRESS.md, then merge-reviewer round 2, then /merge-main. No other gate is needed.
2. demo-ops, right after the merge: `start-demo.ps1 -DemoMode on` on the new main. Check that Sources "1." is Judge B's answer with the default taps. Then `golden.ps1 -Save` so the Replay fallback matches the spoken line.
3. orchestrator → user, tonight or at first contact Sunday: set a managers cutoff (suggest merged by Sun 10:00, otherwise ship without it and keep Lumen as the only demo path). Say plainly that a later merge means re-running the rehearsal, golden save and video.
4. frontend-engineer / llm-engineer (managers owners), when merging main into block/7-managers: resolve calls.ts so attachMatchingAnswers wraps both specs. Update the core-flow.spec.ts Sources assertion and the DEMO_RUNBOOK Sources line for the new "Insider at <brand>" author label, and confirm "1." is still Judge B. qa-engineer e2e ×3 on the merged SHA must include core-flow and judge-names.
5. qa-engineer (managers loop 3): if ui-reviewer loop 3 fails, stop and escalate to the user (CLAUDE.md gate 2). Do not open a loop 4.

## 2026-12-06T00:35-05:00 — overseer @ block/7-managers 29fe647 (+ 9bf5b62 merge-review nits; pre-merge, Full tier)
Health: YELLOW. Lumen demo path is safe and the code is healthy. One process gap blocks /merge-main: the security-privacy SHA is stale against later API, seed and data-path commits. Fix that (a short delta), then merge. Not RED: no feature work needs to stop.
Schedule: Sun 00:35 ET. Still about 10 h ahead of the Build Plan for the core demo (F3–F10, F12, F14 are on main, gated, warmed). Next milestones: managers merge tonight, then the 2 follow-up PRs, then llm:warm + golden re-save + Lumen re-run with a phone join, all before the 11:30 rehearsal. No cutoff is recommended (user: "no cutoffs" for managers). The fact the orchestrator must plan around: rehearsal, golden and video must all run on the SHA after the last follow-up lands. Anything that merges after 11:30 means redoing them.
Process: one gap, otherwise ok.
- Overseer quick health (temp detached worktree of origin/block/7-managers, node_modules junction deleted first, then worktree removed; main checkout node_modules intact, 367 entries): typecheck clean, 875/875 tests in 84 files, tree clean. HEAD = origin = 29fe647. origin/main d424ecf is an ancestor (merged in at 2d275d4). No direct main commits. PR diff vs main: 117 files, +12.5k/-0.2k, no package.json or lock change.
- qa final PASS@66dc323. 66dc323..9bf5b62 is docs (DECISIONS, PROGRESS) plus 9bf5b62 (merge-review nits: a doc comment in create-check.ts and a console.log removed from an e2e). No behaviour change, so no QA re-run is needed. OK.
- ui-reviewer: FAIL@d301f19, FAIL@02c85c0, PASS@c444429 (loop 3 of 3, passed, no escalation needed). After c444429 the only UI-visible change is main's #12 merge (2d275d4): cite-support now also adds answer ids to manager brief lines, so the manager brief gains citation marks. This logic was already ui-reviewed on main (9c3727e), qa e2e ×3 @66dc323 covers it. No re-run needed.
- **security-privacy is stale. PROGRESS.md:143 records "delta PASS@02c85c0 (MEDIUM contract-reveal mismatch fixed …)", but the fix is 174beb1 (23:14), which comes after 02c85c0 (23:00).** After it come more commits in security's area: fcc3a1c (answer API: commissionRange must be an option, else 400; authorPhrase on citations), 4092bde and ef33f1f (server/managers.ts, synthesis-input.ts, views.ts), 4293bba (seed-data.ts), 2a120cd (citation fields). Nothing on record shows security-privacy verified the MEDIUM fix or saw those commits. CLAUDE.md requires security after any API/seed/data change and before every merge to main.
- DECISIONS.md: the managers entries are present and explain the deviation from the PRD (managers is not in the PRD). Nit: the 2026-12-05 managers entries sit below 2026-12-06 entries, so "newest first" is broken. The contract-terms entry correctly says it supersedes the older one.
- Worktree sprawl: 22 worktrees, about 12 of them for managers sub-branches already merged (llmfix, datafix, graphfix (locked), seedfix, r2-llm, r2-graph, r2-ui, kind, fit, ui, graph, managers-review). Not a correctness issue. After the merge, clean them up the safe way (delete the node_modules junction first, never `--force`) so nobody runs a gate in a stale tree.
Integration: ok.
- Contracts: `kind` on POST /api/checks is optional, and brand sends no kind (StartForm.tsx), so the Lumen request body is unchanged. `CitationSource.kindLabel`/`authorPhrase` are optional additions. `FindManagersResponse` is in contracts.ts and the route uses it. Enums stay single-source (enums.ts, enums.test). brand-keys.test pins the brand cache keys to origin/main. Manager prompts use their own call names and versions.
- Migration 7: foreignKeysOff with `foreign_key_check` enforced before commit (migrations.ts:221-327). qa ran it on a copy of the demo DB. llm_cache is not in the drop order, so the warmed Lumen cache survives.
- Deterministic boundary: ranking, readiness and pick are all code (graph/managers.ts, server/managers.ts). The LLM only writes the brief/offer/intro text. F9 holds: manager briefs go through the same grounding plus cite-support; `readiness: null` when nothing is citable.
- Server-only boundary: the client imports only `@/lib/llm/demo-ids` (it has no imports, StartForm.tsx:11, Board.tsx:39), `@/lib/db/field-caps` and a type from llm/schemas. OK.
- Leftover label drift (not visible on the live path): `src/lib/api/demo-fixture.ts:299-459` still has `author: "Judge B (insider)"`, and the `CitationMark.tsx:30` doc comment says "Priya N. (insider)". The fixture feeds /dev/ui and the client fixture. Update it to "Insider at Lumen Skincare" in a follow-up so /dev/ui screenshots match the live board.
Lumen demo path safety: ok.
- Brand is the default kind. The runbook's typed path is unchanged (type `Lumen Skincare`, the goal stays prefilled `paid reel deal`, button **Find insiders**). The manager world has no ties into the Lumen network (lumen-baseline.json fixture). The QA API dump vs main differs only in brand.kind, authorPhrase and the author label. The e2e checks "Insider at Lumen Skincare" on Sources "1." (core-flow.spec.ts:289).
- The start page gains one element: the Brand · Manager switch above the field (KindSwitch.tsx). It is quiet, defaults to Brand and needs no action. Acceptable. Add one line to DEMO_RUNBOOK 0:30: "leave the switch on Brand".
- The golden replay (re-saved after #12) predates managers. Re-save it after the follow-ups (already planned).
Demo (simplicity + flow): managers should be a mention, not a live beat.
- The 4-minute Lumen script already uses 3:50 of 4:00 (DEMO_RUNBOOK.md). A manager check has no live phone moment: the manager world ties only to itself and the requester, so the judges' phones are never on it. It would be a second board explained from scratch. That fails "one obvious next step" and the time budget.
- Recommended: (1) Keep the Lumen script as is. (2) One spoken sentence at the close, with no click. It fits the hook, since the hook already starts "Big creators have managers…": "And when a manager reaches out, the same network checks them: their clients answer the same way." (3) Q&A backup: a finished, warmed manager check (Starpath/Brightline) open in a hidden tab, plus /managers, for when a judge asks "what else?". (4) Video and Devpost: one 10–15 s cut or one short section. launch-writer owns the wording. Unslop it, and never say managers is in the PRD.
- Visible on manager screens only: public facts labelled "(demo)" (pf_mgr_no_fees, pf_mgr_terms). That is the correct honesty label. It's fine for Q&A. Don't show it in the video without saying the guide is invented.
Post-merge plan: ok, with tiering and ordering corrections.
- fix/manager-brief-latest @317a0e9 (base 66dc323, clean against HEAD): bumps `synthesizeManagerBrief@4 → @5`. That is a prompt and cache-key change, so it is **Full tier, not small fix**, and the manager brief needs re-warming. Brand keys are unaffected (brand-keys.test must stay green).
- fix/manager-cite-excerpts @369dd4b (base 66dc323): about 140 code lines in server/views.ts and server/managers.ts. It now puts client free text (red flags, contact role) into citation excerpts, with regex removal of emails and phone numbers (`withoutContactDetails`). That is a data-handling change, so **Full tier with security-privacy** (check the regex on contacts like "dm @handle", "wa.me/…", spelled-out numbers, and that the reveal rule still holds for excerpts before the client answers). It touches ManagersResult/client managers, so ui-reviewer too. views.ts also builds Lumen citations, so qa must run lumen-regression and the core-flow e2e.
- The two PRs share no files and can be gated in parallel. Merge both before `llm:warm`. Order after them: llm:warm on the demo DB (Lumen keys should report cached; only manager keys re-warm), start-demo, then the Lumen re-run with a real phone join (Sources "1." = Judge B, author "Insider at Lumen Skincare", both contradicted offer flags, no "(demo)"), then `golden.ps1 -Save`. Do the golden save after the Lumen walk on the same SHA, not before.
Risks nobody owns:
- Security on 174beb1..29fe647 (above). Owner: security-privacy, now.
- The re-warm needs OPENROUTER (live calls) in the night. If the key or model fails, manager pages fall back to DEMO_MODE fixtures. Check that the @5 fixture/parity test (managers-parity.test.ts) covers the new brief text so DEMO_MODE stays grounded.
- Carried and still open: README screenshots (14 docs/images refs, now commented out, so no broken images, but none exist yet). [NAME] appears 15 times (README 5, devpost 4, video-script 5, post 1) and BRAND.name = "Witness". Two-phone tunnel latency has never been measured. SHA-pin the gitleaks/claude-code actions (low).
Actions for the orchestrator (ranked, each with an owner agent):
1. security-privacy: delta on 02c85c0..29fe647, non-merge commits only (174beb1, c9ca7c1, fcc3a1c, 4092bde, ef33f1f, 2a120cd, 4293bba, b2d75f7, 869f95d). Confirm the MEDIUM contract-reveal fix (managers-reveal.test.ts), the commissionRange 400 and the seed change. Record `sec PASS@<sha>` in PROGRESS.md. Then merge-reviewer's verdict, open the PR, green ci + secret-scan, /merge-main.
2. orchestrator: gate both follow-ups as **Full tier** (rebase or merge main after the managers merge). 317a0e9: qa e2e ×3 + merge-reviewer (prompt/cache key). 369dd4b: qa (incl. lumen-regression + core-flow) + ui-reviewer + security-privacy (free-text excerpt scrubbing) + merge-reviewer. Run them in parallel. No overseer run needed for each one. One overseer run after both, before the warm.
3. llm-engineer then demo-ops, after both follow-ups merge: `llm:warm` on the demo DB (expect Lumen 12/12 cached, manager calls warmed), start-demo on the final main, Lumen walk with a phone join, then `golden.ps1 -Save`. Record it in PROGRESS.md with the SHA.
4. demo-ops: DEMO_RUNBOOK. Add "leave the switch on Brand" at 0:30, the one-line manager mention at the close (no click), and a Q&A section: hidden tab with a finished manager check plus /managers.
5. launch-writer: one short managers section in the Devpost draft and an optional 10–15 s video cut, unslopped. Note that manager public facts come from an invented guide.
6. frontend-engineer (low, any later docs/fixture PR): demo-fixture.ts author labels → "Insider at Lumen Skincare". Fix the CitationMark.tsx:30 comment. Re-sort the DECISIONS managers entries newest-first.
7. orchestrator (after the merge): remove the merged managers sub-worktrees safely (junction first, no --force).

## 2026-12-06T01:05-05:00 — overseer @ fix/runbook-managers 825188a (pre-merge: manager-brief-latest-v2 2a589ab, runbook-managers 825188a)
Health: GREEN
- Both merges cleared: gates at 69b601b / 1000e0b still hold; the deltas were docs, one test print guard and two runbook lines. Trial merge of main + both: clean, typecheck clean, 880/880 tests.
- Merge order #14 → #15 → cite-excerpts; only conflict expected in DECISIONS.md (keep both, newest first).
- cite-excerpts changes Lumen-visible labels ("Insider at Lumen Skincare") and adds a brand-answer check on the Judge B path, so its e2e must include the brand /a answer, and golden.ps1 -Save must run after it lands.
- Morning order: warm, golden and the Lumen walk run only on the final main SHA; re-save golden after the 11:00 name swap.
- Record gaps (runbook gate SHAs, cite-excerpts LOW as a named follow-up): recorded in PROGRESS by the orchestrator.

