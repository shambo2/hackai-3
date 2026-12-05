# Witness — Build Plan

Hacking started Sat Dec 5, 12:00 AM. Submission deadline **Sun Dec 6, 4:00 PM ET** (aim 3:00 PM). Room judging 4:30–6:00 PM (4-minute demos); finalists 6:30–7:30 PM.

## Stack

- **App:** Next.js (App Router, TypeScript) + Tailwind.
- **DB:** SQLite (better-sqlite3 or Drizzle). Local, fast, no Wi-Fi dependency.
- **Live updates:** server-sent events (SSE) from an in-process event bus; every event also written to an `events` table (replay).
- **Graph view:** react-force-graph-2d (or d3-force).
- **LLM:** OpenRouter (key from the Discord `/credits` command) through the OpenAI SDK with `baseURL: https://openrouter.ai/api/v1`; zod schemas for structured output. Cache responses by input hash.
- **Phones:** judges open mobile web pages via QR links. No SMS dependency.
- **Hosting for the demo:** run on the laptop; expose with Cloudflare Tunnel (`cloudflared`) so judges' phones can reach it. Fallback: phone hotspot on the same network.
- **Secrets:** `.env.local` with `OPENROUTER_API_KEY`; `.env*` in `.gitignore` before the first commit. Public repo.

## Data model

```
creators(id, name, handle, niche, followers, city, is_judge, token)
brands(id, name, domain, kind['brand'|'agency'], parent_brand_id)
evidence(id, creator_id, brand_id, type['email'|'invoice'|'post'|'answer'],
         detail, first_at, last_at, amount_usd, days_to_pay, weight)
ties(id, a_id, b_id, type['shared_buyers'|'email'|'community'|'contact'|'met'],
     weight 0..1, detail)            -- undirected
checks(id, requester_id, brand_id, goal, offer_text, status, created_at)
routes(id, check_id, insider_id, path_json, score, status['pending'|'forwarded'|'answered'|'stalled'|'rerouted'], token_mutual, token_insider, deadline_at)
answers(id, route_id, rate_range, days_to_pay, contact, again['yes'|'no'|'unsure'], red_flags, note, created_at)
brief_items(id, check_id, kind['ask_for'|'avoid'|'contact'|'opener'|'red_flag'], text, citations_json)
events(id, check_id, ts, type, payload_json)
```

## Algorithms (deterministic)

- **Insider score** = Σ evidence weight × recency decay (half-life ~180 days); invoices > email > posts > answers for "pays on time".
- **Path finding:** convert tie weight w to cost −log(w); Dijkstra from requester, max 3 hops; path strength = Π w. Prefer moderately weak ties: small bonus for 2-hop paths over a single very weak edge.
- **Route ranking** = insider score × path strength; pick top 3 insiders with distinct first hops (spreads load across mutuals).
- **Rerouting:** each route has a deadline (demo: 45 s). On timeout or "unsure", mark `stalled`, emit event, start the next-ranked route.
- **Grounding check:** drop any brief item whose `citations` don't reference existing answer/evidence IDs.

## LLM calls (structured output)

1. `parseTarget(input)` → `{brand, domain, kind, category, goal}`.
2. `designQuestions(brand, goal)` → 4–5 one-tap questions with option sets.
3. `matchEvidence(brand, candidates)` → which email domains / payers / posts refer to this brand or its agency.
4. `synthesizeBrief(answers, evidence)` → brief items, each with `citations: [answerId|evidenceId]`.
5. `checkOffer(offerText, answers, publicFacts)` → claims with status + citations (P1).
6. `draftIntro(requester, mutual, insider, goal)` → forward message in plain words.

Cache by hash; keep a `DEMO_MODE` flag that serves cached outputs for the rehearsed inputs.

## Pages and routes

