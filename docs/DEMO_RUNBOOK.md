# Demo runbook

4-minute demo to room judges, Sun Dec 6, 4:30–6:00 PM. Finalist pitches 6:30 PM.
Panels score functionality, creativity and requirements. Target length: 3:50 or less.

Everything here runs from the repo root in Windows PowerShell 5.1. If scripts are blocked, run
them as `powershell -ExecutionPolicy Bypass -File .\scripts\demo\<name>.ps1`.
Run `start-demo.ps1` straight in a console window. Don't pipe their output
(`| Tee-Object`, `| Out-String`): the server they start inherits the pipe and the command never returns
(the server itself is fine).

On a machine where other tools also run the app (dev server, e2e tests), give the demo its own DB and
port so nothing else reseeds it or rebuilds `.next` under it: `$env:DATABASE_PATH='data/demo/demo.db'`
before `start-demo.ps1`, and don't run `npm run build` elsewhere in the repo while the demo server runs.

## The one rule about the board

Cloudflare Quick Tunnels do not carry Server-Sent Events (Cloudflare docs, Quick Tunnels
limitations). The board's live updates use SSE. So:

- **The board and /admin always run on the laptop at `http://localhost:3000`.** Never open the board through the tunnel URL.
- Judges' phones (`/join`, `/f/...`, `/a/...`) only poll and POST, so they work through the tunnel.
- `health.ps1` tests SSE both ways. "SSE via public URL" is a WARN on a quick tunnel; "SSE via localhost" must PASS.
  Measured 2026-12-05 03:58: through the quick tunnel the stream returned headers but **0 events and 0 heartbeats in 20 s**; on localhost, 24 events at once and heartbeats every 15 s.
- **Unlock `/admin` on localhost** (`http://localhost:3000/admin`), the same origin as the board, never via the tunnel URL. The presenter cookie is per origin; `POST /api/checks` and the offer box need it. `/admin` reset ends old presenter sessions and re-issues one to the browser that pressed it.
- **Open `/connect` only at `http://localhost:3000/connect`**, never via the tunnel; the tunnel ends TLS at Cloudflare.

## Judge seats

- `POST /api/join` is first claim wins: once Judge A's seat is taken, anyone else scanning the A code gets "taken" (409). Keep the QR on screen only while the two volunteers scan.
- Wrong person in a seat, or a judge's phone lost its link: `/admin` → Reset, then both judges scan again (reset frees both seats).
- Judges' phones follow the active check: the newest check started from the start page. A replay does not move them.

## Scripts

| Script | What it does |
| --- | --- |
| `scripts\demo\start-demo.ps1` | Checks node, cloudflared and `ADMIN_SECRET` in `.env.local` (value never printed); `npm run seed`; `npm run build`; starts the quick tunnel and reads the `trycloudflare.com` URL; starts `next start` on port 3000 with `DEMO_MODE` and `PUBLIC_BASE_URL`; makes the QR codes; prints the board, admin and judge join URLs. Flags: `-Tunnel quick\|lan\|none`, `-DemoMode on\|off`, `-Port`, `-SkipBuild`, `-SkipSeed`, `-TunnelProtocol http2`. |
| `scripts\demo\stop-demo.ps1` | Stops the server and the tunnel it started. |
| `scripts\demo\qr.ps1` | Regenerates `data\demo\qr\judge-a.png`, `judge-b.png` and `index.html` (both codes, full screen) for `<url>/join?slot=a` and `?slot=b`. `-Lan` uses the laptop's LAN IP; `-Open` opens the page. |
| `scripts\demo\health.ps1` | GETs `/`, `/join?slot=a`, `/join?slot=b`, `/admin`, the admin API (401 without the secret, 200 with it), the join-status poll route and the latest check (skipped with INFO right after a reset, when there is no check yet), through the public URL with latency; then holds the SSE stream open for 20 s via the public URL and via localhost. PASS / FAIL / WARN per line. Changes nothing. |
| `scripts\demo\warm.ps1` | Wraps `npm run llm:warm` and counts the ok calls (expect 31: 12 Lumen + 19 managers). Needs `OPENROUTER_API_KEY`. Run it only after a model, prompt, seed or manager-question change. Judge names don't matter: they are masked before hashing. |
| `scripts\demo\golden.ps1` | `-Save` stores the active check's events as the golden run (`POST /api/admin/golden/save`, file `data\demo\golden.json`; `-CheckId` to pick another). `-Restore [-Speed 2]` replays it into a new check (`POST /api/admin/replay {source: golden}`) and prints `/check/<id>`. `-Info` shows what's saved. Survives reset; no restart. |
| `scripts\demo\rehearse.ps1` | Rehearsal timer: shows each cue, you press Enter as it happens, prints the slip, logs splits to `data\demo\rehearsal-log.csv`. |

