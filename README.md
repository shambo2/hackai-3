# [NAME]

<!-- The product name is not final. Replace every [NAME] in this file once it is picked.
     In the app, the name lives only in src/config/brand.ts (BRAND.name). -->

**Reach any brand through the creators who've already worked with it.**

Built solo in 40 hours at HackAI 3.0 Toronto (Dec 5–6, 2026).

<!-- TODO screenshot: add docs/screenshots/README-board.png (1920x1080 board at the close of a run), then use:
![The board at the end of a run: network map with lit paths, answer cards, the cited brief and the offer check](docs/screenshots/README-board.png) -->

## The problem

A creator with 20K followers gets a paid reel offer from a skincare brand. They don't know what that brand paid the last creator, how long the money took, who the real contact is, or whether the agency in their inbox is legitimate.
Big creators have managers who know these answers. Small creators have each other, but they rarely know which friend of a friend has already worked with that brand.
[NAME] finds that person and the friend who can get you to them.

## What it does

The HackAI brief asks for four things. Here is how each one looks in the app:

| The brief | In [NAME] |
| --- | --- |
| Pick who you want to reach | Type a brand or agency (for example "Lumen Skincare") and a goal ("paid reel deal"). |
| See who can introduce you | It lists creators with evidence of working with that brand (invoices, email threads, partnership posts, earlier answers) and the warmest path from you to each one, up to 3 hops through people you know. |
| Get things to talk about | Insiders answer with one required tap (a rate band); the rest is optional. Their answers become a talking-points brief, and every line cites who said it or which record it came from. |
| Reach your end goal | You get a drafted intro request through the mutual and suggested terms. If you paste the offer you received, it checks each claim against what insiders said. |

## How it works (60 seconds)

```
 pick a target          "Lumen Skincare", goal "paid reel deal"
      |
      v
 insiders from evidence  creators whose invoices, emails or posts tie them to the brand
      |                  (score = evidence strength x recency)
      v
 warm path               strongest path from you to each insider, <= 3 hops
      |                  ranked insider x path, "why this path" shown
      v
 one-tap ask             the mutual taps Forward on their phone,
      |                  the insider taps a rate band and Send.
      |                  A route that goes quiet reroutes to the next-best insider.
      v
 cited brief             "Ask for $1,800" [invoice] [answer]
      |                  code drops any line with no source
      v
 offer red flags         paste the offer: each claim is marked contradicted,
                         consistent or unverified, with its source
```

In the demo run, three insiders are found for Lumen Skincare. Judge A (the mutual) forwards the ask, and Judge B (the insider) taps "$1,500-$2,000" and Send. One background route stalls and reroutes to another creator, and a seeded insider reports that Glow Agency paid her 97 days late. With the warmed cache (real model output), the brief says to ask for $1,500–$2,000 for one paid reel, get net-45 in writing, and pitch Lumen's brand partnerships team directly (cited to an email thread). It flags the conflict: Lumen paid a direct invoice in 58 days under net-60, while Glow Agency took 97 days and three reminders. The opener names Judge A. Every line is cited, so nothing is dropped. A pasted offer with a $149 "starter-kit fee" and net-15 terms splits into 8 claims; those two come back contradicted and the rest unverified.

The board updates live over Server-Sent Events. The two phone pages (`/f` for the mutual, `/a` for the insider) work one-handed at 375 px and need no sign-up: judges scan a QR code and tap.

## AI calls and deterministic code

The model does language work. Anything that decides who gets asked, in what order, or whether a line may be shown is plain TypeScript with unit tests.

**Six LLM calls** (`src/lib/llm`), each with a zod schema on the output:

1. **Read the target.** Turns the typed name into a brand or agency, a domain and a category.
2. **Match evidence.** Decides which records count as evidence for the brand when the names don't match exactly (for example, emails with Glow Agency count for Lumen because Glow runs Lumen's creator deals) and gives a reason for each match.
3. **Write the questions.** Tailors the insider's questions to this brand and goal so one tap answers them.
4. **Write the brief.** Turns several answers, some of them conflicting, into talking points, things to avoid, and an opener that names the mutual.
5. **Check the offer.** Splits a pasted offer into separate claims and tests each one against insider answers and seeded public facts.
6. **Draft the intro.** Writes the intro request that goes through the mutual.

**Deterministic code** (`src/lib/graph`, `src/lib/server`):