- `/` — pick a target (brand + goal, optional offer).
- `/check/[id]` — live board: network map, evidence chips, routes, answer feed, brief panel.
- `/f/[token]` — mutual's page: "Can you forward this to Sam?" one tap.
- `/a/[token]` — insider's page: one-tap questions + optional note.
- `/brief/[id]` — final brief (shareable).
- `/join` — QR landing: judge picks a slot (Judge A = mutual, Judge B = insider).
- `/admin` — reset, replay, trigger a scripted stall, toggle DEMO_MODE.
- API: `POST /api/checks`, `GET /api/checks/[id]/stream` (SSE), `POST /api/routes/[token]/forward`, `POST /api/routes/[token]/answer`, `POST /api/admin/reset`, `POST /api/admin/replay`.

## Seed data (invented names only)

- ~40 creators across niches (beauty, fitness, food, tech), 1K–100K followers, Toronto-heavy.
- 8 brands/agencies, including fictional **Lumen Skincare** and its agency **Glow Agency**.
- Evidence: ~25 items (email threads, invoices with days_to_pay, posts).
- Ties: ~120 (shared buyers, email, communities, met in person).
- Two judge slots wired into the graph: Judge A sits on the warmest path; Judge B is an insider for Lumen.
- Background answers for 2 seeded insiders, including one contradicting ("agency paid 97 days late").

## Build order

| Block | Hours (approx.) | Deliverable |
| --- | --- | --- |
| 1 | Sat 1–3 AM | Repo, Next.js scaffold, SQLite schema, seed script, `.gitignore` |
| 2 | Sat 3–6 AM | Insider scoring + path finding + route ranking (unit tests) |
| 3 | Sat 9 AM–12 PM | OpenRouter client, structured calls 1–4, cache |
| 4 | Sat 12–4 PM | Board UI: graph, evidence chips, routes, SSE feed |
| 5 | Sat 4–7 PM | Mobile pages `/f` and `/a`, judge join, rerouting timers |
| 6 | Sat 7–10 PM | Brief panel + grounding check + drafted intro; end-to-end run |
| 7 | Sat 10 PM–1 AM | Admin reset/replay, DEMO_MODE, Cloudflare Tunnel test on phones |
| 8 | Sun 8–11 AM | P1: red-flags panel, then Gmail test-account connect or CSV shared buyers |
| 9 | Sun 11 AM–1 PM | Design polish (Best Design), empty/error states |
| 10 | Sun 1–3 PM | 2-minute horizontal video, README, Devpost write-up, "Built with" list; submit by 3 PM |
| 11 | Sun 3–4:30 PM | Rehearse 4-minute demo ×3 including every fallback |

Cut order if behind: F16 → F13/F14 → F15 → F12. Never cut: F3–F10.

## Fallbacks

- Venue Wi-Fi fails → phone hotspot; DEMO_MODE serves cached LLM output.
- Judge doesn't respond → `/admin` triggers the seeded answer.
- Anything breaks → replay the event log of a rehearsed run.
- Last resort → screen recording of a full run.

## Tests

- Unit: path finder (known shortest paths), route ranking, grounding check, reroute timer.
- End-to-end: create check → forward → answer → brief, on two real phones through the tunnel.
- Rehearsal: full 4-minute demo with a timer, three times.

## Build in Public ($5K)

Post on your main platform through the weekend: idea + "why small creators negotiate blind" (Sat morning), first working path-finder clip (Sat afternoon), first live judge-to-judge run (Sat night), final demo video (Sun, before judging starts). Get consent before filming anyone.

## Submission checklist

- [ ] Public GitHub repo; no keys committed
- [ ] Horizontal video, 2 minutes max (YouTube unlisted, Instagram, LinkedIn or X)
- [ ] Devpost: name, short description, "Built with" (Next.js, SQLite, OpenRouter + model names, react-force-graph, Cloudflare Tunnel, AI coding tools used)
- [ ] Seed data uses invented names only
- [ ] Submitted before 4:00 PM Sunday (target 3:00 PM)
