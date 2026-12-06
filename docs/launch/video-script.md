# Submission video script (≤ 2:00, horizontal)

Status: draft. The user records, edits and uploads. Nothing has been recorded or posted.

- Format: horizontal 16:9, 1920×1080, 30 fps, MP4.
- Length: the cut must be **2:00 or less** (Devpost rule). The plan below ends at 1:56, which leaves 4 s of margin.
- Mode: recorded on the real app in `DEMO_MODE`, serving real model output that was cached earlier (every model step reads Cached), so no network calls are needed during the take. Phone pages are captured in two browser windows on the same laptop, so no tunnel is needed either.
- Name: `[NAME]` is a placeholder. Replace it in the voiceover and the title card once the name is picked. The app reads the name from `src/config/brand.ts`, so the screens update on their own.
- The demo network is invented. A callout says so on screen at 0:12, and the voiceover says it once.

## Before you record

### Set up the app (PowerShell, repo root)

```powershell
# Shorter timers so the stall, late answer and brief land within one take.
$env:DEMO_STALL_AFTER_MS = '30000'
$env:DEMO_LATE_ANSWER_AFTER_MS = '38000'
npm run demo:start -- -DemoMode on -Tunnel none
```

`start-demo.ps1` seeds, builds and runs `next start` on port 3000. The board must be the production build, not `npm run dev` (the dev build shows a Next.js badge and loads slower).

Required: warm the cache first. With `OPENROUTER_API_KEY` set in `.env.local`, run `.\scripts\demo\warm.ps1` with the default judge names; it must end with **12 ok**. Before recording, run one check and tap each step in the AI strip: every model step's card must say **Cached**. If a card says Demo, or the strip heading reads "AI (demo):", the cache missed (a different tap or a typed note), so re-warm before you record. Judge B taps only the rate band; any other tap misses the cache.

### Windows and browser

1. Window 1, board: `http://localhost:3000/admin`, enter `ADMIN_SECRET`, press **Reset**. Then go to `http://localhost:3000/` in the same window. Full screen (F11), zoom 100%, bookmarks bar hidden, one tab only.
2. Window 2, Judge A (the mutual): a separate Chrome profile or an incognito window at `http://localhost:3000/join?slot=a`. Open DevTools device toolbar, choose a 375×812 phone, then undock DevTools so only the phone frame shows. Tap **I'm in** and leave the name empty (it defaults to "Judge A").
3. Window 3, Judge B (the insider): same, with `?slot=b`. Leave the name empty ("Judge B").
4. Copy the offer text from "Offer text" below to the clipboard.

Use the default names. Don't type anyone's real name into `/join`, since names show on the board and the phones.

### Desktop hygiene

- Focus assist / Do not disturb on. Quit Discord, Slack, Teams and mail. Pause OneDrive sync.
- Hide the taskbar or record only the browser window.
- No terminal, `.env.local`, `/admin` secret field or file explorer in any shot.
- Cursor: medium size, and turn on click highlighting in OBS or Game Bar if you have it.

### Recording

- OBS: one scene with the board window full frame, plus two window-capture sources for the phones that you can show picture-in-picture on the right third. Or record three separate clips and composite them in the editor.
- Record the whole run in one take (about 2:30 with the shortened timers), then cut the waits in the edit. The timings below are for the **final edit**, not the raw recording.
- Record the voiceover separately afterwards, on a quiet mic, reading to the edited picture. It runs about 240 words.

## Script

Voiceover pace is about 2.3 words a second. Callouts are short on-screen text overlays added in the editor, bottom-left, white on a dark bar, 1.5–3 s each.

