# Demo runbook

4-minute demo to room judges, Sun Dec 6, 4:30–6:00 PM. Finalist pitches 6:30 PM.
Panels score functionality, creativity and requirements. Planned length: 3:50, hard limit 4:00.

Every command runs from the repo root in Windows PowerShell 5.1. If scripts are blocked, run them as
`powershell -ExecutionPolicy Bypass -File .\scripts\demo\<name>.ps1`. Run `start-demo.ps1` straight in a
console window and don't pipe its output (`| Tee-Object`, `| Out-String`): the server inherits the pipe
and the command never returns.

On a machine where other tools also run the app (dev server, e2e tests), give the demo its own DB:
`$env:DATABASE_PATH='data/demo/demo.db'` before `start-demo.ps1`, and don't run `npm run build`
elsewhere in the repo while the demo server runs.

Labels in **bold** below are the exact on-screen text on main (7d950e8).

## Where each page runs

Cloudflare Quick Tunnels don't carry Server-Sent Events, and the board's live updates use SSE.

- **The board, `/admin` and `/connect` run on the laptop at `http://localhost:3000`.** Never open them through the tunnel URL. The presenter cookie is per origin, and `/connect`, starting a check and the offer box all need it.
- Judges' phones (`/join`, `/f/...`, `/a/...`) poll and POST, so they work through the tunnel.
- `health.ps1` tests SSE both ways. "SSE via public URL" is a WARN on a quick tunnel; "SSE via localhost" must PASS.

## Judge seats

- First claim wins: once Judge A's seat is taken, anyone else scanning the A code gets "taken". Show the QR only while the two volunteers scan.
- Wrong person in a seat, or a phone lost its link: `/admin` → **Reset demo** (tap twice), then both judges scan again.
- Phones follow the newest brand check started from the start page. A manager check (Starpath) does not take the phones, and a replay doesn't move them.

## Scripts

| Script | What it does |
| --- | --- |
| `scripts\demo\start-demo.ps1` (`npm run demo:start`) | Checks node, cloudflared and `ADMIN_SECRET` (value never printed); seeds; builds; starts the quick tunnel and reads its URL; starts `next start` on port 3000; makes the QR codes; prints the board, admin and join URLs. Flags: `-Tunnel quick\|lan\|none`, `-DemoMode on\|off`, `-Port`, `-SkipBuild`, `-SkipSeed`, `-TunnelProtocol http2`. |
| `scripts\demo\stop-demo.ps1` | Stops the server and the tunnel it started. |
| `scripts\demo\qr.ps1` | Regenerates `data\demo\qr\judge-a.png`, `judge-b.png` and `index.html` (both codes full screen). `-Lan` uses the laptop's LAN IP; `-Open` opens the page. |
| `scripts\demo\health.ps1` | GETs the pages and API routes through the public URL with latency, then holds SSE open 20 s via the public URL and via localhost. PASS / FAIL / WARN per line. Changes nothing. |
| `scripts\demo\warm.ps1` | Runs `npm run llm:warm` and counts ok calls. Expect **31 ok** (12 Lumen + 19 managers). Needs `OPENROUTER_API_KEY`. Judge names are masked before hashing, so they never cause a miss. |
| `scripts\demo\golden.ps1` | `-Save` stores the active check's events as the golden run (`data\demo\golden.json`). `-Restore [-Speed 2]` replays it into a new check and prints `/check/<id>`. `-Info` shows what's saved. Survives reset. |
| `scripts\demo\rehearse.ps1` | Rehearsal timer: press Enter at each cue, it prints the slip and logs splits to `data\demo\rehearsal-log.csv`. |

