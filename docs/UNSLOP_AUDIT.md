# Unslop audit: user-facing copy

Mode: check (read-only). Branch `block/4-network-polish`, Dec 5, 2026. No app or doc file was changed; this report is the only new file.

Register: product UI copy (labels, buttons, errors, empty states) plus docs/tech, with slide strictness for labels. The bar for every suggestion is the "keep the demo simple" rule: a first-time judge gets it in 5 seconds. Suggestions keep every number, every honesty label ("(demo)", "removed: no source", Live/Cached/Demo/Checked by code) and every source label. The product name stays a placeholder.

Severity: P0 = trust breaker (false or unsourced claim, unfilled placeholder), P1 = clear tell or a line that will confuse the room, P2 = polish. "Defect" means fix it; "defensible" means it can stay as is, with the reason given.

Scope read: `src/app/**` pages and layout metadata, `src/components/**`, `src/lib/client/**`, `src/lib/server/**` strings, `src/lib/llm/demo-fixtures/*.json`, `src/lib/llm/demo.ts`, `src/config/brand.ts`, `README.md`, `docs/launch/*.md`, `docs/DEMO_RUNBOOK.md`. Skipped: code comments, tests, logs, and `src/app/dev/ui` (dev-only gallery, not served in the demo build).

## Counts

| Owner | P0 | P1 | P2 |
| --- | --- | --- | --- |
| frontend-engineer | 0 | 3 | 8 |
| ui-designer | 0 | 0 | 5 |
| backend-data | 0 | 0 | 6 |
| llm-engineer | 2 | 0 | 6 |
| launch-writer | 4 | 3 | 9 |
| demo-ops | 0 | 7 | 7 |
| **Total** | **6** | **13** | **41** |

## Top 5 fixes

1. **LLM-1 (P0).** The demo brief's opener invents "Lumen's next launch". Nothing in the data mentions a launch, and the line cites only Judge B's answer. It shows on the board during the demo.
2. **LLM-2 (P0).** "Ask for $1,800 for one reel" cites an invoice whose popover reads "for 1 reel + 3 stories" and shows no dollar amount. A judge who taps the citation sees a mismatch in the one feature the pitch is built on.
3. **LW-1, LW-2, LW-3 (P0).** README, Devpost and the video script say the CSV customer-list upload is not built. It is built (`/connect`, `src/lib/server/buyers.ts`), and the runbook already demos it.
4. **DO-1, DO-3, DO-4, LW-5 to LW-7 (P1).** The spoken lines name buttons that don't exist ("Start", "Paste an offer"; the app says "Find insiders" and "Got an offer? Paste it to check it"). The closing line "Reach anyone through the people who've been there." is an aphoristic kicker that claims more than the product does. Changing the offer button to "Paste an offer" (UI-4) and saying "Find insiders" fixes most of this.
5. **DO-5, DO-6, DO-7 (P1).** Three judge-objection answers overclaim: "uncited lines are dropped before you see them" (the board shows them struck through), "Real: … the brief" (in DEMO_MODE the brief is a template), and "Gmail metadata, storefront overlap" (neither exists).

Next in line: FE-1 (Judge A's phone reads "what Lumen Skincare pays for a paid reel deal") and FE-2 ("Our assistant is busy", for an assistant the product doesn't have).

---