| Time | Shot (on screen) | Voiceover | Callout |
| --- | --- | --- | --- |
| 0:00–0:12 | **Hook.** Title card for 2 s: "[NAME]" and the one-liner. Cut to the start page, still. | "Big creators have managers who know what brands pay. Small creators have each other. [NAME] finds the creator who's been paid, and a friend to get you there." | 0:00 "[NAME]: reach any brand through the creators who've already worked with it" |
| 0:12–0:25 | **Pick the target.** Type `Lumen Skincare`. The goal is already "paid reel deal". Click **Find insiders**. The button reads "Finding insiders…", then the board appears. | "Say I've got a paid reel offer from Lumen Skincare. I type the brand, keep the goal, and click Find insiders. Everyone in this network is invented for the demo." | 0:12 "Demo network: invented creators and brands" |
| 0:25–0:45 | **Insiders and paths.** Board headline "3 insiders, 3 warm paths". Slow zoom (in the edit) to the evidence chips, then the lit paths on the map, then the routes panel with "via Judge A". Brief hover on the AI strip: "Read the brand → Matched N records" ("Read brand → Matched N records" at 1280 px). | "It found three creators with records tying them to Lumen: invoices, email threads, partnership posts. For each, it finds the warmest path through people I know. Scores and paths are plain code. The AI read the brand and matched the records, with a reason for each." | 0:27 "Insiders found from evidence" · 0:36 "Warmest path, ≤ 3 hops (code, not AI)" |
| 0:45–1:10 | **Forward and answer.** Phones picture-in-picture on the right. Judge A's phone flips from waiting to "Forward to Judge B": tap. "Sent to Judge B. Thanks!" The route lights up on the board. Judge B's phone: tap **$1,500-$2,000**, tap **Send**, "Sent. Thanks, Judge B!" The answer card appears on the board showing "$1,500-$2,000". | "The friend in the middle gets one screen and one button. The insider gets one question: what did Lumen pay? One tap on a range, then Send. No account and no typing. Amounts stay hidden until that insider answers." | 0:47 "Judge A: the mutual, one tap" · 0:56 "Judge B: the insider, one tap + Send" |
| 1:10–1:25 | **Stall and reroute.** Headline "Noor didn't answer, trying another path". The route turns Stalled, then the feed shows "Trying Dev Arora through Owen Takahashi instead." Then the late answer card: Glow Agency paid 97 days late. | "Not everyone answers. This route went quiet, so it moved to the next-best insider by itself. Another creator answered: the agency paid her 97 days late." | 1:12 "Stalled route reroutes on its own" |
| 1:25–1:43 | **Cited brief.** Headline "Writing your brief", lines arrive one at a time. Hold on the rate line, "Ask for $1,500–$2,000 for one reel."; its first mark, 1, is Judge B's answer. Pan past the stories line (the $1,800 invoice as a benchmark), "Contact Lumen's brand partnerships team directly" and "Ask for net-45 in writing". Then the red-flag line about net-60 and the 97 days: hover its first citation mark, and the popover shows the Lumen invoice; its last mark is Tessa's answer. End on the grounding step in the AI strip, "Every line cited" ("All cited" at 1280 px). No line is struck through. | "The model wrote the brief from those answers. Ask fifteen hundred to two thousand for the reel. Lumen paid direct on net-60; the agency took 97 days. Code drops any line without a source, and here every line has one." | 1:27 "Real model output, cached" · 1:36 "Checked by code: every line cited" |
| 1:43–1:56 | **Offer red flags and close.** Click **Paste an offer**, paste, press Ctrl+Enter. The claims appear, the two contradicted ones first: the reply domain (registered 9 days ago, not Lumen's) and the $149 starter-kit fee. The rest are unverified, including $2,500 and net-15. Hold 2 s. Cut to an end card. | "Paste the offer itself, and each claim is checked against what insiders said. The reply domain isn't Lumen's, and Lumen never charges a fee. Reach any brand through the creators who've already worked with it." | 1:45 "Offer checked claim by claim" · 1:52 end card: "[NAME]", repo URL |
| 1:56–2:00 | Silence or end card held. Trim here if the cut runs long. | — | — |

Word count: about 235. If a read runs long, cut "No account and no typing." at 0:45 and "Not everyone answers." at 1:10 first.

### Notes on what to say and not say

- The answer card shows the tapped band ("$1,500-$2,000"), not "$1,800, net-60". Don't say the insider said $1,800.
- With the rate-only tap, the contact line says to contact Lumen's brand partnerships team directly, cited to a past email thread. Don't say "the insider told us to ask for Dana".
- The $1,800 invoice covers 1 reel + 3 stories, and the brief uses it as a benchmark for a stories package. The cached brief asks for $1,500–$2,000 for the reel; don't say "ask for $1,800".
- The brief has no opener line. Don't point at one.
- With real cached output nothing is dropped, so there is no struck-through line to show. Say the guarantee (code drops any line without a source) and point at "Every line cited". Don't say or imply that a line was removed in this take. This is case (c) in `docs/DEMO_RUNBOOK.md`.
- Only say "the model" while every step's card says Cached. If any card says Demo, stop and re-warm; don't record the fixture run, which plants a struck-through line.
- Say what the check found about the reply domain: registered 9 days ago, and not Lumen's official domain. Don't say "scam" or name who is behind it. net-15 and $2,500 are unverified; don't call them red flags.
- The brief lines change whenever someone re-warms. After the last re-warm, run one check and compare the lines with the shot notes at 1:25 and with "What the brief shows" in `docs/DEMO_RUNBOOK.md`.
- The offer button is labelled **Paste an offer** once the frontend rename lands. Check the board before recording; if it still reads "Got an offer? Paste it to check it", click that and change the shot note.
- Don't mention Stan, Gmail or invoice imports as working features; they are not built. The Lumen invoice in the brief is seeded evidence, which is fine to name.
- The buyer CSV upload at `/connect` works but is not in this cut. If you add it in a longer version, say the server hashes the emails and keeps only counts; don't say they are hashed in the browser. Open `/connect` on `localhost`, and it needs `EMAIL_HASH_SALT` in `.env.local`.

## Offer text

Paste exactly this. `DEMO_MODE` and the warmed cache only match this text, character for character (`DEMO_OFFER_TEXT` in `src/lib/llm/demo-ids.ts`):

```text
Hi! I'm Kara from Glow Agency, the official creator partner for Lumen Skincare. We'd love you for a paid reel: $2,500, paid net-15. To lock your spot, send a $149 refundable starter-kit fee today. Dana on the Lumen team approved you personally, but this offer expires in 24 hours. Reply to kara@lumen-skincare-partners.example
```

## Shot list

| # | Shot | Source | Length in cut |
| --- | --- | --- | --- |
| 1 | Title card: "[NAME]" + one-liner | Editor | 2 s |
| 2 | Start page, typing "Lumen Skincare", Find insiders | Board window | 13 s |
| 3 | Board: headline, evidence chips, lit paths, AI strip hover | Board window, zoom/pan in edit | 20 s |
| 4 | Judge A phone: Forward → Sent | Window 2, picture-in-picture | 8 s |
| 5 | Board: route lights up | Board window | 3 s |
| 6 | Judge B phone: rate band → Send → Sent | Window 3, picture-in-picture | 9 s |
| 7 | Board: answer card | Board window | 5 s |
| 8 | Board: Stalled → rerouted, late answer card | Board window | 15 s |
| 9 | Board: brief lines arrive, citation popover on the red-flag line, then "Every line cited" / "All cited" in the strip | Board window, zoom in edit | 18 s |
| 10 | Offer paste → claims, two contradicted | Board window | 11 s |
| 11 | End card: "[NAME]", "Reach any brand through the creators who've already worked with it.", repo URL | Editor | 2–6 s |

## Capture checklist

- [ ] 1920×1080, 30 fps, horizontal.
- [ ] Production build (`npm run demo:start`), `DEMO_MODE` on serving the warmed cache, timers shortened.
- [ ] Board browser at 100% zoom, full screen, bookmarks bar hidden, single tab, no extensions visible.
- [ ] Phone windows at 375×812, DevTools undocked or cropped out.
- [ ] Notifications off; no terminal, `.env.local`, admin secret or file paths in any frame.
- [ ] Default judge names only ("Judge A", "Judge B"). No real names typed.
- [ ] Nobody's face, voice or name appears except the person doing the voiceover. If anyone else is filmed or named, get their consent first:
  - [ ] Consent: ____________ (name, date, how given)
- [ ] Cache warmed (12 ok), and every model step's card in the AI strip says Cached. The strip shows "Every line cited".
- [ ] "Demo network: invented creators and brands" callout visible at 0:12.
- [ ] Exported cut is 2:00 or less (check the file's duration, not the editor timeline).
- [ ] Uploaded as YouTube unlisted (or Instagram, LinkedIn, X). Link pasted into `docs/launch/devpost.md` and the Devpost form.