All output goes to `data\demo\`, which is gitignored. New git worktree: run
`powershell -ExecutionPolicy Bypass -File scripts\dev\worktree-setup.ps1` once.

First-time setup: install cloudflared (`winget install --id Cloudflare.cloudflared -e`); copy `.env.example`
to `.env.local` and fill `ADMIN_SECRET`, `EMAIL_HASH_SALT` (16+ characters), `OPENROUTER_API_KEY`,
`OPENROUTER_MODEL`; allow Node.js through Windows Firewall on private and public networks (for `-Tunnel lan`).

## Timers (DEMO_TIMING, `src/lib/api/contracts.ts`)

All count from t0, the moment **Find insiders** creates the check (0:50 on the demo clock).
Measured on main 7d950e8 (prod build, DEMO_MODE): brief ready at t0 + 115 s.

| Timer | Default | Lands at | Fire by hand on `/admin` |
| --- | --- | --- | --- |
| Noor's route (via Maya) stalls | t0 + 100 s | 2:30 | **Stall a route now** (tap twice) |
| Reroute to Dev via Owen | 2.5 s after the stall | 2:32 | follows the stall |
| Tessa's late answer, "97 days" | t0 + 110 s | 2:40 | **Send the late answer now** |
| Brief builds (Judge B's route closed and late answer in) | 4 s after both | 2:45 | **Build brief now** |
| Judge B's answer | judge taps | ~2:15 | **Send Judge B's answer** |
| Judge routes time out | never | | |

## The 4-minute script

Fallbacks stay invisible: Ctrl+Tab to the `/admin` tab and back, and never explain it.

| Time | Say | Click path | Watch for | Fallback trigger → action |
| --- | --- | --- | --- | --- |
| 0:00–0:20 Hook | "Big creators have managers who know what Lumen pays. Small creators have each other. This finds the creators a brand has paid, and the friend who can get you to them." | Tab 1, start page. | | Projector dead → keep going on the laptop screen turned to the judges. |
| 0:20–0:40 Data | "The network starts with data a creator already has. This is a sample LinkedIn export, in LinkedIn's real file format, not my own. It found three people I know at brands in the network, one of them at Lumen." | Under the form, click **Where does your network come from?** On `/connect`, in the **LinkedIn connections** card under **More sources**, tap **Use sample file**. Point at the **sample file** chip and the first row, **Lumen Skincare**, then tap **Next: pick a brand** at the bottom of the card. | "You know 3 people at brands in the network", chip **sample file**, rows in this order: Lumen Skincare ("Dana K., Brand Manager"), Glow Agency (Lumen's agency), Kettle & Crumb. Measured: result in 0.2 s. | Don't tap **Use sample list** under **Your buyers**: it adds a tie and changes the reroute. Error or "Unlock in /admin" → say the line, tap **Next: pick a brand**, move on. |
| 0:40–1:00 Pick | "I just got a paid reel offer from Lumen Skincare. Let's check them." | Leave the switch on **Brand**. Type `Lumen Skincare` (goal prefilled: `paid reel deal`), press **Find insiders** at 0:50. | Board opens. Judge A's phone flips to "Can you pass this to [Judge B]?" within 2 s. | No board in 5 s → `/admin` **Turn demo mode on**, press **Find insiders** again. Still stuck → `/admin` **Replay golden**. |
| 1:00–1:45 Board | "Three people in my network have worked with Lumen. Here's the proof for each: an invoice, an email thread, a paid post. And here's the warmest path to each one, through people I know." | Point along the route map, left (You) to right (Lumen Skincare): the friend in the middle, then the insider. | 3 insiders, warm paths lit. | Board empty or broken → `/admin` **Replay golden** (speed 1×), keep talking. |
| 1:45–2:30 Judges | "[Judge A], you're my friend in the middle: tap Forward." … "[Judge B], you've worked with Lumen: tap what's true, then Send." | Hands off the laptop. Judge A taps **Forward to [Judge B]**. Judge B taps **$1,500-$2,000**, then **Send**. Nothing under **Add details (optional)**. | Route lights; Judge B's answer card shows "$1,500-$2,000". | Judge A slow at 2:00 → nudge once. No Judge B answer by 2:20 → `/admin` **Send Judge B's answer** ("and here's the answer coming in"). |
| 2:30–3:00 Stall | "Not everyone answers. This route went quiet, so it moved to the next-best path by itself. And another creator just answered: the agency paid her 97 days late." | Point at Noor's route ("didn't answer in time", **Rerouted**), then the new path through Owen, then Tessa's card. | Stall 2:30, reroute 2:32, 97 days 2:40. | No stall by 2:35 → **Stall a route now** (tap twice). No 97-days card by 2:45 → **Send the late answer now**. |
| 3:00–3:30 Brief | "Before I reply to Lumen, I get this: ask for 1,500 to 2,000 a reel, and watch the agency, because Glow paid 97 days late. Every line cites an answer or a record." Then one grounding line (see below). | The brief takes most of the screen ("Your brief is ready"). Point at the **Ask for** line, then the line about Glow Agency and its citation numbers. Then the AI strip's last brief step. | Brief ready by 2:45. | Nothing by 3:05 → **Build brief now**. Error → **Turn demo mode on**, **Build brief now**. |
| 3:30–3:50 Offer + close | "And when an offer looks too good," (paste) "it checks each claim against what insiders said. Two red flags: the reply address isn't Lumen's real domain, and Lumen never charges creators a fee." Close: "Reach any brand through the creators who've already worked with it." | Under the brief, **Paste an offer**, paste the text from "Offer text", press **Check this offer**. Then stop. | Two **Contradicted**: Sender (look-alike domain, registered 9 days ago) and Upfront fee ($149). $2,500 and net-15 show **Unverified**: don't call them false. Measured: 0.5 s in DEMO_MODE. | No flags in 5 s → "It also checks offers claim by claim", close on time. |

Total: 3:50 planned, 10 s of slack. At 3:40 before the offer, skip it and close. **Share brief** (top right)
is the board's one primary button; you don't need to press it on stage. The intro sits behind
**Intro request through [Judge A]** under the brief; open it only if there's time left.

The manager line moved to Q&A: it no longer fits with the data beat.

### Grounding line at 3:00

The AI strip under the title ends with the brief steps. Read it before you speak:

- **Red "Dropped 1 line with no source"**: tap it. The card says "Checked by code, not the model" and shows the removed line struck through with "removed: no source". Say: "Every line has to cite a source. Code removed this one."
  - If the strip label reads **AI (demo):**, the line comes from the demo template, which plants it on purpose. Never call it something the model made up.
  - If the steps are Cached or Live (no "(demo)"), the model really drafted it, and you may say "the model wrote this without a source, and code removed it."
- **"Every line cited"**: point at it and say "Code checked every citation; nothing was removed this time." There is no struck line to show.

### Offer text

Paste exactly this (`DEMO_OFFER_TEXT` in `src/lib/llm/demo-ids.ts`). DEMO_MODE and the cache match it only character for character:

```text
Hi! I'm Kara from Glow Agency, the official creator partner for Lumen Skincare. We'd love you for a paid reel: $2,500, paid net-15. To lock your spot, send a $149 refundable starter-kit fee today. Dana on the Lumen team approved you personally, but this offer expires in 24 hours. Reply to kara@lumen-skincare-partners.example
```

The 9-day registration date for `lumen-skincare-partners.example` is seed data. `.example` domains are never looked up.
Each check takes one offer: after **Check this offer** the box is gone for that check.

## Q&A beats

Only after the 4 minutes, and only if a judge asks. All of them on the laptop at `localhost:3000`.

**"Can it read my real inbox?"** Gmail and Calendar. Needs `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local`; without them the card is hidden. On `/connect`, press **Connect Gmail and Calendar**, sign in with the test account, allow both. Say: "It reads headers only: who you emailed or met, never the messages." Expect "From your Gmail: you've emailed with 1 brand in the network." Other domains are counted, never listed. Setup once: from the test account, send one email to `hello@pixelpine.example` and add a past calendar event with guest `team@saltbloom.example`.

**"Does it work with real invoices?"** Stripe, test mode. Put a test key (`sk_test_...`, never `sk_live_`) in `.env.local` as `STRIPE_SECRET_KEY`, run `npm run stripe:testdata` once beforehand (about a minute), restart the server. On `/connect`, **Invoices from Stripe** card, tap **Connect Stripe (test mode)**. Expect "3 invoices to Lumen Skincare, paid 41 days late on average." If the days-late number shows 0, say "paid on time in this test data."

**"How do you catch a fake sender?"** Domain age. Needs a real domain registered under 90 days ago; seed and `.example` domains are never looked up. You can register one yourself the day before. Prep a tab: after Reset, **Manager**, `Starpath Talent Group`, **Ask their clients**, `/admin` **Build brief now**, leave **Paste an offer** closed. In Q&A, paste a short offer that says "reply to" an address at your new domain. Expect a **Contradicted** line "[domain] was registered N days ago, on [date]. A domain this new is a common sign of a fake offer.", citing "domain registration record". This line is code, so it shows in DEMO_MODE too, but the model's other claims for an unrehearsed offer come back thin in DEMO_MODE (one Unverified line, measured). For a full check, **Turn demo mode off** first (live call, 6–8 s). The lookup goes to rdap.org with a 2.5 s limit; if the venue blocks it, the line just doesn't appear. Run it once in rehearsal.

**"Where do the paid posts come from?"** Instagram. On `/connect`, the **Instagram** card with the **demo data** chip: "6 posts in the network tag a brand. 2 marked as paid, 2 gifted." Lumen Skincare is the first row: "2 posts · 1 paid · 1 gifted" (Noor's paid reel and Mira's gifted post on the board). Say: "These are the network's sample posts. Live Instagram sign-in comes next."

**"Is the AI making things up?"** Removed line. On the board, tap the AI strip's red **Dropped 1 line with no source** step and follow "Grounding line at 3:00". If the strip says **Every line cited**, say so and don't promise a struck line.

**"What about managers?"** Prep tab 5 after Reset: **Manager**, `Starpath Talent Group` (the full name), **Ask their clients**, `/admin` **Build brief now**, then **Paste an offer** → **Use the sample offer** → **Check this offer**. Show: citations quote an excerpt of the answer or contract; the contact line names the address only once that client has answered here (none have, so it doesn't); the sample offer's **Contradicted** claims. Tab 6, `/managers`: Brightline as the pick, the path You → Tamsin Reid → Leah Ferreira, and Starpath flagged for problems clients reported. Say: "Same idea as brands: it asks the manager's past clients, and every line cites where it came from."

**"How does a creator add their own network?"** Buyer list, after the stall only. On `/connect`, **Use sample list** under **Your buyers** gives "You and Ravi Menon share 15 buyers" and a new tie on the board. Before the stall it changes the reroute from Owen to Ravi, so never during the 4 minutes.

**"Does it work with the store I already use?"** Say: "Stan is one. A Shopify or Gumroad export works the same way: any CSV with an Email column." On `/connect`, the **Buyers from Stan** card, **Use sample file**: "You share 4 buyers with Noor H." (Tessa O. 3) with the **sample file** chip. Noor and Tessa are the Lumen insiders on the board's warm paths, so it ties back to the story. Display only: it writes no tie, so the board and the Lumen reroute never change; safe at any time. Never pitch it as a Stan feature (organizer rule).

## Pre-demo checklist

### T-60 min

- [ ] Laptop on charger; HDMI and USB-C adapters in the bag. Projector test if allowed: 1920×1080, board readable from the back row.
- [ ] Windows: Do not disturb on, Teams/Discord/Slack quit, OneDrive sync and Windows Update paused, screen sleep off.
- [ ] Phone hotspot tested; name and password on a sticky note.
- [ ] `git status` clean on the demo commit.
- [ ] **Re-warm** (required: #23 changed the `synthesizeManagerBrief` keys): `.\scripts\demo\warm.ps1` with the same `$env:DATABASE_PATH` as the server. It must end with **31 ok**. Re-run after any change to the model, a prompt, the seed or the manager questions.
- [ ] Keys in `.env.local`: `ADMIN_SECRET`, `EMAIL_HASH_SALT`, `OPENROUTER_API_KEY`. For the optional beats only: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `STRIPE_SECRET_KEY` (test key). Restart the server after editing.
- [ ] `.\scripts\demo\start-demo.ps1 -DemoMode on`. All lines PASS. Keep DEMO_MODE on.
- [ ] `/admin` on localhost: enter the secret once.
- [ ] One full run with two real phones through the tunnel. Then **golden save**: `.\scripts\demo\golden.ps1 -Save`.
- [ ] **After the product-name swap, run once more and save the golden run again.** `golden.ps1 -Info` shows `savedAt`; it must be newer than the build.
- [ ] Screen recording of a full run plays offline (see "Screen recording").

### T-15 min

- [ ] `.\scripts\demo\health.ps1`: required lines PASS, tunnel latency under 500 ms average.
- [ ] Your own phone on mobile data scans Judge A's QR and sees the join page.
- [ ] Browser full screen (F11), zoom 100%. Tabs in order:
  1. `http://localhost:3000/` (start page, then board)
  2. `http://localhost:3000/admin` (unlocked)
  3. `data\demo\qr\index.html` (both QR codes)
  4. Screen recording, paused at 0:00, in a separate player
  5. Starpath check, for Q&A
  6. `http://localhost:3000/managers`, for Q&A