## frontend-engineer: pages, client helpers, phone, home, connect, admin

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| FE-1 | P1 | `src/components/phone/MutualView.tsx:67` | `` `${d.requester.name} wants to know what ${d.brand.name} pays for a ${d.goal}.` `` (renders "…what Lumen Skincare pays for a paid reel deal.") | `` `${d.requester.name} is weighing a ${d.goal} with ${d.brand.name} and wants to know what they pay.` `` | Defect. "pays for a paid" is the first sentence Judge A reads on stage. |
| FE-2 | P1 | `src/lib/client/api.ts:54` | `"Our assistant is busy right now. Try again in a moment."` | `"The AI step didn't finish. Try again in a moment."` | Defect. The product has no "assistant"; the server already says "The AI step is unavailable right now" (`http.ts:25`). |
| FE-3 | P1 | `src/lib/client/join.ts:18` | `does: "You'll get a few quick questions about a brand. A few taps."` | `does: "You'll get one quick question about a brand. One tap, then Send."` | Defect. Contradicts the one-tap pitch: the rate band is the only required tap, the rest folds under "Add details (optional)". |
| FE-4 | P2 | `src/components/home/StartForm.tsx:46` | `"We don't know that brand yet. Try another name."` | `"No one in this network has worked with that brand yet. Try Lumen Skincare."` | Defect (minor). The client text hides the server's better message (`create-check.ts:25`), which names the demo brand. A judge typing their own brand at the booth gets a dead end. |
| FE-5 | P2 | `src/components/home/StartForm.tsx:90` | `Where does your network come from?` | `Add your own customer list` | Defensible as a question link, but a teaser. The noun label says what the page does. |
| FE-6 | P2 | `src/app/connect/page.tsx:6`, `src/components/connect/ConnectView.tsx:83` | `"Where your network comes from"` | `"Shared buyers"` (or `"Add your customer list"`) | Defensible; teaser-style heading. A noun label names the content. |
| FE-7 | P2 | `src/components/phone/InsiderView.tsx:26,35,44`, `MutualView.tsx:25,34` | `"Sent. Thanks, {name}!"`, `"You already answered. Thanks!"`, `"This ask is closed. Thanks anyway!"`, `"Sent to {insider}. Thanks!"`, `"No longer needed. Thanks!"` | Keep the first one; drop the `!` in the others (`"You already answered. Thanks."`). | Defensible. Thanking volunteer judges is real, but five exclamation marks across one flow read as a template. |
| FE-8 | P2 | `src/lib/client/format.ts:52` | `"Every talking point will cite an answer or a receipt."` | `"Every talking point will cite an answer or a record."` | Defect (term). The app says invoice, email, paid post or record everywhere else; "receipt" appears only here and in FE-9/UI-2. |
| FE-9 | P2 | `src/lib/client/format.ts:54` | `"Every line is backed by an answer or a receipt."` | `"Every line cites an answer or a record."` | Defect (term), same as FE-8. "Cites" also matches the citation marks the judge can tap. |
| FE-10 | P2 | `src/lib/client/format.ts:93`, `MutualView.tsx:80`, `PathTrail.tsx:11` | `hopRole`: `"Friend"`; MutualView trail: `"Asking"`, `"You"`, `"Insider"`; README and runbook: "the mutual" | Pick one on-screen word for Judge A's role. `"Friend"` is the plainest; keep "mutual" for docs only. | Defensible today; three names for one role costs the judge a second. |
| FE-11 | P2 | `src/components/admin/AdminPanel.tsx` (Now panel, Demo mode row) | `"On (cached answers only)"` | `"On (cache, then demo templates; no model calls)"` | Defect (honesty, presenter-only). DEMO_MODE falls back to fixtures when the cache misses (README:80), so "cached only" is wrong. |

Observation for FE-2: `api.ts:118` replaces every `llm_unavailable` server message with the PLAIN text, so the specific server copy in `brief.ts:157`, `offer.ts:46` and `create-check.ts:54` never reaches the screen. The copy is fine; it is just unused.

Clean: `common.tsx` (BadLink, LoadFailed, Waiting), `JoinView.tsx`, `UnlockHint.tsx`, the rest of `StartForm.tsx` and `ConnectView.tsx` (the privacy line "We hash every email on arrival and only compare counts. No one sees your buyers." is three facts and stays), `connect.ts` error and result wording, `ai-steps.ts` (labels and honesty words), `board-state.ts` announcements, `news.ts`, page metadata titles ("Live board", "Brief", "Quick question", "Pass it on", "Join the demo", "Admin"), `brand.ts` tagline and description (the three-part description lists three real outputs).

