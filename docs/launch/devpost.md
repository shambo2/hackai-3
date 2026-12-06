# Devpost submission: Parrha

Status: ready to paste. Nothing has been submitted. The user submits.

Checked against `origin/main` at `44604ef` (Dec 6, 2026): `src/config/brand.ts`, `src/lib/llm/config.ts`, `package.json`, the `/connect` and `/managers` code, the seed data and `docs/PROGRESS.md`. Tests counted on that commit: `npx vitest run` gives 1,218 passing tests in 118 files; `npx playwright test --list` gives 51 tests in 17 files.

Paste each block below into the Devpost field of the same name.

---

### Project name

```
Parrha
```

### Tagline / short description (113 characters)

```
Find creators who've worked with a brand, the warmest path to them, and cited talking points to land a fair deal.
```

(This is `BRAND.description`. If the form has a separate tagline field, use `BRAND.tagline`, 67 characters: "Reach any brand through the creators who've already worked with it.")

### Video

```
[VIDEO LINK]
```

### Repository

```
https://github.com/shambo2/parrha
```

---

### Inspiration

```
A creator with 20K followers gets an offer for a paid reel. The email is friendly and the number looks good. She doesn't know what that brand paid the last creator, how long the money took to arrive, whether the agency that wrote to her is the one the brand actually uses, or whether the "refundable starter-kit fee" is normal.

Creators with managers know these answers, because managers see many deals. Small creators have each other, and the knowledge usually exists: someone two hops away has already been paid by that brand. Nobody knows who that person is.

The HackAI brief asked for a tool to reach people through those you already know: pick who you want to reach, see who can introduce you, and get things to talk about. I pointed that at a problem where the thing to talk about is money.
```

### What it does

```
1. Pick a target. Type a brand or agency ("Lumen Skincare") and press Find insiders. A switch on the start page also takes a talent manager ("Which manager reached out to you?").

2. Find insiders from evidence. Parrha looks for creators in the network with records that tie them to the brand: invoices, email threads, partnership posts and past answers. Code scores each insider by evidence strength and recency.

3. Find the warm path. For each insider it finds the strongest path from you, up to 3 hops, through ties such as shared buyers, email contacts, shared communities, phone contacts or meeting in person. The board draws the routes on a map and says why each one was picked.

4. One-tap ask. The friend in the middle gets a link on their phone and taps Forward. The insider taps one rate band and Send; contact, days to pay and red flags are optional. No sign-up. If a route goes quiet, it moves to the next-best insider by itself.

5. Cited brief. Answers become talking points, and every line cites an answer or a record. Code drops any line without a citation before it is stored. In the Lumen demo the brief says to ask for $1,500-$2,000 for a reel and warns that Glow Agency, Lumen's agency, paid another creator 97 days late. It also drafts the intro request through the friend in the middle.

6. Offer red flags. Paste the offer you received. It splits the offer into claims and checks each one against what insiders said. In the demo offer two claims are contradicted: the reply address is on a look-alike domain, not Lumen's, and Lumen says it never charges creators the "$149 refundable starter-kit fee". The $2,500 rate and net-15 come back unverified, not false. When an offer names a real domain, code also looks up its registration date on public RDAP and flags domains younger than 90 days.

7. Managers. A manager check asks the manager's past clients the same way and builds a cited brief. The /managers page lists the top 3 managers for creators like you, with each number cited, shows the warmest path to one of their happy clients, and drafts a referral message with a hint on where to send it, based on your tie to the first person on the path ("Send it by text or DM", "Reply in that thread").

8. Where the network comes from. The /connect page reads data a creator already has:
- Your buyers (CSV): the server hashes each email with HMAC-SHA256 and a secret salt as it reads the file and stores only hashes. Three or more shared buyers add a tie to the map. This is the only source that changes the network.
- LinkedIn connections: upload LinkedIn's Connections.csv to see which people you know work at brands in the network (first name and last initial only).
- Buyers from Stan: upload a customer export file from your Stan store to see which creators share your buyers. A file upload, not a Stan integration; it adds no ties.
- Invoices from Stripe: reads invoices with a Stripe test-mode key and shows per-brand counts and average days late. Hidden without a test key.
- Gmail and Calendar: Google sign-in that reads message headers and meeting attendee domains only (no message bodies, no event titles) and lists which network brands you emailed or met. Hidden unless the server has Google OAuth keys; tested against mocked Google responses.
- Instagram: demo data only, read from the seeded posts.
Lists under 20 buyers are not matched, to keep small lists private.

A "what the AI did" strip on the board lists each step and labels it as a live model call, cached model output, a demo fixture, or a check done by code.

The demo network is invented: 52 creators, 11 brands, agencies and managers, 35 evidence records and 132 ties. The sample LinkedIn, Stan and buyer files are invented too. The two judges who join by QR code are real people tapping real buttons; everything else is seeded.
```

### How we built it

