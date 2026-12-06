# Progress

Deadline: Sun Dec 6, 2026, 4:00 PM ET (target 3:00 PM). Maintained by the orchestrator.

| Block | Planned | Status | Gates (qa / ui / sec / judge) | Merged |
| --- | --- | --- | --- | --- |
| 0 Agents, repo, CI, merge gate | Sat | done | — | yes |
| 1 Scaffold, schema, seed, .gitignore | Sat 1–3 AM | done | qa PASS@c4f0199 (+test-only 2f9d058) / ui PASS@c4f0199 / sec PASS@a7c9b9b / merge APPROVE@6db75af / judge waived* | yes (#1, cacec02) |
| 2 Scoring, path finding, ranking | Sat 3–6 AM | done (in #1) | qa PASS@c4f0199 | yes (#1) |
| 3 OpenRouter client, calls 1–4, cache | Sat 9 AM–12 PM | done, all 6 calls (in #1) | qa PASS@c4f0199 | yes (#1) |
| 4–7 Live demo (branch block/2-live-demo): contracts + demo timing spec (backend-data) → API routes, SSE, timers, admin (backend-data) ∥ pages incl. one-tap /join waiting room, board, /f, /a, brief + offer box (frontend-engineer, worktree) → tunnel on a real phone (demo-ops) | Sat 12 PM–Sun 1 AM | done | qa PASS@06e0e15 (+e2e 8fb33b7, 4/4 green) / ui PASS@06e0e15 / sec PASS@06e0e15 / judge 6/10@06e0e15 / merge APPROVE@cce4fe8 | yes (#2, fcffd08) |
| 3 Demo strength (judge gaps: punchline tap, visible AI, projector map, close state) | Sat | merging | qa PASS@74a349d (+e2e 99595da 3/3; delta PASS@882268d, strip fix e2e green@7cd08d7) / ui PASS@74a349d + PASS@7cd08d7 (strip, 12 cases) / sec PASS@3318023 + delta PASS@deedf72 (confirmed at df68183) / judge 7/10@3318023 / overseer GREEN | |
| 4 Network + polish (F14 CSV upload, Block 9 polish, unslop copy, launch drafts) | Sat | done | qa PASS@a671807 (+e2e 2ad3ebe, 3/3) / ui PASS@d92339a (a671807 server-only) / sec PASS@d92339a + PASS@a671807 / judge 7/10@778bb7e (Functionality, Design, Creators 8) | |
| 8 P1 red flags, Gmail/CSV | Sun 8–11 AM | F12 + F14 done (block 4); F13 cut | | |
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

\* Block 1 product-judge waived: no pages or API existed, so there was nothing to demo. Required at the end of Block 2 (overseer 2026-12-05).

## Next block: demo strength (from product-judge @06e0e15, ranked by score gain per hour)

1. Judge B's tap must produce the punchline: rate (+contact) as the required tap, "work again" optional; hide $1,800 before the answer (privacy objection); runbook prints Judge B's exact taps and the exact offer text. Owners: frontend-engineer, demo-ops.
2. Make the AI visibly real: OpenRouter key (USER) → warm cache; "what the AI did" strip (brand parse, evidence matches + why, questions written); show the dropped uncited line struck through; play the 6-claim offer. Owners: llm-engineer, frontend-engineer.
3. Map readable on the projector: stable size, fit-to-bounds, no label collisions (or label only lit paths), explain tie %, brief above offer. Owners: ui-designer → frontend-engineer.
- Offer panel flashes "Nothing in this offer to check." before the flag: show "Checking…" (frontend). Real mode must open a paste field.
- /admin tunnel hint contradicts the runbook (board + /admin stay on localhost) (frontend).
- Security LOWs: session epoch resets on restart (backend-data); rebuild from the final sha before demo (demo-ops).
- Block 9 polish: CLS 0.4 from intended phase changes (reserve brief slot), headline count wording after reroute, legend "Pending" at end, mono ids in AnswerCard footer, exact $ figure when quoted.

## Resume point (usage limit hit, 2026-12-05)

- Branch `block/3-demo-strength`, last commit d1b2d55, pushed. Block 1 (#1) and Block 2 (#2) are merged to main.
- Uncommitted, unverified ui-designer work in progress: Board.tsx, useMediaQuery.ts, DESIGN.md. The goal: once the offer check starts, collapse the brief at ALL sizes; compact claim rows under 1000 px height; all 6 claims visible at 1280/1440/1920. Resume it (SendMessage to the ui-designer agent), or verify and commit it.
- Then: freeze → QA (full suite + e2e ×3), ui-reviewer, security delta, product-judge re-score (was 6/10), overseer → /merge-main.
- Needs the user: OPENROUTER_API_KEY (+ OPENROUTER_MODEL) in .env.local, then `npm run demo:warm`; pick a product name; Build-in-Public post #1; a two-phone rehearsal.

## Block 3 results so far (code frozen at 76e5efb)

- ui PASS@76e5efb, sec PASS@ab4059f (all 4 findings fixed in d936f18), judge 7/10@ab4059f. QA re-gate running.
- Block 9 polish from ui-reviewer: at 1280, give contradicted rows a 2–3 word claim tag before the reason; AI strip buttons need a real popover (aria-expanded does nothing; title tooltips are invisible on touch/keyboard); show the struck-through line in the compact card at 1920 if space allows.
- Judge's remaining gaps: (1) OpenRouter key → warm → the strip reads "cached" (USER); (2) runbook (done in 160eda7); (3) close state (done in 76e5efb). Next: F14 hashed-CSV upload for "where does my network come from" (+1 Best for Creators).

_Note: Block 3 SHAs above are post-rebase (pre-rebase ab4059f→3318023, d936f18→deedf72, 76e5efb→74a349d). Commit 9de6aba is titled "Offer paste…" but holds demo-ops' runbook changes (shared-index race)._
- Block 9 polish: at 1280 the strip says "Drafted 4": try "Drafted 4 lines" or "Wrote 4 lines" (≈40 px spare).

## Block 4 polish backlog (non-blocking)
- Map at 1280: "Lumen Skincare" label touches Judge B's node; "Owen Takahashi" on a dotted line.
- AI strip: return keyboard focus to the step button after Escape.
- Optional small "Offer check" caption at 1280.

## Resume point (paused by user, Sat 2026-12-05 afternoon)

- main = a27c3fc: Blocks 1–4 merged (#1–#4). All gates green. Working branch for next work: `block/5-launch` (this commit only).
- **Block 5 (launch), not started:**
  1. Merge-review suggestions from #4: limits.ts 429 message ("Reset the demo in /admin"), ConnectView "No one sees your buyers" → "Only the counts are shown", useScrollGlide spacer cleanup on unmount/scroll-away, sub-3 overlap tie handling (DECISIONS note or downgrade).
  2. Polish backlog: map label crowding at 1280, AI strip focus return after Escape, optional "Offer check" caption at 1280.
  3. Final name everywhere (README, Devpost, video script, BRAND.name) once the user picks; LICENSE once chosen; README screenshot.
- **Block 6:** two-phone rehearsal ×3 with the user, `golden.ps1 -Save`.
- **Waiting on the user:** OpenRouter key in .env.local (then `npm run demo:warm` + walk `next start`, expect no "(demo)" on the strip, re-run product-judge); product name (by Sun 11 AM); LICENSE (MIT suggested); Build-in-Public post #1; a 20-minute two-phone slot.
- Deadline Sun Dec 6, 4:00 PM ET (target 3 PM). About 20 h ahead of the Build Plan at pause.

## Block 5 (branch block/5-launch) gate results
- qa PASS@343f4f0 (e2e 3/3, b736902) + delta PASS@35ee9eb (580 tests, e2e) ; later commits docs/config only (062e317, b2802f2, 406b276 lint/tsc exclude .claude, 53debf6, c37cbf9)
- ui PASS@c5dc745 (CLS 0.014/0.017/0.036, no regression)
- sec PASS@c5dc745 + PASS@3876daa (no findings; key only in .env.local)
- Real AI: OpenRouter key set (.env.local), models openai/gpt-6.2-sol + openai/gpt-6-luna, data/app.db warmed 12/12; walk on next start: every model step "cached", no "(demo)". Default path: brief 5 lines, offer 7 claims (2 contradicted: $149 fee, net-15).
- Decisions: license MIT (LICENSE); product name deferred ([NAME] kept).
- Backlog: brief header scrolls briefly at 1920; "You"/"Kofi Mensah" labels close at 1280; reroute text left after its upload tie is removed (off-script edge case).
- Glass redesign in progress in a worktree (ui-designer), pending user approval of screenshots.

## Block 6 (branch block/6-final) gate results
- **Merged to main: #6, b8122ec.**
- Contents: judge-name-independent AI cache (aliases), synthesizeBrief@3 (no opener), checkOffer@3 (only fake reply domain + $149 fee contradicted), seed: ans_seed_ok → Amara Nwosu, join rejects others' names, restored names clipped to caps, first-name greeting, person.renamed live renames, README in suture format, docs on real output. Cache re-warmed 12/12.
- qa PASS@f74fa98 (607 tests, e2e 4/4 ×3 incl. late-join names; test commit 4c97deb)
- sec PASS@77d6947 (2 LOW fixed in 7b2dedd, 0647290); + delta PASS@68890c4 (no findings; rename limited to judge seats, plain-text names)
- product-judge 8/10@e6a53b5 (pre-Block 6)
- Glass redesign: separate worktree branch worktree-agent-a58c5bd681929cbeb (e39604b), awaiting user approval.
- merge-reviewer REQUEST_CHANGES@bca3fa0 (DECISIONS entries, fixed c851453; PR checks). Backlog: join.ts catch emit errors after commit; log fitToSchema fallback; /dev/ui still shows opener kind.

## Glass redesign (branch worktree-agent-a58c5bd681929cbeb) gate results
- **Merged to main: #7, 1a7b16e** (Block 7: glass redesign, quieter primary button, neutral brief).
- User approved landing glass 2026-12-05 evening ("Yes, land it"), incl. softened primary button and neutral brief (red only for Contradicted + removed).
- main (Block 5+6) merged in: 459d3ad. Neutral brief d534ba6, review fixes d5ba563.
- ui PASS@d534ba6 (fixes in d5ba563: red flag 3 lines compact, citation groups nowrap, grey /dev/ui counter)
- qa PASS@d5ba563 (633 tests incl. folding.test.ts 655e3af; e2e 4 tests ×3 = 12/12)
- sec PASS@655e3af (UI-only diff, no findings)
- Backlog (qa minors): extract + test stall headline hold (Board.tsx:162); export edgeStyle for test (GraphMap.tsx:54); "Why this path"/"Show answer" summaries <44px (board only); open "Show answer" summary needs sr-only label when gist empty; compact close hides pasted offer text at all sizes (confirm at 1920). Copy: labels repeat line verbs ("Ask for / Ask for…"), needs prompt change, post-demo.
- 1440×900: red flag 3rd line pushes last Unverified offer claim below the panel fold (accepted; 1920 shows all).

## fix/join-name-race gate results
- Fix: /join first-name input uncontrolled, read via FormData at submit; "I'm in" shows "Loading…" (aria-busy) until hydration; name clash shown under the field. Plus F14 board fix: tie.removed clears that tie's screen-reader line (pre-existing flake in connect.spec:219, also a small privacy leak).
- ui PASS@327b548 (findings fixed in c777bd6, as the reviewer specified)
- qa PASS@fb28d39 (637 tests; e2e 9/9 ×3; join-form.spec.ts added 4265f64)
- sec: not required (client-only + reducer; no API/data/env change)
- Backlog (qa minors): joinNameError maps any 400 on name to "taken"; error under field persists while editing; spacing nit in JoinView noopSubscribe.
- Merged to main: #8, 88fc4b7.

## Post-glass demo check (branch fix/post-glass-demo, main @ 1a7b16e), demo-ops 2026-12-05 18:28-18:40
- `start-demo.ps1 -DemoMode on`: fresh seed + production build of 1a7b16e, quick tunnel up, QR made. `health.ps1`: all required PASS, tunnel avg 147-196 ms; SSE via tunnel 0 events (expected), localhost PASS. Fixed: health.ps1 no longer FAILs on a fresh reset (no check yet: snapshot GET skipped with INFO).
- Runbook flow at 1920x1080 (Chromium, presenter unlocked on localhost, Judge A/B as 375px phones on localhost, default taps: Forward; $1,500-$2,000 + Send). Board in 0.55 s; brief ready 115 s after check creation; offer flags 0.3 s.
- AI strip: all 6 steps (Read the brand, Matched 6 records, Wrote 5 questions, Drafted 5 lines, Checked 7 claims = **Cached**; Every line cited = Checked by code). Glass changed no LLM input. Brief lines match DEMO_RUNBOOK "What the brief shows (warmed cache)" word for word.
- Judge B's answer card is open on arrival (newest answer, not folded); it folds to "$1,500-$2,000 · Show answer" once the 97-days late answer lands.
- Close at 1920: both Contradicted rows (reply domain, $149 fee) at y 709-840, page scrollHeight 1080, no inner clipping. All 5 Unverified rows also visible.
- No "(demo)" anywhere on the board, before or after the offer. No console errors on any page.
- Citation to a folded answer: on the default path no brief citation targets an on-board answer (citations are Amara's background answer + records; Judge B's and Tessa's answers are not cited), so the citation popovers carry no `#ans_` link. Mechanism checked directly: a `#ans_judgeB` fragment link opens the folded `<details>` in Chromium and scrolls it into view.
- Golden: `golden.ps1 -Save` from chk_WIeT-C7LaapM (39 events, 124.9 s at speed 1, savedAt 2026-12-05T23:34:04Z, glass UI). `golden.ps1 -Restore -Speed 4` -> new check, reroute, 97-days answer, brief and both Contradicted flags rendered at 1920, no "(demo)".
- Servers stopped afterwards (stop-demo.ps1); port 3000 free; DB reset (seats free).
- Note: this check ran on 1a7b16e, before #8 (join-name fix) landed; re-check one join on the merged main at rehearsal.

## Process: gate tiers + worktree setup (branch fix/worktree-setup, small fix)
- User chose lighter gates for small fixes. Rules in CLAUDE.md "Gate tiers"; merge review round 1 REQUEST_CHANGES (loopholes for seed/demo scripts/build config/graph, "before every merge" wording, script could reinstall node_modules in the main checkout): fixed in this commit.
- 25d4b25 (per-port e2e via next.config distDir) reverted in 722ff70: no build-config change before the demo; one e2e runner per worktree stays the rule.

## Citation fix (branch fix/brief-cites-live-answers, Full tier: visible Lumen brief change)
- User chose "option 1": code adds an answer id when the line states the same figure (`src/lib/llm/cite-support.ts`). No re-warm, cache keys unchanged.
- qa PASS@9c3727e (676 tests, build; e2e 9/9, 8/9, 9/9, the failure was the judge-names flake) and final PASS@b5ab09a (e2e x3 27/27 after #11).
- ui PASS@9c3727e (minor: on /brief at 375, marks can wrap to their own line; backlog).
- merge-reviewer round 1 REQUEST_CHANGES (tier: needed ui + overseer); overseer GREEN@b5ab09a (60cf415).
- Merged to main tonight: #10 gate tiers + worktree setup script, #11 join test flake (test waited for the hidden streamed field; product kept typed text in 25/25 throttled runs).
- After merge: demo-ops re-saves golden so /admin Replay shows Judge B as source 1.

## Managers (branch block/7-managers, Full tier)
- Gates: security PASS@7b01de9 + delta PASS@02c85c0 (MEDIUM contract-reveal mismatch fixed: terms hidden until that client answers on the check, never on /managers); ui-reviewer FAIL@d301f19, FAIL@02c85c0, PASS@c444429 (loop 3); qa final PASS@66dc323 (875 tests, build, e2e x3 14/14, migration 7 on a copy of the demo DB, Lumen API dump vs main: only brand.kind, authorPhrase and the author role label differ).
- sec delta PASS@9bf5b62 (02c85c0..9bf5b62, covers the reveal fix, commission validation, seed 18%, new citation fields; 1 LOW: contractLength/exitTerms not checked against /a options, moved to the cite-excerpts follow-up). Overseer YELLOW@29fe647 (only the stale security gate; now fixed). Merge review round 1 REQUEST_CHANGES (same); nits fixed in 9bf5b62.
- Lumen-visible change, accepted by the orchestrator: citation author reads "Insider at Lumen Skincare" instead of "<Name> (insider)" (the label already names the person).
- lumen-regression fingerprint flake fixed in the test (nanoid ids ending in "-").
- Follow-up small PRs after merge: fix/manager-brief-latest, fix/manager-cite-excerpts. Then llm:warm on the demo DB, golden re-save, Lumen re-run with a phone join.
- fix/manager-brief-latest-v2 (Full tier: prompt bump + synthesis input): qa final PASS@69b601b (880 tests, build, e2e x3 14/14, new API-level test managers-brief-latest.qa.test.ts); security PASS@69b601b (1 LOW: test printed briefs, now behind QA_PRINT); merge review round 1 REQUEST_CHANGES (docs only, fixed). 14 manager warm keys change; re-warm after merge (31 jobs).

## LinkedIn connections (branch fix/linkedin-connections, Full tier)
- POST /api/connect/linkedin + /connect "LinkedIn connections" section with "Try a sample file". Evidence only (app_state), no graph change; lumen-regression unchanged. Gates pending.
- Instagram (demo data) card on /connect: GET /api/connect/instagram counts the seeded post evidence, read-only.
- fix/runbook-managers: qa PASS@1000e0b, security PASS@1000e0b, merge review r3 APPROVE@825188a (delta two runbook lines). Merged #15 (502f556).
- Leaner gates (user: "chomp down on reviews"): parallel gates, e2e once, no per-merge overseer. Merged #16 (c95a215).
- fix/manager-cite-excerpts-v2: security PASS@d92d8fb (LOW free-text redFlags/contact, fixed in 3b35990); ui-reviewer FAIL@d92d8fb (fee line vs sources, /dev/ui labels, deals denominator, 3-hop wrap; fixed in 8ff8c5f graph, 3b35990/41949f5 backend, cc8034b/1d75599/e8cde92 frontend, 023cb34 llm @6). 8 manager warm keys change again (brief @6); job count 31. Final parallel gates pending.
- Started: fix/live-domain-check (RDAP registration date on real domains in pasted offers), fix/gmail-connect (F13, headers-only, test mode).
- fix/live-domain-check (Full tier, lean gates): offer check shows when a real domain in the offer was registered (public RDAP, 2.5 s cap, 24 h cache in domain_lookups, migration 9; seed/test domains never looked up). Builder self-check done; gates: qa PASS@cd6eca3+ea62557 (997 tests, e2e 14/14), security PASS@cd6eca3, merge review APPROVE@cd6eca3, copy fix after review (no re-review: string-only).
- fix/linkedin-connections gates: qa PASS@ca094e6 (914 tests, e2e 16/16), security PASS@9f973ed, ui FAIL@9f973ed (sample shown as real network, 375 overflow) → fixed 29a98aa, ui PASS@29a98aa, merge review APPROVE@29a98aa. Merged main (docs conflicts only).

## Stripe invoices on /connect (branch fix/stripe-invoices, Full tier)
- PRD P1 "Invoices (Stripe)": test-key-only import (`POST /api/connect/stripe/import`, `GET /api/connect/stripe/status`), per-brand aggregates in app_state, `StripeConnect` section on /connect (hidden without a test key), `npm run stripe:testdata` for the user's own test account. Lumen path untouched (no evidence, tie or migration change).
- fix/stripe-invoices gates: qa PASS@01d6049, security PASS@261fba9+e937e41, ui PASS@261fba9+e937e41, merge review REQUEST_CHANGES@e937e41 → fixed 33d1174 → APPROVE@8413b17 (merged main). .gitleaksignore lists the old commits' fake test keys.

## F13 Connect Gmail (branch fix/gmail-connect, Full tier, lean gates)
- Presenter-only "Connect Gmail" on /connect: OAuth (gmail.metadata, PKCE, state cookie), headers-only scan of 500 recent messages, matched brand domains stored as 'gmail' evidence (count + dates), unmatched domains counted only. Migration 10 (renumbered from 8 after #17/#19) adds `evidence.source`; 'gmail' rows stay off scoring and the board (lumen-regression re-run after an import that matches Lumen and Glow). Hidden when GOOGLE_CLIENT_ID/SECRET are unset. Runbook has an optional Q&A step. Needs a real test with a Google test account once the OAuth client exists.
- Calendar added on the same sign-in (user-approved): calendar.events.readonly, last 12 months of attendee domains, `fields`-limited so titles never arrive; matched brands stored as type 'email' / source 'calendar' (meeting count + dates). UI moved to `GoogleConnect.tsx` (one-line render in ConnectView) so the Stripe/LinkedIn branches merge cleanly.
- fix/board-redesign (Full, user-approved): qa PASS@c7f300e (e2e x3 18/18) + PASS@d5005f6 (1129 unit, e2e 18/18); security PASS@c7f300e; ui FAIL@c7f300e (dropped step grey) → fixed d5005f6 → PASS@d5005f6; merge review APPROVE@c7f300e and @d5005f6.

## /connect layout (branch fix/connect-layout, Full tier)
- Buyers block (h2 "Your buyers", the one primary) and its result on top; "More sources" (Gmail, Stripe, LinkedIn, Instagram) as same-shaped cards, 2 columns from 1280px. One primary at a time: "Add your buyers (CSV)" → "See it on the board" (buyers + open check) / "Back to the board" (source result + open check) / "Next: pick a brand" (no open check). A source result from this visit scrolls into view and ends with a small link to the same place; one loaded with the page does neither. "Back to start" removed. Gmail and Calendar dates both read "Nov 28, 2026". No API, data or honesty-label change.
- Gates: ui PASS (1 major: source results below the fold at 1920, fixed in round 1); merge review asked for this entry.
- fix/starpath-contact (Full): F9 fix, Starpath Contact line names scouts@ only when that client answered (synthesizeManagerBrief@7). qa PASS@d70e8f6 (+e1b7cf6 edge tests; 1137 unit, e2e 18/18), security PASS (2 LOW: name-vs-id match, no code-level strip for live model; backlog), merge review: code clean @d70e8f6. After merge: re-warm the demo DB (8 synthesizeManagerBrief keys; job count stays 31).
- fix/stan-connector (Full): optional "Buyers from Stan" card on /connect, sample file "You share 4 buyers with Noor H." (display only, no ties; Lumen baseline unchanged), 20-buyer matching floor for Stan and the buyers CSV. Gates round 1 PASS@e415f45 (qa +65a29dc); round 2 fixes A-I. Gates@370c9a8: qa PASS (30/30 e2e, +73d43bc floor tests), ui PASS, security PASS (LOWs fixed after: buyers slot after parse, differencing limit noted), merge APPROVE. After-gate commit: buyers card drops the duplicate "no match" line under 20.
- fix/connector-lumen-ties: /connect samples lead into the Lumen demo. LinkedIn matches sort by people, then latest connection (sample: Lumen Skincare, Glow Agency, Kettle & Crumb); Instagram brands by posts, then paid + gifted (Lumen Skincare, Kettle & Crumb, Ironleaf Athletics). Four sample rows renamed that matched or shared a surname with board people (Greta Solberg, Pavel Brennan, Silas Harlow, Odile Ferrant). Display only; Lumen baseline unchanged. Gates: merge APPROVE@48aeeee, qa PASS@48aeeee (+ba2e830 sort tests, 28/28 e2e).
- docs/readme-refresh: README brought up to main 4ab1753 (/connect sources incl. optional Stan card, RDAP domain age, managers, route map, privacy, test counts; stale "not built yet" line fixed). Docs only.
- fix/design-polish (design pass): primary button is clear glass with a strong orange 1.5 px edge and orange text (light ink #b83c0a on a white .4 wash, dark ink #ffa86b on smoked glass); the look is a user decision (2026-12-06). Phone answers as one grouped card, success badge pops once after the tap. Fix round: no backdrop blur on the primary (it sits on glass that blurs; cut paint on the live board), offer form scrolls into view in one step (managers e2e click flake; a focus hold on the news column glide was tried and removed, main's glide is unchanged), long option labels wrap at 375, board Share brief at 48 px with a 2 px edge and a quiet Done, picked check in the primary ink, tray and header capsule padding at p-1, hover only on pointer devices with a brighter dark hover, no pop when a done link reopens. Final round: AI strip "Dropped ... with no source" in ink with a red shield (not Share brief's orange), dark `--line-strong` #5a6475 → #8590a2 (unpicked radio ring 3:1+ over every field light; map strokes unchanged). Gates: ui PASS@4ca57c1; qa 32/32 e2e + managers 16/16 @4ca57c1 (found the focus-hold bug; merge review REQUEST_CHANGES for it) → hold removed; ui spot-check@e49ec40 found the opening offer form glided off a 1080 screen (main's glide counted growth below the visible top as a jump) → only moves at or above the visible top count, failed offer check scrolls its error into view. Final @cef2da6: typecheck and lint clean, 1189 unit, full e2e 39/39, managers ×8 16/16, scroll-glide-hold + offer-visibility + phone specs (phone-design, join-form, judge-names, core-flow) ×3 51/51. Then ui and QA found a failed offer check (503) could still glide its error off screen (brand board, and manager board 3/8 at 1920): the form now holds the glide (`data-glide-hold`, 1 s) while it scrolls its error into view; jumpDelta counts the column top padding; QA jumpDelta edge tests added. Final @9f63a8a (code @ff3d18f): typecheck and lint clean, 1195 unit, full e2e 41/41, offer-visibility + scroll-glide-hold + managers + core-flow ×3 36/36, offer-visibility "503" ×8 32/32 (manager and brand, 1920 and 1280). Gates @67d5c7e: merge APPROVE, qa PASS (41/41, offer-visibility ×8 48/48, ×3 54/54), ui FAIL (close not framed on the Lumen board, failed check swung the column 585 px). Last round (user-approved): flags arriving glide the column to the compact brief (the first claim always in view; manager at 1280x720 scrolls 60 px because its 6-line brief and first claim do not fit together), a failed check restores the column offset before showing the error, the hold drops the glide spacer. ui-reviewer scripts: Lumen 1920 failed check 193→285 (was 193→778), flags frame at scrollTop 0 on Lumen 1920/1280 and manager 1920 (was 193-545 on Lumen 1920), manager 1280 at 60 (was 238). Final @64f53cc: typecheck and lint clean, 1197 unit, full e2e 45/45, offer-visibility ×8 80/80, scroll-glide-hold + managers + core-flow ×3 18/18.
- fix/bridge-map: board route map drawn like the logo (answered routes solid ember with the logo gradient, forwarded ember glow + dots, pending faint warm neutral, white You, ember brand disc with halo, map scaled up); Answered pills and phone path lines ember too (user's call). Builder: 1197 unit, e2e 45/45, core-flow+scroll+managers x3 21/21. Merge review @452e4b6: code clean, docs fixed after.
- fix/brand-assets: Bridge logo (public/brand/, src/app/icon.svg + apple-icon.png), BrandLockup in page headers, bridge field background on start/connect/phone, send hint under the managers referral, README banner (docs/images/header.png). Merge review @4f28f74 REQUEST_CHANGES (broken PNG icons, docs, copy); fixed in the next commit.