## ui-designer: src/components/ui, board, brief

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| UI-1 | P2 | `src/components/ui/Feed.tsx:162,177,180`, `Stat.tsx:35` | `"—"` as the empty value in answer fields and stats | Keep. | Defensible. The em dash here is the standard empty-cell mark, not prose punctuation. Optional: an `aria-label="Not given"` on it for screen readers. |
| UI-2 | P2 | `src/components/brief/BriefView.tsx:118` | `"Every line cites an answer or a receipt. Tap a number to see it."` | `"Every line cites an answer or a record. Tap a number to see it."` | Defect (term), same as FE-8. |
| UI-3 | P2 | `src/components/board/Board.tsx:299` (and `format.ts:56`) | `"Something went wrong on our side. Start a new check to try again."` | Keep. | Defensible. Generic by nature (it would fit any app), but it gives the one action that works. |
| UI-4 | P2 | `src/components/board/OfferBox.tsx:72` | `Got an offer? Paste it to check it` | `Paste an offer` | Defect. Question plus imperative with two "it"s; the runbook, the video script and the file's own doc comment all call this button "Paste an offer". One UI change fixes DO-4 and LW-7. |
| UI-5 | P2 | `src/components/ui/States.tsx:49` | default `title = "Something went wrong"` | Keep. | Defensible fallback; every call site in scope passes its own title. |

Clean: `Board.tsx` labels ("Warm paths", "Answers", "Offer check", "Your brief", "Writing your brief…", "Share brief", "No answers yet", "Answers show up here the moment an insider taps Send."), `RoutesPanel.tsx` status lines and empty state, `FeedPanel.tsx`, `AiStrip.tsx` (the "AI (demo):" and "(demo)" labels stay exactly as they are), `BriefList.tsx` ("Removed", "no source", "N lines were left out because they had no source."), `BriefView.tsx` header ("What to know before you pitch {brand}") and section titles, `tokens.ts` label maps (status, claim, evidence, tie, brief kinds), `Brief.tsx` claim topics, `LiveIndicator.tsx`, `CitationMark.tsx`.

## backend-data: server strings

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| BD-1 | P2 | `src/lib/server/create-check.ts:25` | `"We don't know anyone who has worked with that brand yet. Try Lumen Skincare."` | Keep the meaning; tighten to `"No one in this network has worked with that brand yet. Try Lumen Skincare."` | Defensible copy, but never shown: `StartForm.tsx:46` overrides it (see FE-4). Decide which side owns the message. |
| BD-2 | P2 | `src/lib/server/views.ts:268` | `` `paid in ${a.days_to_pay} d` `` (citation popover reads "paid in 58 d") | `` `paid in ${a.days_to_pay} days` `` | Defect (minor). The popover is read by judges; "d" is a unit abbreviation, not a word. |
| BD-3 | P2 | `src/lib/server/views.ts:92` vs `:283` | `` `Email thread with ${b}` `` and `` `Email with ${b}` `` | One label for both: `` `Email thread with ${b}` `` | Defect (consistency). Same evidence type, two names on the same board. |
| BD-4 | P2 | `src/lib/server/intro.ts:98` | `"…and would value ten minutes of their experience. Thanks, {requester}"` | `"…and would value ten minutes of their time. Thanks, {requester}"` | Defect (stiff phrasing). Also differs from the fixture intro ("two minutes"); fallback only. |
| BD-5 | P2 | `src/lib/server/phone.ts:90` | `` `What did ${brandName} pay per post?` `` | `` `What did ${brandName} pay for one post?` `` | Defensible; fallback when the model is down. The fixture asks "for one reel", so wording drifts only on fallback. |
| BD-6 | P2 | `src/lib/server/route-flow.ts:34,47,121,124` | `"This route is closed; it no longer needs an answer."`, `"This route changed; try again."` | Keep. | Defensible. "route" is internal jargon, but the phone pages handle 409 without showing these and /admin shows its own text ("Already done for this check."). |

