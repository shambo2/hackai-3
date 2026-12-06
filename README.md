<div align="center">
  <img src="./docs/images/header.png" alt="Parrha: reach any brand through the creators who've already worked with it" width="100%"/>

  [![Next.js](https://img.shields.io/badge/Next.js-16-000000)](https://nextjs.org/)
  [![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6)](https://www.typescriptlang.org/)
  [![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57)](https://github.com/WiseLibs/better-sqlite3)
  [![OpenRouter](https://img.shields.io/badge/OpenRouter-OpenAI_SDK-6566F1)](https://openrouter.ai/)
  [![Models](https://img.shields.io/badge/models-gpt--6.2--sol_%2F_gpt--6--luna-412991)](https://openrouter.ai/)
  [![Playwright](https://img.shields.io/badge/Playwright-e2e-2EAD33)](https://playwright.dev/)

  Built at HackAI 3.0, Toronto · Brief: reach people through those you already know · [Quick Start](#-quick-start) · [How it works](#-how-it-works)
</div>

---

## 🧭 Overview

**Parrha finds the creators who have already worked with a brand, the warmest path to each of them through people you know, and turns their one-tap answers into a negotiation brief where every line cites its source.**

> *A creator with 20K followers gets a paid reel offer from Lumen Skincare. Parrha finds three creators with invoices, emails or posts tying them to Lumen, and a path to each through friends. One judge in the room forwards the ask from a phone; another taps "$1,500-$2,000" and Send. One route goes quiet and reroutes on its own, and a late answer says the agency paid 97 days late. The brief says what to ask for, who to contact and what to watch for, each line cited. The offer she pasted comes back with two claims contradicted: a reply domain registered 9 days ago that isn't Lumen's, and a $149 starter-kit fee.*

Big creators have managers who know what a brand pays, how slowly it pays and which agency is real. Small creators have each other, but they rarely know which friend of a friend has already been paid by that brand. Parrha finds that person and the friend who can get you to them.

### Why it's different

- **Cited, and grounded by code.** Every brief line must cite an answer or a record from this check. Code drops any line without one before it is stored, and a database trigger rejects uncited rows as a second guard.
- **Insiders come from records.** An insider is a creator with an invoice, an email thread, a partnership post or an earlier answer tied to the brand, scored by evidence strength and recency.
- **Private until they answer.** Before an insider answers, the board and the mutual see only the type and age of the evidence ("Invoice to Lumen Skincare, 6w"), never an amount.
- **The AI shows its work.** A "what the AI did" strip lists each model step ("Read the brand → Matched N records → …"), and each step's card says whether it came from a live call, cached model output, a demo fixture or a check done by code.
- **Works for brands with no reviews.** The evidence is what creators in your network already hold, so a brand with no public reviews can still be checked.

<div align="center">
  <img src="./docs/images/board-live.png" alt="The live board for Lumen Skincare: a route map from You through Judge A to Judge B lit in orange, two routes still pending, and Judge B's answer of $1,500-$2,000" width="900"/>
  <br/><sub>The board mid-run: Judge A forwarded, Judge B answered "$1,500-$2,000", two routes still waiting.</sub>
</div>

> Screenshots are from the current `main` in `DEMO_MODE` with the built-in fixtures, so the AI strip reads "AI (demo)" and the brief wording differs from the cached model output quoted below. All names on screen are invented seed data; the two judges left their names blank.

---

## 🎬 The demo, in one story

The demo network is invented: 41 creators, 8 brands and agencies, 25 evidence records and 120 ties, plus a separate manager network (3 talent managers, 11 creators) that has no ties into the brand one. The two judges who join by QR code are real people tapping real buttons. The brief and offer wording below is real model output, cached before the demo.

| # | What happens | How |
|---|---|---|
| 0 | On `/connect`, tap **Use sample file** in the LinkedIn card. It reads "You know 3 people at brands in the network", Lumen Skincare first, with a **sample file** chip. | An invented export in LinkedIn's real Connections.csv layout. Company names are matched to brands by code. |
| 1 | Type `Lumen Skincare`, keep the goal "paid reel deal", click **Find insiders**. | The model reads the name as a brand with a domain and its agency, Glow Agency. |
| 2 | The board shows "3 insiders, 3 warm paths", with evidence chips and a route map that runs left to right, from You through the friend in the middle to the insider and the brand. | The model matches records to the brand with a reason each; code scores insiders and runs Dijkstra, at most 3 hops. |
| 3 | Judge A, the mutual, taps **Forward** on a phone. The route lights up. | One screen, one button, no sign-up. The phones poll over a Cloudflare Tunnel. |
| 4 | Judge B, the insider, taps **$1,500-$2,000** and **Send**. The answer card shows the band. | One required tap; contact, days to pay and red flags stay optional under "Add details". |
| 5 | A background route goes quiet. It turns Stalled, then moves to the next-best insider. | Deterministic reroute on a timer, counted from the moment the check is created. |
| 6 | A seeded insider answers late: Glow Agency paid her 97 days late. | A timed answer, also triggerable from `/admin`. |
| 7 | The brief arrives line by line: "Ask for $1,500–$2,000 for one reel…" · a stories line that uses the $1,800 Lumen invoice for one reel and three stories as a benchmark · "Contact Lumen's brand partnerships team directly…" · "Ask for net-45 in writing…" · "Watch for different payment outcomes: Lumen paid a direct invoice on time at net-60, while Glow Agency took 97 days and paid only after three reminders." | The model writes from the answers and records; code checks every citation. The strip reads "Every line cited". |
| 8 | Paste the offer. Each claim is checked; two come back contradicted: the reply domain (registered 9 days ago, not `lumenskincare.example`) and the $149 starter-kit fee (Lumen says it never charges creators). The rest, including $2,500 and net-15, are unverified. | The model splits the offer into claims; code keeps only citations that exist, and a claim left with none becomes "unverified". |

---

## 🚀 Features

### 🔎 Find who can introduce you

| Feature | Description |
|---|---|
| **Pick a target** | A brand or agency plus a goal. That is the whole form. A Brand / Manager switch above it checks a talent manager instead. |
| **Insiders from evidence** | Invoices, email threads, partnership posts and earlier answers, weighted by type and recency |
| **Warm paths** | Strongest path from you to each insider, up to 3 hops, through shared buyers, email contacts, shared communities, phone contacts or meeting in person. The map draws one lane per route, so lines never cross. |
| **Route map** | Drawn like the logo: answered routes are solid orange, a forwarded route is the only line that glows (orange, with moving dots), pending routes are a faint warm grey, a stalled route turns grey and dashed, and a rerouted one is a thin dotted line. You is a white dot and the brand an orange one. A legend under the map names each kind of line. |
| **Why this path** | Each route says why it was picked, ranked across insider and path |

<div align="center">
  <img src="./docs/images/start.png" alt="Start page: a Brand / Manager switch, the brand field filled with Lumen Skincare, the goal 'paid reel deal' and a Find insiders button" width="800"/>
  <br/><sub>The start page: a brand and a goal.</sub>
</div>

### 📱 One-tap phones

| Feature | Description |
|---|---|
| **The mutual** (`/f`) | One button: Forward |
| **The insider** (`/a`) | One required question, a rate band, then Send. The rest is optional. |
| **Join by QR** (`/join`) | No account. A first name is optional (blank becomes "Judge A" or "Judge B"), and the drafted intro greets the mutual by first name. |
| **Reroute** | A route that goes quiet moves to the next-best insider on its own |

<div align="center">
  <img src="./docs/images/phones.png" alt="Three phone screens at 375 px: the join page with an optional first name and I'm in, the mutual's page with Forward to Judge B, and the insider's page with $1,500-$2,000 picked and Send" width="800"/>
  <br/><sub>Join, Forward, answer: one tap each on a 375 px phone.</sub>
</div>

### 🧾 The cited brief

| Feature | Description |
|---|---|
| **Talking points** | What to ask for, who to contact, which terms to get in writing and what to watch for |
| **Citations** | Each line's mark opens the answer or record it points to |
| **Grounding** | Code drops any line without a valid citation; the strip says "Every line cited" or how many lines it dropped |
| **Intro request** | A drafted request that goes through the mutual |
| **Share** | A read-only brief page at `/brief/[id]` |

<div align="center">
  <img src="./docs/images/board-brief.png" alt="The board when the brief is ready: five talking points with numbered sources, and the AI strip ending in 'Dropped 1 line with no source'" width="900"/>
  <br/><sub>The brief on the board. Every line carries numbered sources; the strip shows the one line code dropped.</sub>
  <br/><br/>
  <img src="./docs/images/brief.png" alt="The shared brief page: 'What to know before you pitch Lumen Skincare', with Copy link, Print and cited talking points" width="800"/>
  <br/><sub>The read-only brief at <code>/brief/[id]</code>.</sub>
</div>

### 🚩 Offer check

| Feature | Description |
|---|---|
| **Claim by claim** | Paste the offer; each claim is marked contradicted, consistent or unverified, with a reason and sources |
| **Sources** | Insider answers and seeded public facts (for example, Lumen says it never charges creators a fee) |
| **Domain age** | A real domain in the offer (an email address or a link) gets its registration date from public RDAP. Under 90 days is marked contradicted; older is shown as a plain fact. Code does this, not the model. Seed `.example` domains are never looked up, so the Lumen offer's 9-day-old domain is seed data. |
| **No overclaiming** | A claim whose citations don't exist becomes "unverified" |

<div align="center">
  <img src="./docs/images/board-close.png" alt="The board at the close: the brief folded into a compact card above the offer check, with the sender domain and the upfront fee marked Contradicted and four claims Unverified" width="900"/>
  <br/><sub>The close: the brief stays on screen above the offer check. Two claims contradicted, four unverified.</sub>
</div>

### 🧑‍💼 Managers

| Feature | Description |
|---|---|
| **Check a manager** | Switch to **Manager**, type `Starpath Talent Group`, tap **Ask their clients**. The same insider, path and brief flow runs on the manager's past clients. |
| **Cited excerpts** | Manager citations quote an excerpt of the client's answer or contract. Contract terms stay hidden until that client answers on the check. |
| **Find a manager** (`/managers`) | Ranks the 3 seeded managers by who signed creators like you and what their clients reported (cut, deals, red flags). Brightline is the pick, reached through You → Tamsin Reid → Leah Ferreira, with a drafted referral note; Starpath is flagged for the problems its clients reported. |

<div align="center">
  <img src="./docs/images/managers.png" alt="Find a manager: Brightline Creator Management as best fit with a 17% average cut, the way in You to Tamsin Reid to Leah Ferreira, a drafted intro, and Starpath Talent Group flagged for reported problems" width="900"/>
  <br/><sub><code>/managers</code>: the pick, the way in, and the drafted referral note.</sub>
</div>

### 🔌 Where your network comes from (`/connect`)

Open it from **Where does your network come from?** on the start page. Every source is optional; the app works with none of them. Only the buyer list changes the board; the other cards show what they found and stay out of scoring, paths and the brief.

| Source | What it does |
|---|---|
| **Your buyers** (CSV) | "Add your buyers (CSV)" or **Use sample list**. Up to 1 MB and 5,000 rows. 3 or more shared buyers add a tie, weighted by the count, and the open board shows it live; a later upload below 3 removes it. The sample list gives "You and Ravi Menon share 15 buyers". The other creators' buyer lists are seeded. |
| **LinkedIn connections** | Upload LinkedIn's Connections.csv export, or **Use sample file** (invented people, labelled **sample file**). Matches each contact's company to the network's brands: "You know 3 people at brands in the network", Lumen Skincare first. Keeps first name and last initial ("Dana K.") and position only; email and profile URL columns are never read. |
| **Instagram** | A card labelled **demo data** that counts the seeded posts: "6 posts in the network tag a brand. 2 marked as paid, 2 gifted." Not a live account. |
| **Invoices from Stripe** | Test mode only (`sk_test_` or `rk_test_` key). Reads up to 300 invoices and keeps, per brand, who paid and how late. Unmatched invoices are a count; no amount, customer name or invoice id is stored. Hidden without a test key. |
| **Gmail and Calendar** | Google sign-in (OAuth with PKCE), headers only: who you emailed in your 500 newest messages and who you met in the last 12 months. Subjects, bodies and event titles never reach the server, and the token is revoked after one import. Hidden without a Google OAuth client. |
| **Buyers from Stan** | One optional store export among several: any customer CSV with an Email column works the same way (Shopify or Gumroad too). The sample file gives "You share 4 buyers with Noor H.", one of the Lumen insiders. Display only: it writes no tie. |

<div align="center">
  <img src="./docs/images/connect.png" alt="The connect page after Use sample list: 1 new connection, 'You and Ravi Menon share 15 buyers' marked new, and a See it on the board button" width="800"/>
  <br/><sub><code>/connect</code> after <b>Use sample list</b>: one new shared-buyers tie, shown on the open board.</sub>
</div>

---

## ⚙️ How it works

```
target ──▶ evidence ──▶ scoring ──▶ paths ──▶ routes ──▶ answers ──▶ brief ──▶ grounding ──▶ board
 (LLM:      (LLM:        (code:      (code:     (code:     (phones:    (LLM:      (code: drop
 read the   match        strength    Dijkstra,  rank,      one tap)    talking    uncited lines,
 name)      records)     x recency)  <=3 hops)  reroute)               points)    DB trigger)
                                                                          │
                                                   offer text ──▶ (LLM: split claims) ──▶ (code: keep real citations)
```

- **Deterministic code** (`src/lib/graph`, `src/lib/server`, `src/lib/sources`): insider scoring, path finding over (person, hop count), route ranking, rerouting, grounding, offer citation checks, the domain-age lookup, manager ranking, and every `/connect` match (buyer hashes and tie weights, LinkedIn companies, email domains, Stripe customers). The graph code is pure functions with unit tests.
- **Six LLM calls** (`src/lib/llm`): read the target, match evidence, write the questions, write the brief, check the offer, draft the intro. Manager checks use their own brief, offer and intro prompts, so brand cache keys never change. Each call has a zod schema and a schema-repair retry. `openai/gpt-6.2-sol` handles the brief, offer check and intro; `openai/gpt-6-luna` handles the three short calls.
- **Cache.** Every LLM call is cached by a hash of its input. `npm run demo:warm` fills the cache with real model output before a demo (31 calls: 12 Lumen, 19 managers), so every AI step reads Cached.
- **`DEMO_MODE`.** No network calls: the cache first, then fixtures in `src/lib/llm/demo-fixtures/`. The fixtures are the no-key fallback; the brief fixture plants one unsourced line so the grounding check has something to drop.
- **Redaction.** Amounts and days to pay stay hidden until that insider answers on this check. The mutual sees only the type and age of the evidence, and the model's match reasons are scrubbed of amounts, emails and payment terms.
- **Privacy.** Buyer emails are hashed with HMAC-SHA256 and a secret salt (`EMAIL_HASH_SALT`) as the file is parsed; raw emails are never stored, logged or returned. A creator is named only at 3 or more shared buyers, and a list with fewer than 20 emails gets no matches. People from LinkedIn and Stan appear as a first name and last initial. Every `/connect` route works only for the presenter (unlocked at `/admin`).
- **Live updates.** Every action is an event in an `events` table, streamed to the board over Server-Sent Events, so a run can be replayed exactly. Quick Tunnels don't carry SSE, so the board stays on localhost and only the phone pages go through the tunnel.

---

## 🛠️ Tech Stack

**App**

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Floating UI](https://img.shields.io/badge/Floating_UI-FF6B6B?style=for-the-badge)

**Data**

![SQLite](https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![better-sqlite3](https://img.shields.io/badge/better--sqlite3-003B57?style=for-the-badge)
![SSE](https://img.shields.io/badge/Server--Sent_Events-333333?style=for-the-badge)

**Optional sources**

![Stripe](https://img.shields.io/badge/Stripe_(test_mode)-635BFF?style=for-the-badge&logo=stripe&logoColor=white)
![Google](https://img.shields.io/badge/Gmail_%2B_Calendar_API-4285F4?style=for-the-badge&logo=google&logoColor=white)
![RDAP](https://img.shields.io/badge/RDAP-333333?style=for-the-badge)

**AI**

![OpenRouter](https://img.shields.io/badge/OpenRouter-6566F1?style=for-the-badge)
![OpenAI SDK](https://img.shields.io/badge/OpenAI_SDK-412991?style=for-the-badge&logo=openai&logoColor=white)
![gpt-6.2-sol](https://img.shields.io/badge/gpt--6.2--sol-412991?style=for-the-badge)
![gpt-6-luna](https://img.shields.io/badge/gpt--6--luna-412991?style=for-the-badge)
![zod](https://img.shields.io/badge/zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white)

**Testing and demo**

![Vitest](https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)
![Cloudflare Tunnel](https://img.shields.io/badge/Cloudflare_Tunnel-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)

---

## ⚡ Quick Start

Requires Node.js 24 or newer.

```bash
npm install
cp .env.example .env.local     # PowerShell: Copy-Item .env.example .env.local
```

Fill in `.env.local`:

```bash
ADMIN_SECRET=...            # required; any long random string, typed once at /admin
EMAIL_HASH_SALT=...         # for /connect; 16+ characters. Changing it drops stored buyer hashes
DEMO_MODE=true              # no API key needed: cache first, then built-in fixtures, no network calls
OPENROUTER_API_KEY=...      # live model calls (DEMO_MODE=false) and warming the cache
# OPENROUTER_MODEL / OPENROUTER_MODEL_FAST: optional; default openai/gpt-6.2-sol and openai/gpt-6-luna
# Optional /connect sources (each card is hidden when its keys are unset):
# STRIPE_SECRET_KEY=sk_test_...           test key only; npm run stripe:testdata makes sample invoices
# GOOGLE_CLIENT_ID= / GOOGLE_CLIENT_SECRET= OAuth web client for Gmail and Calendar
# DOMAIN_LOOKUP=off                       skips the offer check's RDAP lookup
```

```bash
npm run seed    # reset and seed the SQLite database (data/app.db)
npm run dev     # http://localhost:3000
```

1. Open `http://localhost:3000/admin` and enter `ADMIN_SECRET` to unlock the presenter actions in that browser.
2. In two other windows (or two phones on the same network), open `/join?slot=a` (the mutual) and `/join?slot=b` (the insider) and tap to join.
3. Open `http://localhost:3000/`, type `Lumen Skincare`, keep the goal and click **Find insiders**.
4. Judge A taps Forward. Judge B taps a rate band, then Send. The stall, reroute, late answer and brief follow on timers; `/admin` can fire each one by hand.

Demo setup on Windows (PowerShell):

```powershell
npm run demo:warm      # fill the cache with real model output (needs OPENROUTER_API_KEY)
npm run demo:start     # seed, build, next start on :3000, Cloudflare Quick Tunnel, QR codes in data/demo/qr/
npm run demo:health    # check every route and the live stream
npm run demo:stop
```

Flags pass through after `--`, for example `npm run demo:start -- -DemoMode on -Tunnel lan`. The board, `/admin` and `/connect` stay on `http://localhost:3000`; only the phone pages go through the tunnel. The full checklist is in [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md).

Tests:

```bash
npm test            # Vitest: over 1,100 tests in 118 files
npm run e2e         # Playwright, on a production build in DEMO_MODE
npm run typecheck
npm run lint
```

The unit tests cover scoring, path finding, ranking, rerouting, grounding, the LLM layer (schemas, cache, `DEMO_MODE`), the event reducer, CSV parsing and buyer hashing, the `/connect` sources, the domain lookup (with a mocked network) and the API routes; one drives the full demo timeline through the real route handlers, and one compares the Lumen board with a saved baseline after the manager seed, a Gmail import and a Stan import. The Playwright tests play the whole run with two phone contexts and a board, cover the join page, the `/connect` cards and both manager pages, and check that the open board gets a new buyer tie without a reload and that no email address appears on either page.

---

## 📁 Project Structure

```
src/
  app/                 Next.js App Router
    page.tsx           start page (brand + goal)
    check/[id]/        live board: map, routes, answers, brief, offer check
    f/[token]/         mutual's phone page (one tap: Forward)
    a/[token]/         insider's phone page (one required tap: rate band)
    brief/[id]/        shareable brief with sources
    join/              judge join by QR
    connect/           where your network comes from: buyers, LinkedIn, Instagram, Stripe, Gmail, Stan
    managers/          find a manager through a referral
    admin/             presenter controls: reset, replay, stall, trigger answer, DEMO_MODE
    api/               route handlers (zod-validated) + SSE stream
  components/          board, phone, brief, home, connect, managers, admin, ui (design system)
  config/brand.ts      product name, tagline and description (single source)
  lib/
    graph/             scoring, Dijkstra paths, ranking, rerouting, grounding (pure functions)
    llm/               OpenRouter client, prompts, zod schemas, cache, DEMO_MODE fixtures, warmer
    db/                SQLite schema, migrations, seed data, buyer hashes, queries
    server/            services behind the API routes, demo scheduler, sessions, limits
    events/            event bus and SSE
    api/               shared request/response/event contracts and the board reducer
    client/            browser-side SSE client, formatting, state
    sources/           Gmail/Calendar and Stripe readers (headers and counts only)
public/samples/        invented LinkedIn and Stan sample files
scripts/
  seed.ts              reset + seed
  demo/                start/stop, tunnel, QR, health, warm, golden run, rehearsal
e2e/                   Playwright tests
docs/                  PRD, build plan, decisions, design, runbook
```

Design notes: [`docs/Witness_PRD.md`](docs/Witness_PRD.md) (features and the 4-minute demo), [`docs/DECISIONS.md`](docs/DECISIONS.md) and [`docs/DEMO_RUNBOOK.md`](docs/DEMO_RUNBOOK.md).

---

## 🤖 AI Usage

- **Building it:** built solo with Claude Code running a multi-agent setup. An orchestrator plans and hands work to builder agents (backend, graph algorithms, LLM, UI design, frontend, demo ops, launch writing). Each hand-off goes through QA, a UI review in a real browser and a security review, and every merge to `main` needs a merge-review verdict and green CI. A product-judge agent scored the app against the brief at the end of each block. Agent definitions are in `.claude/agents/`.
- **Inside the app:** six model calls do language work: read the target, match records to the brand with a reason, write the insider's questions, write the brief, split an offer into claims, draft the intro. Manager checks have their own versions of the brief, offer check and intro.
- **What the model never decides:** who gets asked, in what order, which path is used, or whether a line or citation is shown. Scores, paths, reroutes and grounding are plain TypeScript.

## ⚠️ Status

Built in about 40 hours. The network, the evidence and the public facts are seeded and fictional: handles end in `.demo`, emails use `.example` domains, and no real people, brands or user data are in this repo. Real data can come in through `/connect` (buyer CSV, LinkedIn and Stan exports, Stripe in test mode, Gmail and Calendar headers) and through the offer check's domain lookup; the sample files and the Instagram card are labelled as sample or demo data. Not built yet: feeding LinkedIn, Gmail and Stripe matches into insider scoring, live Instagram sign-in, and a public-facts web search for the offer check.

## 🎨 Brand

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./public/brand/mark-dark.svg"/>
  <img src="./public/brand/mark-light.svg" alt="The Parrha Bridge mark: an arc from a white dot to an orange dot" width="96"/>
</picture>

The Bridge mark joins you and the brand with one arc; the half already walked is lit orange. Files: [`public/brand/`](public/brand/) (`mark-dark.svg` for dark backgrounds, `mark-light.svg` for light ones, `icon-512.png`). The product name lives only in [`src/config/brand.ts`](src/config/brand.ts).

## 👥 Team

Built at HackAI 3.0 (Toronto, 2026-12-05/06) by [Ali Shamsi](https://github.com/shambo2).

## 📄 License

MIT. See [LICENSE](LICENSE).
