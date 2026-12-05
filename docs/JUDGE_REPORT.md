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