- [ ] Offer text on the clipboard, verbatim.
- [ ] `/admin` → **AI output** reads cached, not "All demo". "All demo" means a cache miss: re-warm.
- [ ] `/admin` → **Reset demo** (tap twice). Then build tab 5 (and the domain tab, if you have a young domain). Judges join after this: reset clears judge seats and the LinkedIn sample result.

### T-2 min (judges in the room)

- [ ] QR tab on screen: "Two volunteers: scan the left code if you'll pass a message along, the right one if you'll answer a question." Each taps **I'm in** (first name optional).
- [ ] `/admin` → **Judges** shows both names.
- [ ] Switch to tab 1. Stopwatch ready.

## Fallback matrix

| Failure | Action | Verified (time, result) |
| --- | --- | --- |
| Venue Wi-Fi down | Phone hotspot for laptop and judges' phones. `stop-demo.ps1`, then `start-demo.ps1 -Tunnel lan -DemoMode on -SkipBuild -SkipSeed`. Reload the QR tab. | 12-05 03:53: `-Tunnel lan` on home Wi-Fi, QR and health PASS, avg 34 ms. Hotspot with real phones still to do. |
| Tunnel down | `stop-demo.ps1`, `start-demo.ps1 -SkipBuild -SkipSeed` (new URL and QR, judges re-scan). Won't start → `-TunnelProtocol http2`, else `-Tunnel lan`. | 12-05 03:57: tunnel up in ~5 s, full judge flow through it, avg 118 ms. Restart not timed. |
| LLM slow or down | `/admin` **Turn demo mode on**. | 12-05: whole run in DEMO_MODE OK. |
| Data beat fails | Say the line, tap **Next: pick a brand**. | 12-06, main 7d950e8, prod build: **Use sample file** result in 0.16 s, **Next: pick a brand** back to `/` in 0.15 s. |
| Judge B doesn't answer | **Send Judge B's answer**. | 12-05 03:55: 200 in 29 ms, brief still built. |
| Stall doesn't happen | **Stall a route now** (tap twice). | 12-05 03:55: 200 in 16 ms. 12-06 7d950e8: timed stall and reroute to Dev via Owen fired. |
| Late answer missing | **Send the late answer now**. | 12-05 03:55: timed answer fired; manual returns 409 once it has fired (expected). |
| Brief doesn't come | **Build brief now**. | 12-06 7d950e8: auto brief at t0 + 115 s. Manual path used for the Starpath check. |
| Anything else breaks | `/admin` **Replay golden** (or `golden.ps1 -Restore`), open the `/check/<id>`, keep talking. | 12-05 18:34: golden of 39 events replayed at 4×, reroute, 97 days, brief and both flags render at 1920. Re-save needed on this build. |
| Laptop or app dead | Play the screen recording: "Here's a full run from earlier." | Not yet: recording still to make. |