Co-owner of LLM-2: the seeded invoice detail `src/lib/db/seed-data.ts:140` ("Invoice to Lumen Skincare for 1 reel + 3 stories, paid net-60") is what the citation popover shows for the "$1,800" line (`views.ts:320` uses `e.detail` as the excerpt, without `amountUsd`).

Clean: `whySentence` (`views.ts:356-371`: "{insider} sent {brand} an invoice 40 days ago." and siblings, type and recency only), `matchReason` templates (`match-candidates.ts:42-43`), ai-step summaries ("Matched N of N records to …", "Wrote N one-tap questions for …", "Drafted N brief lines from …", "Split the offer into N claims and checked each one"), `errors.ts`, `http.ts` messages, `buyers.ts`, `limits.ts`, `golden.ts`, `join.ts`, `admin.ts` (presenter-only and plain).

## llm-engineer: demo fixtures and templates

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| LLM-1 | P0 | `src/lib/llm/demo-fixtures/synthesizeBrief.json:55` | `"Open with: {{mutual}} suggested I reach out about a paid reel for Lumen's next launch."` | `"Open with: {{mutual}} suggested I reach out about a paid reel with Lumen."` | Defect. "next launch" is invented: no seed record, answer or public fact mentions a launch, and the line cites only Judge B's answer (`demo.ts:362`). This is an uncited specific in a brief whose pitch is "every line cites a source". |
| LLM-2 | P0 | `synthesizeBrief.json:24-26` (`rate.same`, `rate.other`, `rate.none`) | `"Ask for $1,800 for one reel; Lumen paid that on a recent invoice, and two insiders reported {{seedRate}} per reel."` | `"Ask for $1,800; Lumen paid that on a recent invoice for 1 reel + 3 stories, and two insiders reported {{seedRate}} per reel."` (same change in `other` and `none`) | Defect. The cited invoice (`ev_lumen_invoice_1`) says "1 reel + 3 stories", and its popover excerpt shows no amount, so "for one reel" claims more than the source. The number stays. If the team prefers "for one reel", that is a seed-data decision for backend-data, not a copy fix. |
| LLM-3 | P2 | `synthesizeBrief.json:37-41,48` | conflict lines: `"…Glow Agency paid another 97 days late."`; avoid line: `"…it paid one creator 97 days after the invoice."` | Pick one phrasing for the brief. The seeded answer the lines cite says "paid 97 days late"; the invoice record says 97 days to pay. | Defensible either way; both are sourced. Two phrasings of one fact in one brief make a judge wonder whether they are two facts. Owner decides; don't change the number. |
| LLM-4 | P2 | `synthesizeBrief.json:33` | `"An insider says to ask for: {{contact}}."` | `"An insider says to ask for {{contact}}."` | Defect. Stray colon in a sentence. |
| LLM-5 | P2 | `synthesizeBrief.json:39` (`conflict.no`) | `"Red flag: one insider {{paidClause}}would not work with Lumen again, …"` | `"One insider {{paidClause}}would not work with Lumen again, …"` | Defect. The line's kind is `red_flag`, so the UI already labels it "Red flag"; the board would read "Red flag · Red flag: …". "Conflict:" and "Mixed signals:" add information and stay. |
| LLM-6 | P2 | `checkOffer.json:32,41` | `"…paying first is a known scam pattern."`, `"…tight deadlines are a common pressure tactic in fake offers."` | Keep, or cut the general tail: `"Lumen says it never charges creators."` and `"Nothing confirms the 24-hour deadline."` | Defensible. General guidance, not a fact about this offer, and the deadline claim is already "Unverified". Note it sits next to sourced reasons without a source of its own. |
| LLM-7 | P2 | `designQuestions.json:22` | `"Who should I ask for at Lumen?"` | `"Who should they ask for at Lumen?"` | Defensible. The insider reads "I" under the headline "{requester} is asking about Lumen", so it parses; the server fallback names the requester instead (`phone.ts:92`). |
| LLM-8 | P2 | `draftIntro.json:7` | `"…would help me a lot. No pressure at all, and thanks either way."` | Keep, or `"…would help me a lot. No pressure, and thanks either way."` | Defensible. A real courtesy in a DM register; "at all" is the only padding. |