- Insider scoring: evidence strength x recency, with a weight per evidence type.
- Path finding: Dijkstra over (person, hop count), at most 3 hops, weighted by tie strength.
- Route ranking and rerouting when a route stalls or an insider answers "not sure".
- Grounding: every brief line must cite an answer or evidence ID that belongs to this check. A line without one is dropped before it is stored, and a database trigger rejects uncited rows as a second guard.
- Offer claims keep only citations that exist; a claim left with none becomes "unverified".
- Shared buyers: email hashing, overlap counts and the tie weight for the CSV upload (see below).

The board has a "what the AI did" strip that lists each step and its source: **Live** (a model call just now), **Cached** (real model output saved earlier), **Demo** (a fixture, no model), or **Checked by code**.

Every LLM call is cached by a hash of its input. In `DEMO_MODE` the app never calls the network: it serves the cache first, then fixtures in `src/lib/llm/demo-fixtures/`. `.\scripts\demo\warm.ps1` fills the cache with real model output before a demo, so every AI step reads Cached. The fixtures are the no-key fallback; the brief fixture plants one unsourced line so the grounding check has something to drop. An optional local Ollama endpoint can act as a fallback when OpenRouter fails.

## Your buyers (CSV upload)

`/connect` shows where a creator's network can come from. Upload a customer export as CSV ("Add your buyers (CSV)"), or tap **Use sample list**. The file goes to the app's server, which hashes each email with HMAC-SHA256 and a secret salt (`EMAIL_HASH_SALT`) while it parses the file. Only the hashes are stored, and the raw emails are never stored, logged or returned. The server then counts how many of your hashed buyers each other creator also has. At 3 or more shared buyers it adds a `shared_buyers` tie to your network, weighted by the count, and the board shows the new tie live. With the sample list the page reads "You and Ravi Menon share 15 buyers". The other creators' buyer lists are seeded, like the rest of the network.

Limits: 1 MB and 5,000 rows per file. A new list replaces the last one; if a connection that an earlier upload added drops below 3 shared buyers, it is removed from the network and the board. Seeded ties stay. The page tells the user: "Emails are hashed as they arrive. Only the counts are shown." Without `EMAIL_HASH_SALT` (16+ characters) the page says it isn't set up.

## Privacy and data

- **The demo network is invented.** 41 creators, 8 brands and agencies, 25 evidence records and 120 ties, all made up. Handles end in `.demo` and emails use `.example` domains. No real people, brands or user data are in this repo.
- **Amounts stay hidden until the insider answers.** Before then, the board's evidence chips show only the type, brand and recency ("Invoice to Lumen Skincare, 6w"). The mutual's page says why the insider was picked ("sent Lumen Skincare an invoice 40 days ago") and never shows an amount. The model's match reasons are scrubbed of amounts, emails and payment terms.
- **Buyer emails are hashed on the server.** See "Your buyers" above: only HMAC-SHA256 hashes are stored, and only overlap counts are shown. Open `/connect` on `localhost`, not through the tunnel.
- **Grounding.** The brief shows only lines that cite a source, and each citation opens the answer or record it points to.
- **Links and secrets.** Phone links carry 144-bit random tokens. Presenter actions need a signed session cookie unlocked with `ADMIN_SECRET`. API keys live only in `.env.local`, which is gitignored and never logged.

## Run it locally

Requires Node.js 24 or newer. Commands below work in PowerShell or bash.

```bash
npm install
cp .env.example .env.local     # PowerShell: Copy-Item .env.example .env.local
```

Edit `.env.local`:

| Variable | Needed for |
| --- | --- |
| `ADMIN_SECRET` | Required. Any long random string; you type it once at `/admin`. |
| `EMAIL_HASH_SALT` | Needed for `/connect`. A random string of 16+ characters. Changing it drops stored buyer hashes. |
| `DEMO_MODE=true` | Run with no API key: cached output first, then built-in fixtures, no network calls. |
| `OPENROUTER_API_KEY` | Live model calls (when `DEMO_MODE` is false). |
| `OPENROUTER_MODEL`, `OPENROUTER_MODEL_FAST` | Optional. Defaults: `openai/gpt-6.2-sol` (brief, offer, intro) and `openai/gpt-6-luna` (target, evidence, questions). |

Then:

```bash
npm run seed    # reset and seed the SQLite database (data/app.db)
npm run dev     # http://localhost:3000
```

