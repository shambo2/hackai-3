# Witness — Judge Reports

## 2026-12-05 04:34 — After Block 2 (block/2-live-demo @ 06e0e15)

Walked as a room judge on the fixture dev server (http://localhost:3230, `NEXT_PUBLIC_USE_FIXTURE=1`): `/` → `/check/demo-run` (about 15 s compressed run) → `/check/demo-end` → `/join?slot=a` → `/f/FIXTUREjudgeAtoken0000_A` → `/a/FIXTUREjudgeBtoken0000_B` → `/brief/demo-end` → `/admin` (locked; secret not entered). Board at 1440×900 and 1280×720, phones at 375×812. `npx vitest run`: 46 files, 405 tests pass, including `src/app/api/__tests__/demo-run.test.ts`, which drives the whole DEMO_TIMING script through the real API routes. Caveats: the fixture server does not touch the real API, SSE or DB, so the real-server path is judged from those tests and the code. `OPENROUTER_API_KEY` is empty and `llm_cache` in `data/app.db` holds 0 rows, so no model output has ever reached the screen.

### Scorecard
| Criterion | Score | Why |
| --- | --- | --- |
| Functionality | 6 | The whole run plays end to end with no dead ends, and the API is covered by a scripted e2e test. I only saw it on fixtures, though, and the LLM layer has never produced real output. |
| Creativity | 7 | Finding insiders from evidence, then the warm path, then a live stall and reroute, then a claim-by-claim offer check, is a fresh take next to the 30 "AI networking" intro tools. The reroute beat sticks. |
| Requirements | 7 | All four parts of the brief are on screen: the brand on `/`, "Judge B via Judge A" paths, cited talking points, and the drafted intro. But the live insider's one tap ("Would you work with them again?") does not supply the talking points. |
| Best Design | 6 | Phone pages and `/brief` are polished: serif heads, one CTA, sticky Send. The projector board is weaker: at 1280×720 the map is a thumbnail with overlapping labels, the layout jumps when news arrives, and raw IDs (`ans_judgeB`) show in mono. |
| Most AI Native | 4 | With no key, DEMO_MODE builds the brief from deterministic templates (`src/lib/llm/demo.ts` `buildDemoBrief`) and the offer check from `checkOffer.json`. Nothing on screen shows the AI doing work a rules engine couldn't. |
| Best for Creators | 7 | "Ask for $1,800, go direct not through Glow Agency (paid 97 days late), ask for Dana" is exactly what a 10K creator wants. But they can't bring their own network yet (no Gmail or CSV), so on day one they'd ask "where do my insiders come from?" |
| Overall (finalist likelihood) | 6 | A clean, coherent 4-minute story. Making the AI visibly real and the map readable on the projector would get it to finalist level. |

### Demo walk
| Time | Step | works/fallback/broken | Notes |
| --- | --- | --- | --- |
| 0:00–0:30 | Hook | works | `/` is clean: one question, goal prefilled, one orange button. Light page, then a dark board: deliberate, but the cut is jarring. |
| 0:30–1:00 | Pick Lumen Skincare, "paid reel deal" | works (fixture); fallback on the real server | Typing plus Enter is 2 actions, and the board appears in under 2 s. On the real server, `parseTarget` is served from the DEMO_MODE fixture (the "cached parse" fallback) because the key is unset. |
| 1:00–1:45 | 3 insiders, evidence chips, warmest paths | works | Headline "3 insiders, 3 warm paths" reads in 5 s. Scoring and paths are deterministic and real. `matchEvidence` is a fixture. Confusing: "Met in person 92%", "Shared buyers 72%" (percent of what?). At 1440×900 the graph fills only about 40% of its frame, and the legend pill sits under the Next dev badge (dev only). Judge B's chip already shows "Invoice $1,800 · paid in 58 d" before they answer. |
| 1:45–2:30 | Judge A forwards, Judge B answers | works, with a gap | `/join`: 1 tap ("I'm in", name optional). `/f`: 1 tap ("Forward to Judge B"). The page was blank for about 2 s before "Sent to Judge B. Thanks!" (dev build; recheck on `next start`). `/a`: 2 taps (Yes + Send), but rate, days and contact sit under "Add details (optional)" (commit 06e0e15). The PRD punchline "Paid $1,800, net-60, ask for Dana" therefore needs 3 more taps plus typing, or `/admin` Trigger answer. Also, `/f` tells Judge A that "Judge B invoiced Lumen Skincare $1,800", which exposes the insider's private invoice to a third party. |
| 2:30–3:00 | Stall, then reroute; late answer "97 days late" | works (scripted timers by design) | "Noor Haddad didn't answer in time · Stalled · Looking for another path…", then "Rerouted: trying Dev Arora through Owen Takahashi". Clear. On the real server it lands at about 2:30 (`DEMO_STALL_AFTER_MS` 100 s from a t0 of about 0:50) and the late answer at about 2:40. The map relayouts at this moment; at 1280×720 "Kofi Mensah" sits on top of "Riley Moreau (you)". |
| 3:00–3:30 | Brief with citations, intro through Judge A | fallback (DEMO_MODE template engine, no LLM) | Header becomes "Your brief is ready". 3 lines, each with tappable citation chips that open a source popover ("Answer ans_judgeB · Paid $1,800, net-60 · Open source"). "1 line was left out because it had no source" is shown, but the dropped line itself isn't. The intro sits behind a disclosure, 1 tap. At 1280×720, CONTACT and the intro are below the fold. |
| 3:30–4:00 | Paste scam-ish offer, red flags | fallback / at risk | The fixture board pre-plays the offer with a single flag ("$49 onboarding fee · Contradicted"). On the real server, DEMO_MODE only matches offers containing "starter" plus lumen/glow (`DEMO_OFFER_TEXT` in `src/lib/llm/demo-ids.ts` gives 6 claims). The fixture's "$49 onboarding fee" text would `demo_miss`, and `DEMO_RUNBOOK.md` never prints the exact paste text. The Offer check panel also jumps above the brief, pushing the brief down mid-close. |

Timing: the runbook budget of 3:50 holds on paper. Live risk sits in 1:45–2:30: if Judge B opens the details, add 15–20 s. The board itself never waits on a spinner without a label.

### Scope F1–F16
| ID | Status | Evidence |
| --- | --- | --- |
| F1 | done | `src/app/page.tsx` (brand + prefilled goal). The offer is pasted on the board (`src/components/board/OfferBox.tsx`), not at start. |
| F2 | done | `scripts/seed.ts`, invented names, `.demo` handles |
| F3 | done | `src/lib/graph/score.ts` (+ tests); evidence chips on the board |
| F4 | done | `src/lib/graph/paths.ts`, `rank.ts`; "via Judge A" plus tie chips; "Why Judge B" on `/f` |
| F5 | done | `/f/[token]`, `/a/[token]` at 375 px, one-handed, sticky CTA |
| F6 | done | `src/app/api/checks/[id]/stream`, board SSE client (fixture stream seen; real SSE covered by the demo-run test) |
| F7 | done | `src/lib/graph/reroute.ts`, `/api/admin/stall`, visible Stalled → Rerouted |
| F8 | done | Brief panel + `/brief/[id]` + intro draft (DEMO_MODE templates today) |
| F9 | done | `src/lib/graph/grounding.ts`, `insertGroundedBriefItems`, DB triggers; "1 line was left out" |
| F10 | done | events table, `/api/admin/replay`, golden save/replay (`scripts/demo/golden.ps1`) |
| F11 | done | `/join?slot=a|b`, first claim wins, QR via `scripts/demo/qr.ps1` |
| F12 | done (fragile) | `OfferBox` + `checkOffer`; DEMO_MODE matches only the rehearsed text |
| F13 | missing | no Gmail code (Block 8) |
| F14 | missing | no CSV/hash upload (Block 8) |
| F15 | partial | seeded `pf_*` public facts used by the offer check; no web search |
| F16 | missing | expected (first in the cut order) |

No F3–F10 red alerts. Nothing has been cut yet, and F13–F16 are simply not built, which is consistent with the cut order.

### Judge objections
| Objection | Answer today | Shown on screen? |
| --- | --- | --- |
| "Will insiders answer?" | The ask comes through a friend and takes one tap; you just watched Judge B answer. | Yes, live on the judges' phones. Weakened if Judge B's tap carries no rate. |
| "Where does the network come from?" | Evidence sources plus contacts; seeded for the demo. | No. Gmail and CSV aren't built, so this is said, not shown. |
| "Isn't this Clara for Creators?" | Clara rates known brands; this gives a person, a path, cited points, and covers agencies. | Partly: the "Glow Agency paid 97 days late" line covers an unreviewed agency. |
| "Is the AI making things up?" | Every line cites an answer or receipt; uncited lines are dropped. | Yes: citation popovers, the Sources list on `/brief`, and the "1 line was left out" note. The dropped line isn't visible. |
| "Isn't this a connector app?" | The intro is a side effect; the brief is the product. | Yes: the brief dominates the end state, and the intro is one disclosure. |
| NEW "Is any AI actually running?" | Today, honestly no: DEMO_MODE templates, key unset, cache empty. | No. This is the biggest exposure for the Most AI Native prize. |
| NEW "You already know Judge B was paid $1,800, so why ask? And you just showed my invoice to my friend." | None prepared. | It's on screen, against us: the board chip and `/f` "Why Judge B" show the amount. |
| NEW "What does 'Met in person 92%' mean?" | Tie strength. | No label or tooltip; it reads as jargon. |
| NEW "These are all fake people." | Seeded network with invented names; the two judges are real and the reroute is live. | Partly: the judges' real names show if they type them at `/join`. |
| NEW "Why would an insider help a stranger?" | It comes from a friend, and it takes 10 s. | No reciprocity shown (e.g. "you'll see the brief too" or "creators helping creators" counts). |

### AI-native verdict (DEMO_MODE question)
With fixtures, the output reads like AI (fluent, tailored sentences), but nothing on screen claims or proves generation. A skeptical judge who asks "is this a template?" gets a "yes" today (`buildDemoBrief`). What to show:
1. **Set the key and warm the cache** (`scripts/demo/warm.ps1`) so DEMO_MODE serves real model output cache-first. Then "outputs pre-computed by the model and cached" is a true sentence.
2. **One visible AI strip on the board** showing what the model did at each step: "Read 'Lumen Skincare' as lumenskincare.example, agency Glow Agency"; "Matched 'Lumen Beauty Inc.' invoice to Lumen (fuzzy)"; "Wrote 4 questions for this brand and goal".
3. **Show the dropped line struck through**, labelled "no source, removed". It proves the model drafted something and deterministic code policed it, which is the strongest AI-native-with-guardrails beat.
4. **Use the rich 6-claim offer** (`DEMO_OFFER_TEXT`): domain age, rate vs insiders, net-15 vs 97 days, $149 fee, "Dana approved you", 24 h deadline, each with a cited verdict. A rules engine can't split free text into claims; that's the moment the room sees the AI.
5. Optional, with a live key: let a judge type one sentence into "Anything else?" and watch it appear, synthesized, in the brief.

### Top 3 gaps (ranked by score gain per hour)
1. **Judge B's one tap doesn't produce the punchline.** The required question is "Would you work with them again?", while rate, terms and contact are optional and hidden, so the live answer card and brief lose "$1,800, net-60, Dana". Make the rate the one required tap (or rate + contact as two short groups, "again" optional). Drop the amount from `/f` "Why Judge B" and from the pre-answer board chip ("worked with Lumen this fall · invoice"). Put the exact Judge B taps and `DEMO_OFFER_TEXT` in the runbook. Moves Requirements +1, Functionality +0.5, and defuses the privacy objection. Est. 0.75 h. Owners: frontend-engineer (pages), demo-ops (runbook script).
2. **The AI is invisible and, today, not real.** Set `OPENROUTER_API_KEY`, run `warm.ps1` so the cache holds real outputs, add a compact "what the AI did" strip (parse, evidence matches with reasons), show the dropped uncited line struck through, and make sure the real 6-claim offer check is what plays at 3:30. Moves Most AI Native +2 to +3, Creativity +0.5. Est. 2–3 h. Owners: llm-engineer (warm, cache, expose match reasons in events), frontend-engineer (strip, dropped line). The key itself is the user's action.
3. **The map is unreadable on the projector.** At 1280×720 it shrinks to a thumbnail with label collisions ("Kofi Mensah" over "Riley Moreau (you)", "Maya Lindqvist" over "Lumen Skincare"). At 1440×900 the graph uses about 40% of its frame, and the panel order jumps (Offer check above Brief). Keep the map size stable, zoom-to-fit with padding, run label collision avoidance or show labels only on lit paths, keep the brief above the offer check, and label tie-strength percentages ("how well they know each other"). Moves Best Design +1.5, Functionality perception +0.5. Est. 1.5 h. Owners: ui-designer (layout and spec), frontend-engineer (graph).

Also noted: `/admin` says "Presenting through the tunnel? Open this page on the tunnel address", which contradicts the runbook rule "board and /admin only on localhost". Raw IDs (`ans_judgeB`, `ev_lumen_invoice_1`) appear on the board and `/brief`. A blank frame of about 2 s follows the Forward tap on `/f` in the dev build.

### Previous gaps: closed / still open
- No previous judge entry (the Block 1 judge was waived because nothing could be demoed). From PROGRESS carry-over: the `/f` demo_miss intro fallback is closed (`src/lib/server/intro.ts`); the routes panel at 1280×720 is closed (no nested scroll seen, but the map is now the casualty); projector contrast ≥7:1 is still open (Block 9).

## 2026-12-05 10:16 — After Block 3 (block/3-demo-strength @ ab4059f)

Walked on my own fixture dev server: a `git archive` of ab4059f in the scratchpad, `NEXT_PUBLIC_USE_FIXTURE=1`, port 3247, stopped afterwards. The only change to the copy was `turbopack.root`, so the node_modules junction resolves. Route: `/` → Find insiders → full compressed run → `/check/demo-end` (Show brief) at 1440×900 and 1280×720 → `/f` and `/a` at 375×812, including the rate tap and Send. Unit tests on that copy: 51 files, 459 tests, all pass. The OpenRouter key is still unset. As before, the fixture server skips the real API and SSE, so the real path is judged from tests and code.

### Scorecard
| Criterion | Score | Why |
| --- | --- | --- |
| Functionality | 7 (+1) | Every beat plays with no dead ends. `/a` requires the rate tap and says "Pick one to send your answer." if you skip it. The headline narrates each phase ("Noor didn't answer, trying another path", "Writing your brief"). Still fixture-only, and no model call has ever run. |
| Creativity | 8 (+1) | Three beats together: the board says "Matched 4 of 5 records" with a reason per record; code visibly removes the uncited line; the 6-claim offer verdicts come contradicted first. That's a distinct shape from the intro-tool crowd. |
| Requirements | 8 (+1) | Pick the brand; see "Judge B via Judge A"; talking points cite the live insider ([1] = Judge B's answer); reach the goal with the brief and the intro through Judge A. The insider's one tap now feeds the "Ask for" line. |
| Best Design | 7 (+1) | The map reads at both sizes: lit-path labels only, "You" instead of a full name, nothing overlaps. Ties now read "strong tie" or "medium tie". All 6 claims fit at 1280×720. Weak spots: the brief folds to a one-line bar at the climax, "Share brief" appears twice, and contradicted claims are truncated with the reason hidden. |
| Most AI Native | 6 (+2) | The strip shows what the AI did (read the brand, matched records with reasons, wrote questions, drafted lines, dropped uncited, checked claims), and code-run steps carry a "(code)" tag. With no key, the real server will honestly say "demo", which tells the room it's templates. The fixture's "all cached" is not what the room would see. The dropped line ("bonuses for reels over 50K views") is planted on purpose in the demo brief. |
| Best for Creators | 7 (=) | The outcome is concrete: $1,800, go direct, Dana, the agency paid 97 days late, and a scam offer taken apart. But a creator still can't plug in their own network (F13/F14 not built). |
| Overall (finalist likelihood) | 7 (+1) | A solid finalist demo once the AI labels can truthfully say cached or live. |

### Demo walk
| Time | Step | works/fallback/broken | Notes |
| --- | --- | --- | --- |
| 0:00–0:30 | Hook | works | Unchanged clean start page. |
| 0:30–1:00 | Pick target | works (fixture); on the real server the parse is a DEMO_MODE fixture, labelled "demo" | Type + Enter, "Finding insiders…" on the button, board in about 2 s. |
| 1:00–1:45 | Insiders + paths | works | "3 insiders, 3 warm paths". The strip starts with "Read the brand → Matched 4 records"; tapping it lists 4 matches, each with a reason ("Glow Agency runs Lumen Skincare's creator deals"). Chips say "Invoice to Lumen Skincare 6w" with no amount. Ties read in words. |
| 1:45–2:30 | Judge A forwards, Judge B answers | works | `/f`: "Why Judge B: Judge B sent Lumen Skincare an invoice 40 days ago" (no $). 1 tap. `/a`: rate is required (4 bands); "Who should Riley ask for? (optional)" sits right below; Send is sticky. That's 2 taps, or 3 with Dana. In dev, Sending took about 5 s; recheck on `next start`. |
| 2:30–3:00 | Stall → reroute, late answer | works (scripted timers) | Headline "Noor didn't answer, trying another path", Rerouted chip, "Trying Dev Arora through Owen Takahashi instead." Readable at 1280×720. |
| 3:00–3:30 | Brief + intro | fallback (DEMO_MODE, labelled "demo" on the real server) | "Writing your brief": lines arrive one by one, then the struck-through "Lumen usually pays bonuses for reels over 50K views. — removed: no source". |
| 3:30–4:00 | Offer red flags | works (fixture); fallback on the real server (fixture `checkOffer`) | 6 claims, contradicted first: official partner, net-15, $149 fee contradicted; $2,500, Dana approval, 24 h unverified, each with a source number. Once the offer starts, the brief folds to "Your brief · 3 talking points [Share brief] [Show]". |

The timing budget is unchanged at about 3:50. One script risk: if Judge B taps only the $1,500–$2,000 band, their answer card shows the band, not "$1,800, net-60" as `DEMO_RUNBOOK.md` line 113 promises. The brief's "$1,800" then comes from the invoice citation.

### Scope F1–F16
Unchanged since Block 2: F1–F11 done, F12 done (now the full 6-claim check), F13 and F14 missing (Block 8), F15 partial (seeded public facts), F16 missing. No F3–F10 alerts.

### Judge objections
| Objection | Answer today | Shown on screen? |
| --- | --- | --- |
| "Will insiders answer?" | One tap through a friend; watch Judge B. | Yes. |
| "Where does the network come from?" | Seeded; evidence sources are planned. | No (F13/F14 missing). |
| "Isn't this Clara?" | A person, a path, and cited points, for an unreviewed agency too. | Yes: the Glow Agency line, plus offer claims checked against insiders. |
| "Is the AI making things up?" | Every line is cited; uncited lines are removed by code. | Yes: the struck-through line "removed: no source", and "Dropped 1 uncited (code)" in the strip. |
| "Connector app?" | The brief is the product. | Partly: at the close the brief is folded behind "Show". |
| "Is any AI actually running?" | The strip names the source of every step. | Honest, but without a key the label reads "demo". The answer improves only with the key and a warm cache. |
| "You leaked my invoice to my friend." | Amounts are hidden until the insider answers. | Closed: no $ on the board chips or on `/f`. |
| "Was that dropped line a real hallucination?" | New risk: it's a planted demo line. | Say "the drafter is told to stay grounded; here's the guard catching one" only if a live or cached model produced it. |

### Top 3 gaps (ranked by score gain per hour)
1. **Make the AI labels say cached or live, not demo.** Moves Most AI Native +1.5 and Overall +0.5; est. 1 h after the key. Owners: user (key), llm-engineer (warm with the judge names), demo-ops (verify).
   - Set `OPENROUTER_API_KEY`, run `npm run demo:warm` / `warm.ps1` with the server's real inputs.
   - Walk the real server (`next build && next start`, SSE on localhost) and confirm the strip reads "cached" for every LLM step and "code" for grounding.
   - If the model never drafts an uncited line, keep the planted one only with a label the presenter can defend, or show "Every line cited".
2. **The runbook doesn't match the taps.** Moves Functionality +0.5 by de-risking; est. 0.5 h; owner: demo-ops.
   - Write Judge B's exact taps in `DEMO_RUNBOOK.md` ("$1,500–$2,000, then Dana, then Send"), and change the expected card to what those taps produce.
   - Print `DEMO_OFFER_TEXT` verbatim so the presenter pastes the text DEMO_MODE matches.
   - Rehearse once with two real phones over the tunnel on the production build.
3. **The climax hides the product.** Moves Best Design +0.5 to +1 and Requirements (the brief is visible at the close); est. 1 h; owners: ui-designer, then frontend-engineer.
   - At the offer beat the brief folds to one line and "Share brief" appears twice.
   - Keep the 3 talking points visible as a compact list beside or above the claims.
   - Show a one-line reason under each contradicted claim instead of a truncated quote.
   - Keep a single Share CTA.

Next after these: F14 hashed-CSV upload, so a creator can answer "where does my network come from" on screen (Best for Creators +1, est. 2–3 h, backend-data + frontend-engineer).

### Previous gaps (from 06e0e15): closed / still open
1. Judge B's tap and the privacy leak: **closed on screen**. Rate required, contact optional and visible, amounts hidden on the board and `/f`. **Still open:** the runbook still promises "$1,800, net-60" on the card and doesn't print the offer text.
2. AI invisible: **closed on screen**. The strip has reasons, the struck-through dropped line works, the 6-claim offer plays contradicted first, and the source labels are honest. **Still open:** no key and an empty cache, so the real demo will say "demo".
3. Projector map: **closed**. No label collisions at 1440×900 or 1280×720, tie strength in words, all 6 claims fit at 1280×720.
- Others: `/admin` tunnel hint **closed** (string gone). Mono IDs on the answer card **closed**. The blank frame after Forward was not rechecked this round (dev build).

## 2026-12-05 11:45 — After Block 4 (block/4-network-polish @ 778bb7e)

Walked on my own fixture dev server: a `git archive` of 778bb7e in the scratchpad, `NEXT_PUBLIC_USE_FIXTURE=1`, port 3248, stopped afterwards. Only `turbopack.root` was changed in the copy. Route: `/` → "Where does your network come from?" → `/connect` → Use sample list → See it on the board → full run → end state at 1440×900 and 1280×720 → `/join?slot=b` → `/a` and `/f` at 375×812, plus `/connect` at 375 (no horizontal overflow). Unit tests on that copy: 58 files, 556 tests, all pass. The OpenRouter key is still unset. The fixture server skips the real API, SSE and DB, so the real-server path (live `tie.added`, the "AI (demo):" label) is judged from the code and tests.

### Scorecard
| Criterion | Score | Why |
| --- | --- | --- |
| Functionality | 8 (+1) | The full run plays with no dead ends. `/connect` reports "Read 58 rows · 54 buyers · 3 repeats skipped", then "You and Ravi Menon share 15 buyers — new connection", and links to the board. The brief now ends with "Got an offer? Paste it to check it". Still fixture-only on my side, with no model call. |
| Creativity | 8 (=) | Counts-only buyer overlap that creates a warm path is a smart second network source. The core loop is unchanged. |
| Requirements | 8 (=) | All four parts of the brief are on screen, and "where do the people come from" now has its own page. |
| Best Design | 8 (+1) | The close keeps the brief as a three-row card (Ask for / Avoid / Contact) above six tagged claims ("Sender · …", "Pay terms · …", "Upfront fee · …"), with one Share brief and no jumps. Phones are clean (`/a`: rate bands, "Add details (optional)", sticky Send). At 1280×720 the brief lines and claim reasons are truncated, and a focus bracket stays on "Drafted 4 lines" after its popover closes. |
| Most AI Native | 6 (=) | The strip and its popovers are good ("Matched 4 of 5 records" with reasons; "Checked by code, not the model"). The source text is honest. But with no key the real board heads the strip "AI (demo):". The room is told it's templates, so there's nothing new to score until the cache is warm. |
| Best for Creators | 8 (+1) | "Add your buyers (CSV)" and "We hash every email … No one sees your buyers" answer "where's my network?" in a way a 10K-follower storefront creator would try tomorrow. |
| Overall (finalist likelihood) | 7 (=) | Polished and coherent. The single biggest lever left is making the AI label read "cached" or "live"; with that it's an 8. |

### Demo walk
| Time | Step | works/fallback/broken | Notes |
| --- | --- | --- | --- |
| 0:00–0:30 | Hook | works | Start page now has "Where does your network come from?" under the button. It's quiet enough not to distract. |
| 0:30–1:00 | Pick target | works (fixture); fallback on the real server (demo parse) | 2 actions. |
| 1:00–1:45 | Insiders + paths | works | "Looking for creators who worked with Lumen Skincare · Checking invoices, emails and paid posts in your network", then the paths. The strip grows step by step. |
| 1:45–2:30 | Judges | works | `/join` takes 1 tap and goes straight to `/a`. `/a` needs a rate band, then Send. The runbook now scripts these taps exactly and says the card shows the band. |
| 2:30–3:00 | Stall / reroute / late answer | works (scripted timers) | Unchanged; clear. |
| 3:00–3:30 | Brief + intro | fallback (demo templates; "AI (demo):" on the real board) | The struck-through uncited line shows while the brief is expanded. In the compact close state it lives only in the strip ("Dropped 1 line with no source"). |
| 3:30–4:00 | Offer | works (fixture); fallback on the real server | "Got an offer? Paste it to check it" sits next to "Intro request through Judge A". The runbook prints the offer text verbatim. 6 claims, contradicted first, each with a tag and source. |
| extra | `/connect` | works (fixture) | 2 taps: Use sample list, then See it on the board. Not in the 4-minute script. In fixture mode the board doesn't show the Ravi tie; on the real server it does, via `tie.added` on the active check. |

### Scope F1–F16
F1–F12 done. **F14 done** (`/connect`, `POST /api/connect/csv` and `/sample`, HMAC-SHA256 with a salt, counts only, overlaps below the threshold hidden). F13 missing (Gmail), F15 partial (seeded public facts), F16 missing. This follows the cut order (F13/F14 can go together; F14 was the cheaper half). No F3–F10 alerts.

### Judge objections
| Objection | Answer today | Shown on screen? |
| --- | --- | --- |
| "Will insiders answer?" | One tap through a friend. | Yes. |
| "Where does the network come from?" | Your buyer list, hashed, counts only; it adds the Ravi tie. | **Yes, now** (`/connect`), but only if the presenter goes there. |
| "Isn't this Clara?" | A person, a path, and cited points, for agencies too. | Yes. |
| "Is the AI making things up?" | Cited lines; code drops the uncited one. | Yes (strip step, plus the struck line when the brief is expanded). |
| "Connector app?" | The brief is the product. | Yes: the brief stays on top at the close. |
| "Is any AI running?" | Honestly labelled. | Today it says "AI (demo):". Needs the key. |
| NEW "You say no one sees my buyers, but your server gets the raw emails." | Hashed on arrival, never stored or shown. | Partly. To claim "never leaves your device", hash in the browser. |

### Top 3 gaps (ranked by score gain per hour)
1. **Key and a warm cache, so the strip reads "cached" or "live".** Unchanged #1. Moves Most AI Native +1.5 to +2 and Overall +1; est. 1 h after the key. Owners: user (key), llm-engineer (warm with the judge names), demo-ops (walk the real `next start` build and confirm no "(demo)").
2. **Put `/connect` into the demo story.** Moves Best for Creators +0.5 and makes the "where's the network" answer visible; est. 0.5–1 h. Owners: demo-ops (runbook), frontend-engineer (board callout).
   - Today it's an extra page reached only from a small link, so the room may never see it.
   - Either add a 10 s beat before Pick target ("my buyer list just added a path through Ravi") with the board visibly using it (a Ravi path or a "new tie" toast), or rehearse it as the scripted Q&A answer.
   - Add a runbook line in either case.
3. **Truncation at 1280×720.** Moves Best Design +0.5; est. 0.5 h. Owners: ui-designer, then frontend-engineer.
   - The brief's punchlines ("Ask for $1,800 for one reel; Lumen has paid th…") and claim reasons ("Lumen's real site is lumenskincare.ex…") are cut on a 1280-wide projector.
   - Allow 2 lines, or shorten the copy, for the 3 brief rows and the 3 contradicted claims.
   - Clear the leftover focus bracket on the strip after a popover closes.

Low: the client fixture's Judge B card still shows "$1,800 · 60d · Dana", while the runbook promises the band. A judge never sees the fixture, but the video script must use the real taps.

### Previous gaps (from ab4059f): closed / still open
1. Key and a warm cache: **still open** (user action). The labelling is honest: "AI (demo):" when every step is a template.
2. Runbook taps and offer text: **closed**. "Judge B's taps (say exactly this)", the band on the card, `DEMO_OFFER_TEXT` printed verbatim.
3. Brief hidden at the close: **closed**. The compact three-row brief stays visible, there is one Share brief, and the claims carry tag and reason (truncated at 1280, see gap 3).
- F14 "where's my network": **closed** (built and walked).