Clean: `parseTarget.json`, `matchEvidence.json` reasons ("Refers to Lumen Skincare by name or domain." and siblings), `checkOffer.json` claims and the other reasons, the remaining brief templates (contact lines, terms line, red-flag lines, the planted unsourced line, which must stay as is so grounding removes it), `demo.ts` fallbacks ("A mutual friend").

## launch-writer: README and launch docs

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| LW-1 | P0 | `README.md:185` | `"Real data sources are next: a hashed customer-list (CSV) upload for shared-buyer ties, Gmail metadata, invoices, and a live public-facts web search. Today the network, the evidence and the public facts are all seeded."` | `"Next: Gmail metadata, invoices, and a live public-facts web search. Today the network, the evidence and the public facts are seeded; the hashed customer-list (CSV) upload at /connect adds shared-buyer ties to that network."` | Defect. The upload is built (`ConnectView.tsx`, `buyers.ts`, runbook "Optional beat"). A public README must not call a working feature unbuilt. |
| LW-2 | P0 | `docs/launch/devpost.md:87` | `"Let creators bring their own network: a hashed customer-list (CSV) upload for shared-buyer ties, then Gmail metadata (headers only) to find who has emailed a brand's domain."` | `"Gmail metadata (headers only) to find who has emailed a brand's domain. The hashed customer-list (CSV) upload for shared-buyer ties already works at /connect."` | Defect, same as LW-1. Also mention the upload in "What it does" only if the team wants it in the pitch. |
| LW-3 | P0 | `docs/launch/video-script.md:71` | `"Don't mention Stan, Gmail, CSV upload or invoices as working features. They are not built."` | `"Don't mention Stan, Gmail or invoice imports as working features; they are not built. The CSV upload at /connect works but is not in this cut."` | Defect. Stale, and "invoices" collides with the voiceover, which cites "a Lumen invoice" (seeded evidence) on purpose. |
| LW-4 | P0 | `README.md:1,17,23`, `devpost.md:13`, `video-script.md:54,60,85,95` | `[NAME]` | `Witness` (the current `BRAND.name`) until the final name is picked, or keep `[NAME]` and finish the devpost checklist item before anything goes public. | Defensible while in draft (deliberate, tracked in `devpost.md:119`). P0 the moment a page with `[NAME]` is published; the app already shows "Witness". |
| LW-5 | P1 | `docs/launch/video-script.md:60` (voiceover), `:95` (end card) | `"Reach anyone through the people who've been there."` | `"Reach any brand through the creators who've already worked with it."` (= `BRAND.tagline`) | Defect. Aphoristic kicker as the closing line, and "anyone" overclaims: the product reaches brands through creators. `naming.md:142` cites this line as the reason for "Been There"; update that note if the line changes. |
| LW-6 | P1 | `video-script.md:55`, shot list `:86` | `"Click Start."`, `"typing "Lumen Skincare", Start"` | `"Click **Find insiders**."`, `"typing "Lumen Skincare", Find insiders"` | Defect. The button reads "Find insiders" (`StartForm.tsx:86`). |
| LW-7 | P1 | `video-script.md:60` | `Click "Paste an offer", paste, press Ctrl+Enter.` | Keep if UI-4 lands; otherwise `Click "Got an offer? Paste it to check it", paste, press Ctrl+Enter.` | Defect today. Doc and UI disagree. |
| LW-8 | P2 | `README.md:6` | `"Reach any brand through the creators who've already worked with it, and walk in knowing what they know."` | `"Reach any brand through the creators who've already worked with it."` | Defensible; the tail is slogan cadence and makes a second tagline next to `BRAND.tagline`. |
| LW-9 | P2 | `README.md:55` | `"…and need no sign-up: scan a QR code, tap, done."` | `"…and need no sign-up: judges scan a QR code and tap."` | Defect (minor). Staccato triad. |
| LW-10 | P2 | `README.md:57` | `## Where the AI works, and where it doesn't` | `## AI calls and deterministic code` | Defensible; sentence-title with a built-in contrast. A noun label names the section. |
| LW-11 | P2 | `README.md:130`, `devpost.md:60` | `"467 tests in 52 files"`, `"467 Vitest tests in 52 files"` | Re-run `npm test` and paste the real counts. | Defect (stale number). The tree now has 58 `*.test.ts(x)` files. Not guessing the new count here. |
| LW-12 | P2 | `devpost.md:45` (also `:58`, `:65`, `:74`, `:80`) | `:45` says "every line cites an answer or a record" and then "Every line must cite a source, and code removes any line that doesn't."; `:74` repeats the second sentence word for word. | Cut the second sentence from `:45`; keep it once in Accomplishments (`:74`). | Defect (takeaway repetition). The grounding point appears five times; Devpost's fixed sections justify two. |
| LW-13 | P2 | `devpost.md:82` | `"Fewer questions get more answers. Cutting the insider's form to one required tap made the demo faster and the brief better."` | `"Cutting the insider's form to one required tap (the rate band) made the demo faster and gave the brief its "ask for" line."` | Defect. The opening maxim claims a measurement nobody made; "the brief better" is vague, and `:66` already names the concrete gain. |
| LW-14 | P2 | `devpost.md:80` | `"A planted line being removed on screen made the point better than any explanation of how the check works."` | Keep, or `"A planted line being removed on screen showed the check working."` | Defensible; a real lesson, slightly inflated ("better than any explanation"). |
| LW-15 | P2 | `devpost.md:7` | `"Every claim below was checked against the code on branch `block/3-demo-strength-r` (Dec 5, 2026)."` | Re-check against the current branch and update the branch name. | Defect (stale); LW-2 shows a claim has drifted since. |
| LW-16 | P2 | `docs/launch/build-in-public-01.md:124,138,142` | `"The problem I picked: …"`, `"The problem: …"`, `"The plan: …"` | Keep one; open the others on the claim (`"Small creators negotiate brand deals blind."`). | Defensible in social register, but three colon setups in one set of posts. Note the whole post describes Saturday-morning status and is not current. |