All output (logs, pids, QR codes, golden run, rehearsal log) goes to `data\demo\`, which is gitignored with the rest of `data\`.

Dev notes:
- New git worktree: run `powershell -ExecutionPolicy Bypass -File scripts\dev\worktree-setup.ps1` once. It runs `npm ci --ignore-scripts` (skipped if `node_modules` already matches `package-lock.json`; `-Force` reinstalls), copies the better-sqlite3 build from the main checkout if it has one, installs Playwright Chromium only if missing, and checks that better-sqlite3 loads (relies on the win32 prebuild that better-sqlite3 13.x ships). In the main checkout it leaves `node_modules` alone unless you pass `-Force`. It does not copy `.env.local` or `data\app.db`; DEMO_MODE works without them.

### First-time setup (once)

1. cloudflared (needs your approval to install): `winget install --id Cloudflare.cloudflared -e`, or the MSI `cloudflared-windows-amd64.msi` from https://github.com/cloudflare/cloudflared/releases/latest. Open a new terminal, check `cloudflared --version`. Without it, use `-Tunnel lan` (hotspot) or `-Tunnel none`.
2. `.env.local` (copy `.env.example`): `ADMIN_SECRET` (long random string), `EMAIL_HASH_SALT` (16+ characters; without it `/connect` shows "not set up"), `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`. Never commit it, never paste it in chat.
3. Allow Node.js through Windows Firewall on **private and public** networks (needed for `-Tunnel lan`; a phone hotspot is often classed as public).
4. If `%USERPROFILE%\.cloudflared\config.yml` exists from a named tunnel, rename it while using quick tunnels.

## Timers the demo relies on (DEMO_TIMING, `src/lib/api/contracts.ts`)

All count from the moment the check is created (t0, about 0:50 on the demo clock). Every timer can also be fired by hand from `/admin`.

| Timer | Env | Default | Lands at (demo clock) | Hand-fire on /admin |
| --- | --- | --- | --- | --- |
| Stall of the stall target (Noor via Maya) | `DEMO_STALL_AFTER_MS` | 100 s | ~2:30 | Stall |
| "Stalled" beat, then reroute to Dev via Owen | `DEMO_REROUTE_GAP_MS` | 2.5 s after the stall | ~2:32 | (follows Stall) |
| Late answer "agency paid 97 days late" (Tessa) | `DEMO_LATE_ANSWER_AFTER_MS` | 110 s | ~2:40 | Trigger answer: late |
| Brief builds after Judge B's route closes AND the late answer is in | `DEMO_BRIEF_SETTLE_MS` | 4 s after both | ~2:45, on screen by 3:00 | Build brief now |
| Judge routes time out | `JUDGE_ROUTE_TIMEOUT_MS` | 0 (never) | never | — |
| Judge B answer | none (judge taps) | — | ~2:15 | Trigger answer: judge_b (same rehearsed answer) |
| Scheduler tick | `SCHEDULER_TICK_MS` | 1 s | — | — |

A judge route never times out, so a slow judge is never rerouted away. Exactly one route stalls per run. The stalled route shows "Stalled" for 2.5 s before the new route lights up: point at it, then at the new one.

## Pre-demo checklist

### T-60 min

- [ ] Laptop on charger; charger and HDMI/USB-C display adapter in the bag.
- [ ] Projector test if the room allows: mirror the display, 1280×720 or 1920×1080, board readable from the back row.
- [ ] Windows: Focus assist / Do not disturb on, notifications off, Teams/Discord/Slack quit, OneDrive sync paused, Windows Update paused, power plan "Best performance", screen sleep off.
- [ ] Phone hotspot tested: laptop connects, hotspot name and password on a sticky note. Phone charged.
- [ ] `git status` clean on the demo commit; `npm ci` done.
- [ ] Cache warmed for this build: `.\scripts\demo\warm.ps1`, with the same `$env:DATABASE_PATH` as the demo server, ended with **31 ok** (12 Lumen + 19 managers). Re-run it after any merge that changes the model, a prompt, Judge B's taps, the seed or the manager questions. Judge names don't matter (masked before hashing).
- [ ] `.\scripts\demo\start-demo.ps1 -DemoMode on`: DEMO_MODE on, serving the warmed cache (real model output). All lines PASS. Keep DEMO_MODE on for the demo: live calls take 4–7 s for the brief and 6–8 s for the offer check.
- [ ] `EMAIL_HASH_SALT` is set in `.env.local` (16+ characters), otherwise `/connect` shows "not set up".
- [ ] `/admin` on localhost: enter the secret once (sets the presenter cookie for this browser, ~12 h).
- [ ] One full run on two real phones through the tunnel (see "Two-phone rehearsal"). **After a good rehearsal: `.\scripts\demo\golden.ps1 -Save`.** `golden.ps1 -Info` shows the saved run. It survives reset.
- [ ] **Re-save the golden run after this merge (old runs fail with 409)**, i.e. after the first clean rehearsal on this build. Golden runs saved before Block 3 contain dollar amounts the board now hides; the server rejects replaying them with a 409. `golden.ps1 -Info` shows `savedAt`: it must be newer than the build.
- [ ] Screen recording of a full run exists and plays offline (see "Screen recording").

### T-15 min

- [ ] `.\scripts\demo\health.ps1`: all required lines PASS, tunnel latency under 500 ms average.
- [ ] Open your own phone on mobile data (not Wi-Fi), scan Judge A's QR, see the join page.
- [ ] Browser (one window, full screen F11, zoom 100%; 110–125% if the projector is small), tabs in order:
  1. `http://localhost:3000/` (start page / board)
  2. `http://localhost:3000/admin` (secret entered)
  3. `data\demo\qr\index.html` (both QR codes)
  4. The screen recording, paused at 0:00, in a separate player window
  5. The Starpath manager check (`/check/...`), not shown unless asked (see "If a judge asks about managers")
  6. `http://localhost:3000/managers`, not shown unless asked
