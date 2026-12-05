# Devpost submission draft

Status: draft. Nothing has been submitted. The user submits.

The product name is not final. Replace every `[NAME]` here, in `README.md` and in `src/config/brand.ts` once it is picked (candidates in `docs/launch/naming.md`).

Every claim below was checked against the code on branch `block/4-network-polish` (Dec 5, 2026). If a feature changes before submission, re-check the "What it does" and "Built with" sections.

---

## Project name

[NAME]

## Short description (≤ 200 characters)

> Pick a brand, find creators who've worked with it and the warmest path to them through people you know, then get a negotiation brief where every line cites its source.

(167 characters. Re-count in the Devpost field if you edit it.)

## Video

[VIDEO LINK: YouTube unlisted, ≤ 2:00, horizontal]

## Repository

[REPO LINK: https://github.com/<owner>/<repo>, must be public before submitting]

---

## Inspiration

A creator with 20K followers gets an offer for a paid reel. The email is friendly and the number looks good. She doesn't know what that brand paid the last creator, how long the money took to arrive, whether the agency that wrote to her is the one the brand actually uses, or whether the "refundable starter-kit fee" is normal.

Creators with managers know these answers, because managers see many deals. Small creators have each other, and the knowledge usually exists: someone two hops away has already been paid by that brand. The trouble is that nobody knows who that person is.

The HackAI brief asked for a tool to reach people through those you already know: pick who you want to reach, see who can introduce you, and get things to talk about. I pointed that at a problem where the thing to talk about is money.

## What it does

1. **Pick a target.** Type a brand or agency ("Lumen Skincare") and a goal ("paid reel deal").
2. **Find insiders from evidence.** [NAME] looks for creators in the network with records that tie them to the brand, such as invoices, email threads, partnership posts and past answers. It scores each insider by evidence strength and recency.
3. **Find the warm path.** For each insider it finds the strongest path from you, up to 3 hops, through ties like shared buyers, email contacts, shared communities, phone contacts or meeting in person. The board shows the paths ranked and says why each one was picked.
4. **One-tap ask.** The mutual gets a link on their phone and taps Forward. The insider gets one required question (a rate band) and taps Send. Contact, days to pay and red flags are optional. No sign-up. If a route goes quiet, it reroutes to the next-best insider on its own.
5. **Cited brief.** Answers become talking points, and every line cites an answer or a record. The demo runs on real model output, cached beforehand. For the default one-tap answer the brief says to ask for $1,500–$2,000 for one reel (Lumen paid $1,500 for a standalone reel), to price any stories into the package using the $1,800 invoice for one reel and three stories as a benchmark, to contact Lumen's brand partnerships team directly (cited to a past email thread), and to get net-45 in writing. It flags a conflict: Lumen paid a direct invoice on time at net-60, while Glow Agency took 97 days and paid only after three reminders. Code drops any line without a citation before it is stored; in this run every line had one. It also drafts the intro request through the mutual.
6. **Offer red flags.** Paste the offer you received. It splits the offer into claims and checks each one. In the demo offer two are contradicted: the reply address, on a domain registered 9 days ago that isn't Lumen's official `lumenskincare.example`, and the "$149 refundable starter-kit fee" (Lumen says it never charges creators). The rest, including "official creator partner", the $2,500 rate and net-15, come back unverified. Each claim shows its reason and sources.
7. **Your buyers (optional).** At `/connect` a creator uploads a customer export as CSV. The server hashes each email with HMAC-SHA256 and a secret salt as it reads the file, stores only the hashes, and counts overlaps with other creators' hashed lists. Three or more shared buyers add a tie to the network, and the board shows it live; a later upload that drops below 3 removes it again. The sample list gives "You and Ravi Menon share 15 buyers". The other creators' lists are seeded.

A "what the AI did" strip on the board lists each step (read the brand, matched records, wrote questions, drafted the brief, dropped uncited lines, checked the offer) and labels it as a live model call, cached model output, a demo fixture, or a check done by code.

The demo network is invented: 41 creators, 8 brands and agencies, 25 evidence records and 120 ties. The two judges who join by QR code are real people tapping real buttons. Everything else in the network is seeded.

## How we built it

- **App:** Next.js 16 (App Router) with React 19 and TypeScript in strict mode, styled with Tailwind CSS v4. Pages: a start page, a live board, two phone pages (`/f` for the mutual, `/a` for the insider), a shareable brief, a QR join page, the buyer upload at `/connect` and a presenter `/admin`.
- **Data:** SQLite through better-sqlite3, with versioned migrations and a seed script. Every action is an event in an `events` table. The board folds those events into its state and receives new ones over Server-Sent Events, so a run can be replayed exactly.
- **Deterministic core:** insider scoring, Dijkstra path finding over (person, hop count) with a 3-hop limit, route ranking, rerouting, and the grounding check are pure TypeScript functions with unit tests. The LLM never decides who gets asked or whether a line is shown.
- **AI:** six structured calls through OpenRouter using the OpenAI SDK: read the target, match evidence, write the questions, write the brief, check the offer, draft the intro. Every call has a zod schema, a schema-repair retry, and a cache keyed by a hash of its input. The defaults are `openai/gpt-6.2-sol` for the brief, offer check and intro, and `openai/gpt-6-luna` for the three short calls. `DEMO_MODE` serves the cache and then fixtures, with no network calls, so the demo survives bad venue Wi-Fi. For the demo I warm the cache with real model output beforehand, so every AI step on the board reads "cached"; the fixtures only fill in when no key is set.
- **Grounding, twice:** brief lines are checked against the IDs that belong to this check before they are stored, and a database trigger rejects any row with no citations.
- **Phones:** the judges' phone pages go through a Cloudflare Quick Tunnel. Quick Tunnels don't carry Server-Sent Events, so the board stays on localhost and the phones only poll and post.
- **Tests:** 556 Vitest tests in 58 files, including one that drives the whole demo timeline through the real API routes, plus two Playwright tests on a production build: one plays the full run with two phone contexts, the other uploads the sample buyer list and checks the board gets the new tie with no email address shown.
- **Process:** built solo with Claude Code running a multi-agent setup. An orchestrator plans and delegates to builder agents (backend, graph algorithms, LLM, UI design, frontend, demo ops, launch writing). Each builder hand-off goes through QA, UI review in a real browser, and a security review, and every merge to `main` needs a merge-review verdict and green CI. A product-judge agent scored the app against the brief at the end of each block, and its top gaps set the next block's plan.

## Challenges we ran into

- **Showing that the AI is doing work.** My first full run read well but gave no sign of where a model was involved. I added the "what the AI did" strip, labelled each step with its source (live, cached, demo or code), and made the grounding check visible: the strip says "Every line cited" or how many lines code dropped, and dropped lines show struck through.
- **The insider's one tap.** At first the required question was "Would you work with them again?", which gave the brief nothing to say about money. I made the rate band the only required tap, so one tap from the insider feeds the "ask for" line.
- **Privacy inside the demo.** An early board showed the insider's invoice amount before they had answered, and showed it to the mutual. Amounts now stay hidden until the insider's own answer arrives, the mutual only sees the type and recency of the evidence, and the model's match reasons are scrubbed of amounts and emails.
- **Live updates over a tunnel.** Cloudflare Quick Tunnels returned headers but no events on the SSE stream. I kept the board on localhost and made the phone pages work by polling.
- **Timing a 4-minute live demo.** A stall, a reroute, a late answer and the brief all need to land in order without anyone pressing buttons. They run on timers counted from the moment the check is created, restart-safe, and `/admin` can fire each one by hand if needed.

## Accomplishments that we're proud of

- The whole flow runs end to end with two people's phones in the loop, and a Playwright test proves it on a production build.
- Every line in the brief must cite a source. Code drops any line without one before it is stored, and a database trigger rejects uncited rows as a second guard.
- Buyer lists are compared by hash: the server keeps HMAC-SHA256 hashes and overlap counts, never the raw emails.
- The offer check pulls apart a realistic scam offer claim by claim, using what insiders said.
- The phone pages take one or two taps, need no account, and work one-handed on a 375 px screen.

## What we learned

- Source labels keep the demo from overclaiming: when no model ran, the strip reads "AI (demo):" and each step's card says "Demo", and the only way to make it say "Cached" is to run the real model and save its output.
- Cutting the insider's form to one required tap (the rate band) made the demo faster and gave the brief its "ask for" line.
- A separate review agent that scores the product like a judge found gaps I was too close to see, such as the privacy leak to the mutual.

## What's next

- Gmail metadata (headers only) to find who has emailed a brand's domain. The hashed customer-list (CSV) upload for shared-buyer ties already works at `/connect`.
- A live public-facts check (domain age, business registry) for the offer check, which uses seeded facts today.
- Invoices from Stripe, QuickBooks or Wave as evidence of who was paid and how fast.

## Built with

Tags to enter in the Devpost "Built with" field:

```
next.js
react
typescript
tailwindcss
sqlite
better-sqlite3
zod
openrouter
openai-sdk
react-force-graph-2d
floating-ui
vitest
playwright
cloudflare-tunnel
claude-code
```

Models, via OpenRouter: `openai/gpt-6.2-sol` (quality: brief, offer check, intro) and `openai/gpt-6-luna` (fast: target, evidence matching, questions). Defaults are in `src/lib/llm/config.ts`. If you switch models in `.env.local` before recording, update this line.

---

## Submission checklist (from `docs/HackAI_Context.md`)

- [ ] Name: `[NAME]` replaced everywhere (`src/config/brand.ts`, this file, `README.md`).
- [ ] Short description pasted and under 200 characters.
- [ ] Video: horizontal, 2:00 or less, uploaded (YouTube unlisted, Instagram, LinkedIn or X), link pasted above and in Devpost.
- [ ] GitHub repo is public, `README.md` is on the default branch, and the link works in a private browser window.
- [ ] "Built with" tags entered.
- [ ] No secrets in the repo: `.env.local` is not committed, and `git log -p | grep -i "sk-or-"` returns nothing.
- [ ] The demo network is described as invented. No real people, brands or user data are claimed.
- [ ] Nothing describes the project as a Stan extension or integration.
- [ ] Submitted before Sun Dec 6, 4:00 PM ET (target 3:00 PM). Late or incomplete entries are not judged.