Clean: Devpost short description (167 characters, checked), Inspiration (`devpost.md:33-37`; "I pointed that at a problem where the thing to talk about is money." is a human line and stays), Challenges, Built with, the video-script setup and capture sections, the hook voiceover (`video-script.md:54`; the big/small creators contrast states the actual problem), `naming.md` (internal, plain).

## demo-ops: the runbook (presenter's spoken lines)

| # | Sev | Location | Before | Suggested after | Verdict |
| --- | --- | --- | --- | --- | --- |
| DO-1 | P1 | `docs/DEMO_RUNBOOK.md:115` | `"press Start (~0:50 = t0)"`, `"press Start again (cached parse)"` | `"press **Find insiders** (~0:50 = t0)"`, `"press **Find insiders** again (cached parse)"` | Defect. No button says Start; under pressure the presenter looks for the wrong word. |
| DO-2 | P1 | `DEMO_RUNBOOK.md:116` | `"Here's the evidence for each: invoices, storefront overlap, recency."` | `"Here's the evidence for each: invoices, email threads and paid posts, and how recent they are."` | Defect. "Storefront overlap" is not an evidence type the board shows (chips say Invoice, Email, Paid post, Answer), and a judge can't map it to anything on screen. |
| DO-3 | P1 | `DEMO_RUNBOOK.md:120` (closing line) | `"Reach anyone through the people who've been there."` | `"Reach any brand through the creators who've already worked with it."` | Defect, same as LW-5. |
| DO-4 | P1 | `DEMO_RUNBOOK.md:120` (Do column) | `into "Paste an offer", submit.` | Keep if UI-4 lands; otherwise `into "Got an offer? Paste it to check it", submit.` | Defect today. |
| DO-5 | P1 | `DEMO_RUNBOOK.md:210` | `"Every talking point cites an answer or evidence ID; uncited lines are dropped before you see them."` | `"Every talking point cites an answer or evidence ID. Code removes any line without one, and the board shows it struck through."` | Defect. Contradicts the struck-through "removed: no source" line the judge has just seen. |
| DO-6 | P1 | `DEMO_RUNBOOK.md:212` | `"Real: target parsing, insider finding, path-finding, rerouting, the brief, both judges' taps. Seeded: the network, the evidence, the background answers."` | `"Real: insider finding, path-finding, rerouting, the grounding check and both judges' taps. The AI steps are live, cached or demo, and the strip labels each one. Seeded: the network, the evidence, the background answers."` | Defect (honesty). In DEMO_MODE the brief and the target parse come from cache or templates; saying "real" undercuts the strip's own Demo label. |
| DO-7 | P1 | `DEMO_RUNBOOK.md:208` | `"Evidence sources (Gmail metadata, invoices, storefront overlap) plus contacts; it grows with every check. It's seeded for the demo, and a buyer-list upload adds a tie live (see "Optional beat")."` | `"Today it's seeded: invoices, email threads and paid posts, plus contacts. A buyer-list upload adds a tie live (see "Optional beat"). Gmail metadata is next."` | Defect. Gmail is not built and "storefront overlap" doesn't exist. "It grows with every check" is dropped because nothing in the code reviewed here confirms it; restore it only if someone can show the mechanism. |
| DO-8 | P2 | `DEMO_RUNBOOK.md:119` | `"…I get this: what they pay, how late, who to ask for. Every line cites who said it."` | `"…I get this: what they pay, who paid late, who to ask for. Every line cites an answer or a record."` | Defect (precision). Lumen didn't pay late, Glow Agency did; and lines also cite invoices and emails, not only people. |
| DO-9 | P2 | `DEMO_RUNBOOK.md:120` | `"And when an offer looks too good —" paste … "— it checks each claim against what insiders said."` | `"And when an offer looks too good," [paste] "it checks each claim against what insiders said."` | Defensible. The dashes mark a stage action, not prose; brackets read cleaner on a cue sheet. |
| DO-10 | P2 | `DEMO_RUNBOOK.md:166-167` (also `:99`) | `"Code-run steps (grounding) are tagged "(code)"."`, `"…is in the step's tooltip (hover)…"` | `"The source of each step (Live, Cached, Demo, or Checked by code) is in the card that opens when you tap the step, and in /admin."` | Defect (stale). The strip shows no "(code)" tag; the source sits in a click/tap card (`AiStrip.tsx`). |
| DO-11 | P2 | `DEMO_RUNBOOK.md:146,152` | quotes `"Ask for $1,800 for one reel; …"` and `"…a paid reel for Lumen's next launch."` | Update both quotes when LLM-1 and LLM-2 land. | Follows LLM-1 and LLM-2. |
| DO-12 | P2 | `DEMO_RUNBOOK.md:177` | `"You and Ravi Menon share 15 buyers — new connection"` | `"You and Ravi Menon share 15 buyers", with a "new connection" chip` | Defect (minor). The screen has no dash; the presenter should look for the sentence and the chip. |
| DO-13 | P2 | `DEMO_RUNBOOK.md:209` | `"This gives you a path to a person, cited talking points, and works for agencies nobody has reviewed."` | `"This gives you a path to a person and cited talking points, and it works for agencies nobody has reviewed."` | Defect (minor). Non-parallel list that trips when spoken. |
| DO-14 | P2 | `DEMO_RUNBOOK.md:211` | `"The intro is a side effect; the product is the insider brief."` | Keep. | Defensible. A contrast, but it answers an objection a judge actually raises. |

Clean: the hook (`:114`), the judge cues (`:117`, "[Judge A], you're my friend in the middle: tap Forward." and "[Judge B], you've worked with Lumen: just tap what's true."), the stall line (`:118`), the QR call (`:104`), "Judge B's taps", "Grounding line at 3:00" (cases a/b/c keep the honesty rules exactly), the last-resort line (`:185`), the fallback matrix and reset steps.