## Judge objections (one-liners)

- **"Will insiders answer?"** The ask comes through someone they know and takes one tap; you just watched a judge do it.
- **"Where does the network come from?"** Seeded today: invoices, email threads, paid posts and contacts. You saw a sample LinkedIn file match people at brands; Gmail, Stripe and a buyer list work the same way.
- **"Isn't this Clara for Creators?"** Clara rates known brands. This gives you a path to a person and cited talking points, and it works for agencies nobody has reviewed.
- **"Is the AI making things up?"** Every line cites an answer or a record. Code removes any line without one, and the AI strip shows what it removed.
- **"Isn't this a connector app?"** The intro is a side effect; the product is the brief.
- **"What's real and what's seeded?"** Real: insider finding, paths, rerouting, the citation check, the domain lookup and both judges' taps. Seeded: the network, the evidence and the background answers. The AI strip labels each AI step live, cached or demo.
- **"Your server sees raw emails."** Each email is hashed with a secret key on arrival; only hashes and counts are kept. LinkedIn keeps first names and last initials of people at network brands only.

## Reset between room demos (under 30 s)

1. `/admin` → **Reset demo**, tap again on **Tap again: erase all checks**. About 2 s; the LLM cache stays.
2. Reset clears judge seats. New judges scan and join again. Never reset after the current judges joined.
3. Tab 1 → reload `http://localhost:3000/`. Close old `/check/...` tabs.
4. QR tab on screen. The URL and QR stay the same while the tunnel is up.
5. `/admin`: demo mode as intended, **Latest check** "None yet", judges not joined.
6. If time allows, rebuild tab 5 (Starpath). Reset cleared it.