- [ ] Brightness 100%, cursor size large enough to follow.
- [ ] The offer text from "Offer text to paste" copied to the clipboard (or a hidden notepad), verbatim.
- [ ] AI strip: tap the steps on a rehearsal board (or check `/admin`). Every model step reads **Cached**, not Demo.
- [ ] `/admin` → Reset. Judges join only after this (reset clears judge tokens).

### T-2 min (judges in the room)

- [ ] QR tab on screen. "Two volunteers: scan the left code if you'll pass a message along, the right one if you'll answer a question. Type your first name."
- [ ] `/admin` shows both judges joined. If not: hand them the backup printout, or read the short URL aloud.
- [ ] Switch to tab 1. Stopwatch ready. Breathe.

## The 4-minute script

Planned clock: check created ~0:50, so t0 + 100 s stall lands ~2:30. Fallbacks are invisible to the audience: use the `/admin` tab with Ctrl+Tab and back, never explain it.

| Time | Say | Do (click path) | Watch for | Fallback trigger → action |
| --- | --- | --- | --- | --- |
| 0:00–0:30 Hook | "Big creators have managers who know what Lumen pays. Small creators have each other. This finds the person who's been paid by a brand, and the friend who can get you to them." | Tab 1, start page visible. | — | Projector dead → keep talking, show it on the laptop screen turned to the judges. |
| 0:30–1:00 Pick target | "I just got a paid reel offer from Lumen Skincare. Let's check them." | Leave the switch on Brand. Type `Lumen Skincare` (the goal is prefilled: `paid reel deal`), press **Find insiders** (~0:50 = t0). | Board appears, stage "Finding insiders". | No board within 5 s → `/admin` turn DEMO_MODE on, press **Find insiders** again (cached parse). Still stuck → `/admin` Replay (golden run). |
| 1:00–1:45 Board | "Three people in my network have actually worked with Lumen. Here's the evidence for each: invoices, email threads and paid posts, and how recent they are. And here's the warmest path to each one, through people I know." | Point at evidence chips, then the lit paths on the map. | 3 insiders, routes ranked. Judge A's phone flips from waiting to the forward screen within 2 s. | Board empty or broken → `/admin` Replay the golden run (speed 1) and keep narrating. |
| 1:45–2:30 Judges | "[Judge A], you're my friend in the middle: tap Forward." … "[Judge B], you've worked with Lumen: just tap what's true." | Point at Judge A, then Judge B. Hands off the laptop. Judge B's taps are in "Judge B's taps" below. | Forward lights the route. Judge B's answer card shows **"$1,500-$2,000"** (default taps: rate band, then Send). No $1,800 and no net-60 on the card: the $1,800 arrives in the brief, cited to the invoice. | Judge A hasn't tapped by 2:00 → nudge once. Judge B hasn't answered by 2:20 → `/admin` Trigger answer (judge_b): the full rehearsed answer, warmed too. Phone can't load → same button, say "and here's the answer coming in." |
| 2:30–3:00 Stall + reroute | "Not everyone answers. This route went quiet, so it moved on to the next-best path by itself. And another creator just added: the agency paid her 97 days late." | Point at the stalled route turning grey and the new route lighting up; then the new answer card. | route.stalled at ~2:30, "Stalled" for 2.5 s, then rerouted; late answer ~2:40. | Nothing stalled by 2:35 → `/admin` Stall. No 97-days card by 2:45 → `/admin` Trigger answer (late). |
| 3:00–3:30 Brief | "So before I reply to Lumen, I get this: $1,500 to $2,000, and the conflict: the brand paid direct on net-60, the agency took 97 days. Every line cites an answer or a record. And it drafted the intro through [Judge A]." (The intro opens "Hi <Judge A's first name>,".) Then **one** grounding line, picked by the brief's source (see "Grounding line at 3:00" below). | Point at the rate line, then the payment-outcomes line (Lumen on time at net-60, Glow Agency 97 days) and its citation mark (hover: the Lumen invoice). Tap the **"Drafted N lines"** step in the AI strip to see its source (Demo / Cached / Live), then follow "Grounding line at 3:00". Then the intro. | brief.ready ~2:50–3:00. | Brief not started by 3:05 → `/admin` Build brief now. LLM error → DEMO_MODE on, Build brief now. |
| 3:30–4:00 Offer + close | "And when an offer looks too good," [paste the offer] "it checks each claim against what insiders said." … Close: "And when a manager reaches out, it asks that manager's past clients the same way. Reach any brand through the creators who've already worked with it." | Paste the exact text from "Offer text to paste" below after tapping **Paste an offer**, then submit. Then stop. The manager line needs no clicks. | Two contradicted: the **look-alike reply domain** (kara@lumen-skincare-partners.example, registered 9 days ago; Lumen's real domain is lumenskincare.example) and the **$149 starter-kit fee** (Lumen never charges creators). Say: "Two red flags: the reply address isn't Lumen's real domain, and Lumen never charges creators a fee." net-15 and $2,500 show as Unverified ("get it in writing"); don't call them false. | Flags don't come in 5 s → skip it: "It also checks offers claim by claim" and close on time. |

Total budget 3:50, about 3:54 with the manager line. If you're at 3:40 before the offer, skip it and close. Past 3:50 → drop the manager sentence.

### Judge B's taps (say exactly this)

Default: "Tap **$1,500-$2,000**, then **Send**." Nothing else, and no typing. This matches the video script (`docs/launch/video-script.md`).

- On `/a`, the rate question is the only one on screen and the only required one. "Add details (optional)" holds the rest (who to ask for: "Brand team directly / Their agency / Affiliate platform", days to pay, work again, red flags, a note). Leave it closed: no optional taps.
- Only two answers are warmed: rate only (the default) and the full answer that `/admin` Trigger answer sends. Any other tap or a typed note changes the model input and misses the cache.
- The board's answer card shows what was tapped: "$1,500-$2,000". It only shows a single dollar figure when the note quotes one, so with taps only you will **not** see "$1,800, net-60" on the card. Don't say it.

### Grounding line at 3:00 (depends on the brief's source)

Before 3:00, tap the **"Drafted N lines"** step in the AI strip; its card shows the source. The step after it reads either "Dropped N lines with no source" or "Every line cited".

With the warmed cache the strip says **Cached** and "Every line cited": use **(c)**. Case (a) is only for fixture mode (no warmed cache).

- **(a) Demo** (fixture mode only: no cache hit, no model call): say "Every line has to cite a source; here's the check removing one that doesn't." Point at the struck-through line. Never say the model made it up: the fixture plants that line.
- **(b) Cached or Live, and a line was dropped**: this is a real catch. Only here may you say "the model drafted this without a source, and code removed it."
- **(c) Cached or Live, nothing dropped** (the strip says "Every line cited"): point at "Every line cited" and skip the struck-through line. There isn't one.

### What the brief shows (warmed cache: real model output, rate-only default tap)

The warmed `data/app.db` holds real model output; every model step reads Cached. For the default rate-only tap the brief says:

1. "Ask for $1,500–$2,000 for one reel. Lumen paid $1,500 for a standalone reel."
2. "If Lumen wants stories too, price them into the package. Use the $1,800 invoice for one reel and three stories as a benchmark."
3. "Contact Lumen's brand partnerships team directly at dana@lumenskincare.example."
4. "Ask for net-45 in writing. Lumen has agreed to net-45 on a direct deal, though another direct deal was net-60."
5. "Watch for different payment outcomes: Lumen paid a direct invoice on time at net-60, while Glow Agency took 97 days and paid only after three reminders."

Citations: line 1 cites Judge B's answer first, then Amara's answer and Noor's invoice. Line 5 cites the Lumen invoice, the Glow Agency invoice and Tessa's answer. Sources starts "1. Judge B's answer" (it shows Judge B's first name if renamed at /join), and Tessa's answer is number 7. Code adds Judge B's and Tessa's answers because they state the same figure as the line ($1,500-$2,000, 97 days); the model picked the other citations. This holds for the default taps (rate band, then Send). If Judge B taps more fields, the model may already cite Amara first, and code never reorders the model's citations, so Judge B is still cited but may not be number 1. With the default taps you can say "Judge B's one tap is source 1 on the rate line."

The brief has no opener line; the intro through Judge A is drafted separately and starts "Hi <first name>,". Warmed with judges "Priya Shah" and "Marcus Lee", but names are masked before hashing, so any names hit the same cache.

These are the default path (rate-only tap). Noor's route stalls with no contradiction; the on-time background answer belongs to Amara Nwosu. The `/admin` Trigger answer fallback brief words these lines slightly differently; same facts.

No line is struck through: the strip says "Every line cited" (case (c) above). Spoken line: "$1,500 to $2,000, and the conflict: the brand paid direct on net-60, the agency took 97 days."

These lines change whenever someone re-warms. Re-warm before the final script lock, then run one check and read the lines back into this section.

### What the brief shows (fixture mode only: no warmed cache)

**Fixture mode only.** From `src/lib/llm/demo-fixtures/synthesizeBrief.json` via `buildDemoBrief` (`src/lib/llm/demo.ts`). A cached or live brief keeps the same facts and citations in its own words, and has no planted line 5.

1. "Ask for $1,800; Lumen paid that on a recent invoice for 1 reel + 3 stories, and two insiders reported $1,500-$2,000 per reel." Say "eighteen hundred, cited to a Lumen invoice", not "for one reel": the invoice covers 1 reel + 3 stories. Cites Judge B's answer, the Lumen invoice (`ev_lumen_invoice_1`, the source of $1,800) and the seeded on-time insider.
2. "Lumen's brand partnerships team (dana@lumenskincare.example) shows up in a past email thread; start there." Cites the Dana email thread. Say "start with Dana's team", not "the insider told us to ask for Dana". (Only if Dana was tapped under Add details: "Ask for Dana on Lumen's brand partnerships team. An insider named her as the right contact.", citing Judge B too.)
3. "Glow Agency paid one insider 97 days late. Ask who pays you before you sign."
4. "Ask for net-30 or 50% upfront, with a late-payment clause in writing."
5. Struck through: "Lumen offers a $500 bonus when a reel passes 1M views; ask for it in the contract." — removed: no source.
6. "Avoid routing the deal through Glow Agency; it paid one creator 97 days after the invoice."
7. (Fixture only) "Open with: [Judge A] suggested I reach out about a paid reel with Lumen." The warmed brief has no opener line.

Line 5 exists only in DEMO_MODE: the fixture plants it so the grounding check has something to remove. It never appears in a Cached or Live brief, so never call it a model hallucination. Use case (a) of "Grounding line at 3:00".

### Offer text to paste

Paste exactly this (`DEMO_OFFER_TEXT` in `src/lib/llm/demo-ids.ts`). DEMO_MODE and the warmed cache only match this text, character for character:

```text
Hi! I'm Kara from Glow Agency, the official creator partner for Lumen Skincare. We'd love you for a paid reel: $2,500, paid net-15. To lock your spot, send a $149 refundable starter-kit fee today. Dana on the Lumen team approved you personally, but this offer expires in 24 hours. Reply to kara@lumen-skincare-partners.example
```

The offer check (warmed) checks each claim; two contradicted: the look-alike reply domain (kara@lumen-skincare-partners.example, registered 9 days ago; the official domain is lumenskincare.example) and the $149 fee (Lumen never charges creators). net-15 and $2,500 are Unverified ("get it in writing"). Spoken line: "Two red flags: the reply address isn't Lumen's real domain, and Lumen never charges creators a fee." Don't quote a claim count: it differs between the default path and the /admin fallback.

Rehearsal only: in fixture mode (`NEXT_PUBLIC_USE_FIXTURE=1`) the offer auto-submits at about 20 s, so "Paste an offer" is clickable only briefly. The real server doesn't do this.

### AI strip (what the AI did)

- One row under the board header, in plain words ("Read the brand → Matched 4 records → …").
- The source of each step (Live, Cached, Demo, or Checked by code) is in the card that opens when you tap the step, and in `/admin`; the row itself doesn't show it. Before the demo, tap each step once or glance at `/admin` to confirm.
- `data/app.db` is warmed with real model output, so with DEMO_MODE on every model step reads **Cached**. A cache miss (other taps, a different offer text, or a model, prompt or seed change) falls back to **Demo**: re-warm (`warm.ps1`, check for 31 ok). Judge names never cause a miss. Don't call a Demo step "the model".

### Optional 10-second beat after the 4 minutes: "Where does the network come from?"

This is the scripted answer to that question: when a judge asks it, show it instead of describing it. Rehearse it with the main script (it's also the video beat).

Only after the main 4 minutes are done (the stall has already rerouted), or right after a reset. Never during a live check before the stall: an upload adds a tie that changes the stall's reroute from Owen to Ravi.

| Say | Do | Watch for |
| --- | --- | --- |
| "Today it's seeded. Here's how a creator adds their own: a customer list. Each email is hashed the moment it arrives, and only the counts are compared." | On the laptop, open `http://localhost:3000/connect` (never the tunnel URL) and tap **Use sample list**. Point at the sentence, then switch to the board tab. | The sentence "You and Ravi Menon share 15 buyers" with a "new connection" chip. On the board map, a new "Shared buyers" tie between You and Ravi Menon, live. |

- Each upload replaces the previous list.
- There's a cap of 10 uploads; `/admin` reset clears it.
- `/connect` says "not set up" → `EMAIL_HASH_SALT` is missing from `.env.local`; skip the beat.
- LinkedIn connections (optional, after the buyer beat): on `/connect`, tap **Use sample file** under "LinkedIn connections" to show "You know 3 people at brands in the network". It adds no tie, so the board does not change. To use your own: on LinkedIn go to Settings → Data privacy → Get a copy of your data → Connections, request the archive (it arrives by email, often within 10 minutes; request it the day before) and upload `Connections.csv` with **Upload LinkedIn connections**. Real exports won't match the invented brands; the card still shows your totals and top title words.

### Optional Q&A: "Can it use real data?" (Connect Gmail and Calendar)

Only if a judge asks, and only after the main 4 minutes. Needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local` (an OAuth web client in Google Cloud with `http://localhost:3000/api/connect/gmail/callback` as its redirect URI, and the test Gmail account added as a test user; Gmail API and Google Calendar API enabled). Without them there is no button; skip the beat.

Setup, once: from the test Gmail account, send one email to an address at a seed brand that is not Lumen, for example `hello@pixelpine.example`. It bounces, but the Sent copy's To header still matches Pixelpine Audio. For Calendar, add a past event (within the last 12 months) in the test account's calendar with a guest like `team@saltbloom.example` (say No to sending invites).

| Say | Do | Watch for |
| --- | --- | --- |
| "It can read your real inbox and calendar too. Only who you emailed or met, never the messages or the events." | On the laptop, open `http://localhost:3000/connect` (never the tunnel URL), press **Connect Gmail and Calendar**, pick the test account, allow both. | Back on /connect: "From your Gmail: you've emailed with 1 brand in the network." with a Pixelpine Audio row, and "From your Calendar: 1 meeting with Saltbloom Pantry, last on ..." |

- Only network brands are shown. Other domains are only counted, never listed, so the projector shows nothing private.
- Nothing from Gmail changes the board: the Lumen check looks the same before and after.
- "Couldn't read your Google account" → sign-in was cancelled, or neither box was ticked on Google's page. Try once more, then move on. If only one card shows, the other box was unticked.

### Optional Q&A: Stripe invoices on /connect (test mode)

Only if a judge asks whether this works with real tools. Never during the 4 minutes; it does not touch the Lumen board.

Setup once, before the event (you do this, not an agent):
1. Create a Stripe account at stripe.com (no business details needed for test mode) and switch the dashboard to **Test mode**.
2. Developers > API keys: copy the **test** secret key (`sk_test_...`). Paste it into `.env.local` yourself as `STRIPE_SECRET_KEY=sk_test_...`. Never a live key (`sk_live_`): the app hides the Stripe section and the script refuses to run.
3. Run `npm run stripe:testdata` once. It makes 4 test customers (3 at seed brand domains such as billing@lumenskincare.example, 1 that matches no brand) with 7 invoices; each customer has a Stripe test clock so invoices are paid late. Takes about a minute. Running it again skips customers that exist. To remove: delete the test clocks in Developers > Test clocks.
4. Restart the server so it reads the key.

| Say | Do | Watch for |
| --- | --- | --- |
| "Invoices come from real tools too. This is my Stripe, in test mode." | On the laptop, `http://localhost:3000/connect`, tap **Connect Stripe (test mode)**. | Heading "3 brands found in your invoices", then "3 invoices to Lumen Skincare, paid 41 days late on average." with a "41 days late" chip, Kettle & Crumb ("1 of 2 paid late, by 3 days.") and Pixelpine Audio ("1 unpaid.", chip "1 past due"). |

- No Stripe section on /connect → no test key in `.env.local`, a live key, or the session is locked (unlock in /admin).
- "Stripe didn't answer" → the key was revoked or the laptop is offline; skip it.
- If Stripe sets `paid_at` from the real clock instead of the test clock, the days-late number is 0; say "paid on time in this test data" and move on.

### If a judge asks about managers

Managers are a mention in the close, not a live beat: the Lumen script already uses 3:50 (about 3:54 with the manager line), and a manager check has no judge-phone moment. If a judge asks, switch to the hidden tabs (5 and 6).

Set up tab 5 before the demo, after Reset:

1. On `/`, switch to **Manager**, type `Starpath Talent Group` (the full name; "Starpath" alone is not found) and press **Ask their clients**.
2. `/admin` → **Build brief now**.
3. Back on the check: **Paste an offer** → **Use the sample offer** → **Check this offer**.

No client answers on this check, so contract citations read "Terms not shown". That is the rule working; don't promise a terms line.

| Tab | Show | What it proves |
| --- | --- | --- |
| 5, Starpath check | The brief's numbers and what each one cites. | Every number comes from a client's answer or a contract. |
| 5, Starpath check | A contract citation that reads "Terms not shown". | Contract terms show only after that client answers here. |
| 5, Starpath check | The sample offer's Contradicted claims, with "Public source: Creator managers guide (demo)". | Each offer claim is checked against a past client or the demo guide. The guide is invented, so it's marked "(demo)". |
| 6, `/managers` | Brightline as the pick, the path You → Tamsin Reid → Leah Ferreira, the drafted referral message, and Starpath flagged "Clients reported problems" and "Charged an upfront fee". | Warnings come from what past clients reported, and the pick comes with a path through people you know. |

Say: "Same idea as brands: it asks the manager's past clients, and every line cites where it came from."

### Last resort

Laptop frozen, app dead, or two fallbacks fail in a row: open the screen recording (tab 4 / player window), say "Here's a full run from earlier," narrate over it with the same lines. Don't debug in front of the judges.

## Fallback matrix

Verify each one in rehearsal; record the result and how long it took.

| Failure | Action | Verified (time, result) |
| --- | --- | --- |
| Venue Wi-Fi down | Phone hotspot. Laptop + judges' phones on the hotspot. `.\scripts\demo\stop-demo.ps1`, then `.\scripts\demo\start-demo.ps1 -Tunnel lan -DemoMode on -SkipBuild -SkipSeed` (or keep the quick tunnel if the hotspot has data). QR tab: reload `data\demo\qr\index.html`. | 12-05 03:53 demo-ops: `-Tunnel lan` on home Wi-Fi (not a hotspot yet), QR + health all PASS, avg 34 ms. Hotspot + real phones still to do. |
| Tunnel down / URL dead | `.\scripts\demo\stop-demo.ps1`, `.\scripts\demo\start-demo.ps1 -SkipBuild -SkipSeed` (new URL, new QR, judges re-scan). Tunnel won't come up → add `-TunnelProtocol http2` (venue blocks UDP), else `-Tunnel lan` on the hotspot. | 12-05 03:57 demo-ops: quick tunnel up in ~5 s, health all PASS through it (avg 118 ms), full judge flow (session, join A/B, first-claim 409, forward, answer) via the tunnel. Restart not yet timed. |
| LLM slow or down | `/admin` → DEMO_MODE on (cached/fixture output). | 12-05 demo-ops: `POST /api/admin/demo-mode` 200; whole run in DEMO_MODE OK. |
| Judge doesn't answer | `/admin` → Trigger answer (judge_b). | 12-05 03:55 demo-ops: trigger-answer judge_b 200 in 29 ms, brief still built. |
| Stall doesn't happen | `/admin` → Stall. | 12-05 03:55 demo-ops: scheduled stall + reroute fired (timers shortened); admin Stall 200 in 16 ms. |
| Late answer missing | `/admin` → Trigger answer (late). | 12-05 03:55 demo-ops: scheduled late answer fired; admin path returns 409 once it has fired (expected). |
| Brief doesn't come | `/admin` → Build brief now. | 12-05 03:55 demo-ops: auto brief ready (6 items); Build brief now returns 409 once ready (expected). Manual path not yet exercised before ready. |
| Anything else breaks mid-demo | `.\scripts\demo\golden.ps1 -Restore` (or `/admin` → Replay golden), open the `/check/<id>` it prints, keep narrating. Survives reset, no restart. | 12-05 04:13 demo-ops: golden -Save (23 events, 16.2 s), admin reset, golden -Restore -Speed 4 → new check, replay 200. 12-05 18:34 demo-ops (glass UI, main 1a7b16e): golden re-saved from a full default-path run (39 events, 124.9 s), -Restore -Speed 4 renders reroute, 97 days, brief and both Contradicted flags at 1920. |
| Laptop / app dead | Play the screen recording. | Not yet: recording to be made in Block 11. |

After a good rehearsal: `golden.ps1 -Save`. Fallback: `golden.ps1 -Restore`, or `/admin` Replay golden. Survives reset, no restart. The golden file holds the run's events only (no judge tokens); replay doesn't touch judge seats or the active check.

## Judge objections (one-liners)

- **"Will insiders answer?"** The ask arrives through someone they know and takes one tap; you just watched a judge answer live.
- **"Where does the network come from?"** "Today it's seeded: invoices, email threads and paid posts, plus contacts. Let me show you how a creator adds their own." Then run the 10-second `/connect` beat ("Optional 10-second beat"). The buyer-list upload is the only source that adds a tie today; the LinkedIn upload only lists who you know at brands in the network.
- **"Isn't this Clara for Creators?"** Clara rates known brands. This gives you a path to a person and cited talking points, and it works for agencies nobody has reviewed.
- **"Is the AI making things up?"** Every talking point cites an answer or a record. Code removes any line without one, and the board shows it struck through. (Under DEMO_MODE, follow "Grounding line at 3:00": the struck-through line is planted by the demo template.)
- **"Isn't this a connector app?"** The intro is a side effect; the product is the insider brief.
- **"What's real and what's seeded?"** Real: insider finding, path-finding, rerouting, the grounding check, the buyer-list match and both judges' taps. The AI steps are live, cached or demo templates, and the AI strip labels each one; under DEMO_MODE the brief and the target parse come from the cache or templates. Seeded: the network, the evidence, the background answers.
- **"Your server sees the raw emails."** "Each email is hashed with a secret key the moment it arrives; we keep only the hashes and compare counts. Hashing in the browser is on the list."

## Reset between room demos (under 30 s)

1. `/admin` → **Reset** (drop, migrate, seed; LLM cache kept). About 2 s.
2. **Reset clears judge tokens.** The previous judges' phone links stop working; the new judges must scan the QR and join again. Never reset after judges have joined for the current demo.
3. Tab 1 → reload `http://localhost:3000/`. Close any old `/check/...` tab.
4. QR tab on screen for the next judges. The URL and QR stay the same while the tunnel stays up.
5. Glance at `/admin`: DEMO_MODE as intended, no latest check, judges "not joined".
6. Optional, if there's time: rebuild the Starpath tab (see "If a judge asks about managers"). Reset cleared it.

If the tunnel URL changed (restart), run `.\scripts\demo\qr.ps1` and reload the QR tab.

## Screen recording (last resort)

1. After a clean run, reset, then record a full run: Windows Game Bar (Win+Alt+R to start/stop, saves to `%USERPROFILE%\Videos\Captures`) or OBS (Display Capture, 1920×1080, 30 fps, MKV then remux to MP4).
2. Copy the file to `data\demo\recording\full-run.mp4` (gitignored) and a USB stick. Path used on stage: `__________`.
3. Open it once in the player offline to check it plays; leave the player paused at 0:00.

## Two-phone rehearsal (production build, real tunnel)

Do this at least once before judging. Record the timings in the rehearsal log.

- [ ] `npm run demo:start` (quick tunnel, production build: `next build` + `next start`, never `next dev`). All lines PASS. Note the trycloudflare URL.
- [ ] `npm run demo:health`: required lines PASS. "SSE via public URL" is a WARN; that's expected.
- [ ] Laptop browser: `http://localhost:3000/admin`, enter the secret, Reset. The board tab is `http://localhost:3000/`. Never open the board through the tunnel.
- [ ] Open `data\demo\qr\index.html` full screen. Phone 1 (on mobile data) scans **Judge A**, phone 2 scans **Judge B**; each types a first name. `/admin` shows both joined.
- [ ] Start `.\scripts\demo\rehearse.ps1 -Note "two phones, tunnel, <DEMO_MODE on/off>"` and run the full script out loud:
  - Type the brand and press **Find insiders**.
  - Phone 1 taps Forward.
  - Phone 2 taps **$1,500-$2,000**, then Send.
  - Watch the stall, the reroute, the 97-days card and the brief.
  - Paste the offer text verbatim.
- [ ] Check on the phones: the join → waiting → ask flip comes within 2 s of Find insiders; one-handed at phone width; Send answers within 2 s.
- [ ] Check on the board: the answer card shows the band; every model step reads Cached and the strip says "Every line cited"; the payment-outcomes line cites the invoice; offer check: two contradicted, the look-alike reply domain and the $149 fee; net-15 and $2,500 Unverified.
- [ ] If it was clean, `.\scripts\demo\golden.ps1 -Save`.
- [ ] Copy the total, the worst slip and the phone models/browsers into the rehearsal log below.

## Rehearsing with a timer

1. `.\scripts\demo\start-demo.ps1`, reset in `/admin`, two phones join.
2. `.\scripts\demo\rehearse.ps1 -Note "run N, <what's different>"`. Press Enter at the first word, then at each cue as it happens on screen (`s` + Enter if you used a fallback for it).
3. It prints each slip and the total, and appends splits to `data\demo\rehearsal-log.csv`.
4. Copy the total, the worst slip and its cause into the table below; give each slip an owner.
5. Run 3 includes at least two deliberate fallbacks (e.g. Judge B doesn't answer, kill the tunnel).

## Rehearsal log

Target: total ≤ 3:50, no slip over 10 s.

| Run | Date/time | Mode (tunnel / LAN, DEMO_MODE) | Total | Worst slip (cue, s) | What slipped | Fix | Owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |

## Open risks

- Quick tunnels: no SSE (board stays on localhost), 200 in-flight request limit, no uptime guarantee, new URL on every start. Keep the hotspot + `-Tunnel lan` path rehearsed.
- Phone browsers: iOS Safari and Android Chrome on the venue network, with mobile data as backup; the join page must work at 375 px one-handed.
- Projector: unknown resolution and adapter; test at 1280×720 and bring both HDMI and USB-C adapters.
- Warmed cache keys don't depend on judge names (masked before hashing). A model, prompt, seed or tap change still needs a re-warm, or steps fall back to Demo.