1. Open `http://localhost:3000/admin` and enter `ADMIN_SECRET`. This unlocks the presenter actions in that browser.
2. Open `http://localhost:3000/`, type `Lumen Skincare`, keep the goal "paid reel deal", and click **Find insiders**.
3. In two other windows (or two phones on the same network), open `/join?slot=a` (the mutual) and `/join?slot=b` (the insider) and tap to join. Do this before step 2 so the phones receive the ask.
4. Judge A taps Forward. Judge B taps a rate band, then Send. Contact, days to pay and red flags are optional, under "Add details". The stall, reroute, late answer and brief follow on timers, and `/admin` can fire each one by hand.

To warm the cache with real model output (needs `OPENROUTER_API_KEY`): `npm run demo:warm`.

### Demo setup (Windows)

`npm run demo:start` seeds, builds, starts `next start` on port 3000, opens a Cloudflare Quick Tunnel for the judges' phones, and writes QR codes to `data/demo/qr/`. Flags pass through after `--`, for example `npm run demo:start -- -DemoMode on -Tunnel lan`. `npm run demo:health` checks every route and the live stream, and `npm run demo:stop` shuts it down.

Quick Tunnels don't carry Server-Sent Events, so the board and `/admin` stay on `http://localhost:3000`. Only the phone pages go through the tunnel. The full checklist is in [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md).

## Tests

```bash
npm test            # Vitest: 556 tests in 58 files
npm run e2e         # Playwright: the whole demo plus the CSV upload, on a production build in DEMO_MODE
npm run typecheck
npm run lint
```

The unit tests cover scoring, path finding, ranking, rerouting, grounding, the LLM layer (schemas, cache, DEMO_MODE), the event reducer, CSV parsing and buyer hashing, and the API routes. One of them drives the full demo timeline through the real route handlers. The first Playwright test builds the app, seeds a fresh database, and plays the run end to end in two phone contexts and one board: unlock, check, forward, answer, stall and reroute, late answer, brief, offer flags. A second Playwright test uploads the sample buyer list at `/connect`, checks that the open board receives the new tie without a reload, and checks that no email address appears on either page.

## Architecture

```
src/
  app/                 Next.js App Router
    page.tsx           start page (brand + goal)
    check/[id]/        live board: map, routes, answers, brief, offer check
    f/[token]/         mutual's phone page (one tap: Forward)
    a/[token]/         insider's phone page (one required tap: rate band)
    brief/[id]/        shareable brief with sources
    join/              judge join by QR
    connect/           buyer CSV upload (hashed shared-buyer ties)
    admin/             presenter controls: reset, replay, stall, trigger answer, DEMO_MODE
    api/               route handlers (zod-validated) + SSE stream
  components/          board, phone, brief, home, admin, ui (design system)
  config/brand.ts      product name, tagline and description (single source)
  lib/
    graph/             scoring, Dijkstra paths, ranking, rerouting, grounding (pure functions)
    llm/               OpenRouter client, prompts, zod schemas, cache, DEMO_MODE fixtures, warmer
    db/                SQLite schema, migrations, seed data, queries
    server/            services behind the API routes, demo scheduler, sessions, limits
    events/            event bus and SSE
    api/               shared request/response/event contracts and the board reducer
    client/            browser-side SSE client, formatting, state
scripts/
  seed.ts              reset + seed
  demo/                start/stop, tunnel, QR, health, warm, golden run, rehearsal timer
e2e/                   Playwright test
docs/                  PRD, build plan, decisions, design, runbook
```

Every event (insider found, route forwarded, stalled, answered, brief item) is stored in an `events` table and streamed to the board. A run can be replayed from that log, and `/admin` can save a known-good run and replay it.

## Built with

- Next.js 16 (App Router), React 19, TypeScript (strict)
- Tailwind CSS v4
- SQLite via better-sqlite3
- zod
- OpenRouter through the OpenAI SDK: `openai/gpt-6.2-sol` for quality (brief, offer check, intro) and `openai/gpt-6-luna` for fast calls (target, evidence matching, questions)
- react-force-graph-2d (network map)
- Floating UI (citation popovers)
- Vitest and Playwright
- Cloudflare Tunnel (judges' phones)
- Claude Code with a multi-agent setup: an orchestrator, builder agents (backend, graph algorithms, LLM, UI design, frontend, demo ops, launch writing) and review agents (QA, UI review, security, product judge, merge review, oversight). Agent definitions are in `.claude/agents/`.

## Not built yet

Next: Gmail metadata, invoice imports, and a live public-facts web search. Today the network, the evidence and the public facts are seeded; the CSV upload at `/connect` adds shared-buyer ties to that seeded network.

## License

MIT. See [LICENSE](LICENSE).