```
- App: Next.js 16 (App Router), React 19 and TypeScript in strict mode, styled with Tailwind CSS v4. Pages: start, live board, two phone pages (/f for the friend in the middle, /a for the insider), a shareable brief, a QR join page, /connect, /managers and a presenter /admin. The route map is hand-drawn SVG in the style of the logo.
- Data: SQLite through better-sqlite3, with versioned migrations and a seed script. Every action is a row in an events table. The board folds those events into its state and gets new ones over Server-Sent Events, so a run can be replayed exactly.
- Deterministic core: insider scoring, Dijkstra path finding over (person, hop count) with a 3-hop limit, route ranking, rerouting, the grounding check and the domain-age lookup are plain TypeScript with unit tests. The LLM never decides who gets asked or whether a line is shown.
- AI: structured calls through OpenRouter with the OpenAI SDK: read the target, match evidence, write the questions, write the brief, check the offer, draft the intro, plus the manager brief and the referral message. Every call has a zod schema, a schema-repair retry and a cache keyed by a hash of its input. Defaults: openai/gpt-6.2-sol for the brief, offer check and intro; openai/gpt-6-luna for the short calls. An optional local Ollama model (qwen3:8b) is the fallback when configured. DEMO_MODE serves the cache, then fixtures, with no network calls. Before the demo I warm the cache with real model output, so the AI steps read "cached", not "demo".
- Grounding, twice: brief lines are checked against the IDs that belong to this check before they are stored, and a database trigger rejects any row with no citations.
- Phones: the judges' pages go through a Cloudflare Quick Tunnel. Quick Tunnels don't carry Server-Sent Events, so the board stays on localhost and the phones poll.
- Tests: 1,218 Vitest tests in 118 files, including one that drives the whole demo timeline through the real API routes, and 51 Playwright tests in 17 files on a production build, among them a full run with two phone contexts.
- Process: built solo with Claude Code running a multi-agent setup. An orchestrator delegates to builder agents (backend, graph algorithms, LLM, UI design, frontend, demo ops, launch writing). Each hand-off goes through QA, UI review in a real browser and a security review, and every merge to main needs a merge-review verdict and green CI. A product-judge agent scored the app against the brief after each block, and its top gaps set the next block.
```

### Challenges we ran into

```
- Showing that the AI is doing work. My first full run read well but gave no sign of where a model was involved. I added the "what the AI did" strip, labelled each step with its source (live, cached, demo or code), and made the grounding check visible: the strip says how many lines code dropped, and dropped lines show struck through.
- The insider's one tap. At first the required question was "Would you work with them again?", which gave the brief nothing to say about money. I made the rate band the only required tap, so one tap feeds the "ask for" line.
- Privacy inside the demo. An early board showed the insider's invoice amount before they had answered, and showed it to the friend in the middle. Amounts now stay hidden until the insider's own answer arrives, and the model's match reasons are scrubbed of amounts and emails. Manager contract terms stay hidden until that client answers.
- Live updates over a tunnel. Cloudflare Quick Tunnels returned headers but no events on the SSE stream. I kept the board on localhost and made the phone pages poll.
- Timing a 4-minute live demo. A stall, a reroute, a late answer and the brief must land in order without anyone pressing buttons. They run on timers counted from when the check is created, and /admin can fire each one by hand.
- Adding data sources without breaking the demo. Each new connector had to leave the Lumen routes unchanged; a regression test compares the Lumen run against a saved baseline after every change.
```

### Accomplishments that we're proud of

```
- The whole flow runs end to end with two people's phones in the loop, and a Playwright test plays it on a production build.
- Every line in the brief cites a source. Code drops any line without one before it is stored, and a database trigger rejects uncited rows as a second guard.
- Buyer lists are compared by hash: the server keeps HMAC-SHA256 hashes and overlap counts, never the raw emails, and won't match lists under 20 buyers.
- The offer check takes a realistic scam offer apart claim by claim, using what insiders said and, for real domains, the public registration date.
- The phone pages take one or two taps, need no account, and work one-handed on a 375 px screen.
```

### What we learned

```
- Source labels keep the demo honest: when no model ran, the strip reads "AI (demo)", and the only way to make it say "Cached" is to run the real model and save its output.
- Cutting the insider's form to one required tap (the rate band) made the demo faster and gave the brief its "ask for" line.
- A separate review agent that scores the product like a judge found gaps I was too close to see, such as the amount leak to the friend in the middle.
```

### What's next

```
- Test Gmail and Calendar against a real Google account, then let matched emails count as evidence on the board (today they show only on /connect).
- Live Stripe mode and other invoice tools (QuickBooks, Wave) as evidence of who was paid and how fast.
- Live Instagram posts in place of the demo data.
- More public facts for the offer check, such as business registries, next to the domain age it checks today.
```

### Built with

```
next.js, react, typescript, tailwindcss, sqlite, better-sqlite3, zod, openrouter, openai-sdk, ollama, floating-ui, qrcode, stripe-api, gmail-api, google-calendar-api, rdap, vitest, playwright, cloudflare-tunnel, claude-code
```

Models, via OpenRouter: `openai/gpt-6.2-sol` (brief, offer check, intro) and `openai/gpt-6-luna` (target, evidence matching, questions). Defaults are in `src/lib/llm/config.ts`. If you switch models in `.env.local` before recording, update this line.

Not in the list on purpose: `react-force-graph-2d` is still in `package.json` but no file in `src/` imports it; the map is hand-drawn SVG (`src/components/board/GraphMap.tsx`). Drizzle is not used.

---

## Submission checklist (from `docs/HackAI_Context.md`)

- [x] Name: Parrha (`src/config/brand.ts`).
- [x] Short description under 200 characters (113).
- [ ] Video: horizontal, 2:00 or less, uploaded (YouTube unlisted, Instagram, LinkedIn or X), link pasted in place of [VIDEO LINK] and in Devpost.
- [ ] Repo https://github.com/shambo2/parrha is public, `README.md` is on the default branch, and the link opens in a private browser window.
- [ ] "Built with" tags entered.
- [ ] No secrets in the repo: `.env.local` is not committed, and `git log -p | grep -i "sk-or-"` returns nothing.
- [x] The demo network is described as invented. No real people, brands or user data are claimed.
- [x] Nothing calls the project a Stan extension or integration (Stan data is a customer export file the creator uploads).
- [ ] Submitted before Sun Dec 6, 4:00 PM ET (target 3:00 PM). Late or incomplete entries are not judged.