If the tunnel URL changed, run `.\scripts\demo\qr.ps1` and reload the QR tab.

## Screen recording (last resort)

1. After a clean run, reset and record a full run: Windows Game Bar (Win+Alt+R, saves to `%USERPROFILE%\Videos\Captures`) or OBS (Display Capture, 1920×1080, 30 fps).
2. Copy it to `data\demo\recording\full-run.mp4` (gitignored) and a USB stick. Path used on stage: `__________`.
3. Play it once offline; leave the player paused at 0:00.

## Rehearsing with a timer

1. `start-demo.ps1`, **Reset demo**, two phones join.
2. `.\scripts\demo\rehearse.ps1 -Note "run N, <what's different>"`. Press Enter at the first word and at each cue (`s` + Enter if you used a fallback).
3. Copy the total, the worst slip and its cause into the log below and give each slip an owner.
4. Run 3 includes two deliberate fallbacks (for example Judge B doesn't answer, kill the tunnel).

On each run, check: the data beat ends by 0:40; Judge A's phone flips within 2 s of **Find insiders**; the strip reads Cached; the offer gives two **Contradicted** and the rest **Unverified**.

## Rehearsal log

Target: total ≤ 3:50, no slip over 10 s.

| Run | Date/time | Mode (tunnel / LAN, DEMO_MODE) | Total | Worst slip (cue, s) | What slipped | Fix | Owner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |

## Open risks

- Quick tunnels: no SSE (the board stays on localhost), no uptime guarantee, a new URL on every start. Keep the hotspot and `-Tunnel lan` path rehearsed.
- Phone browsers: iOS Safari and Android Chrome on venue Wi-Fi, mobile data as backup.
- Projector: unknown adapter and resolution. Designed for 1920×1080; 1280×720 must not break.
- `/connect` at 1920×1080: with Google or Stripe keys set, their cards come first and push **LinkedIn connections** to the second row. Scroll before you tap.
- The cached brief wording changes on every re-warm. The spoken lines above use facts every version has ($1,500–$2,000, Glow Agency, 97 days); read the real lines once after the final warm.
