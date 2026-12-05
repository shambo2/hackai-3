# Witness — Product Requirements (v2)

HackAI 3.0 Toronto · Dec 5–6, 2026 · Builder: Ali Shamsi (solo)

## One-liner

**Reach any brand through the creators who've already worked with it, and walk in knowing what they know.**

Big creators have managers who know what brands really pay. Small creators have each other. Witness makes that network work for them.

## How it meets the brief

The official brief: *"Pick who you want to reach, see who can introduce you, and get things to talk about to reach your end goal."* Judges score functionality, creativity and requirements.

| Brief requirement | Witness |
| --- | --- |
| Pick who you want to reach | A creator picks a brand or agency (e.g. Lumen Skincare) and a goal ("paid reel deal") |
| See who can introduce you | Creators who have actually worked with that brand (found from evidence), plus the warmest path from you to each one through people you know |
| Get things to talk about | A talking-points brief built from insiders' answers: real rates, payment terms, the right contact, what the brand liked, red flags — every point cited |
| Reach your end goal | Land a fair deal: an intro through the mutual, plus a negotiation brief |

## Problem

- Small creators negotiate blind: they don't know what a brand pays others, how fast it pays, who the real decision-maker is, or whether an agency is legit.
- Scammers target small accounts (channels under 100K are singled out; see Bitdefender, cited by DEV). The BBB has warned about fake sponsorships that require the creator to pay first.
- Review sites (Clara for Creators, SponsorCheck) give generic ratings for brands others already reviewed. They give no path to a person, no talking points, and nothing for unreviewed brands or agencies.
- The knowledge exists: someone two hops away has already worked with that brand. Nobody knows who.

## User

Creators with roughly 1K–100K followers who get or want brand deals. Not tied to any platform.

## Core flow

1. **Pick the target.** Brand or agency name/domain + goal. Optional: paste an incoming offer.
2. **Find insiders.** Witness finds creators in the network with evidence of working with that brand: email threads with its domain, invoices, paid-partnership posts, past Witness answers. Each insider gets an evidence score (strength × recency).
3. **Find your path.** For each insider, the warmest path from you (≤3 hops) through real ties: shared buyers, shared email contacts, shared communities, contacts, met in person. Ranked insider × path.
4. **Ask through the path.** One-tap ask: the mutual forwards it; the insider answers 4–5 structured questions (rate range, days to payment, right contact, would work with them again, red flags) plus an optional line. Stalled routes reroute to the next-best insider.
5. **Get the brief.** Talking points with citations, a drafted intro request through the mutual, and suggested terms. If an offer was pasted, its claims are checked and flagged (red-flags panel).

## Where the AI does real work

1. **Target understanding:** normalize brand/agency, domain, category; turn the goal into the questions insiders should answer.
2. **Evidence matching:** link email domains, invoice payers and partnership posts to the brand (fuzzy brand ↔ agency ↔ domain resolution).
3. **Question design:** tailor the insider questions to the brand and goal so one tap answers them.
4. **Talking-points synthesis:** turn several (sometimes conflicting) answers into a brief: what to ask for, what to avoid, an opener naming the mutual.
5. **Offer check (red flags):** split a pasted offer into claims and test each against insider answers and public facts.
6. **Grounding check (deterministic):** every talking point must cite an answer or evidence ID, or it is dropped.

Scoring and path-finding are deterministic code, not the LLM.

## Network sources (prioritized)

The product is standalone. Rule from organizers: no project may be an extension of Stan.

| Priority | Source | Job | What it gives |
| --- | --- | --- | --- |
| P0 | Seeded demo network (~40 creators) | Path + insider | Reliable demo |
| P0 | Storefront customer overlap (hashed emails from a CSV export; Gumroad/Shopify/Stan-via-Zapier as optional connectors) | Path | "You and Maya share 14 buyers" without exposing either list |
| P0 | Gmail metadata (OAuth, headers only) | Insider | Who has emailed the brand's/agency's domain, and when |
| P0 | Public facts (web search: domain age, business registry, brand site) | Red flags | Identity claims settled without asking anyone |
| P0 | Witness history | Path + insider | Past answers and forwards, by brand/topic |
| P1 | Invoices (Stripe / QuickBooks / Wave) | Insider + evidence | Which brands paid, and days after invoice |
| P1 | Google Calendar | Insider | Meetings with brand/agency domains |
| P1 | Creator Discord / Slack communities | Path + insider | Shared communities; past "anyone worked with X?" threads |
| P2 | Paid-partnership posts | Insider | Public "Paid partnership with [brand]" tags (API access unverified) |
| P2 | LinkedIn connections CSV | Path | Company/title of first-degree connections (manual export) |
| Fallback | Memory prompts + forward links | Path | A route when no data path exists |

Gmail note: all Gmail read scopes (metadata included) are "restricted". Unverified apps work for fewer than 100 users (test accounts with a warning screen) — fine for the hackathon; production needs verification + a security assessment.

Stan note: supporting Stan as one optional storefront connector is pending organizer confirmation. Do not depend on it.

## Why it is not a simple connector app

- The output is insider knowledge + a negotiation brief, not just an intro.
- Insiders are found from evidence (who actually worked with the brand), not guessed from a profile.
- Many insiders are asked in parallel; stalled routes reroute.
- Talking points are grounded: every line cites who said it.

| | Warm-intro tools | Review sites (Clara, SponsorCheck) | Witness |
| --- | --- | --- | --- |
| Output | An intro | A rating for known brands | Path + cited talking points + red flags |
| Unreviewed agency | n/a | Nothing | Asks people who dealt with it |
| Person in the middle | Makes an intro | Not involved | One-tap forward |

Mechanism references: MIT's DARPA Red Balloon win (one question fanned through many networks; 10 balloons in under 9 hours); LinkedIn's study finding moderately weak ties carry the most useful job information.

## Scope

| ID | Feature | Priority |
| --- | --- | --- |
| F1 | Pick target brand + goal; optional pasted offer | P0 |
| F2 | Seeded network: ~40 creators, 8 brands/agencies, evidence, ties | P0 |
| F3 | Insider finder with evidence scores | P0 |
| F4 | Path finder (≤3 hops, tie-weighted) with "why this path" | P0 |
| F5 | One-tap forward page (mutual) + answer page (insider), mobile web | P0 |
| F6 | Live board: network map, routes lighting up, answers arriving (SSE) | P0 |
| F7 | Rerouting on timeout / "not sure" | P0 |
| F8 | Talking-points brief with citations + drafted intro request | P0 |
| F9 | Grounding check (uncited lines dropped) | P0 |
| F10 | Event log + reset/replay for the demo | P0 |
| F11 | Judge join by QR (judge becomes mutual or insider) | P0 |
| F12 | Red-flags panel for a pasted offer | P1 |
| F13 | Live Gmail connect (test accounts) building an insider index | P1 |
| F14 | Hashed customer-list upload (CSV) creating shared-buyer ties | P1 |
| F15 | Public-facts check via web search | P1 |
| F16 | Invoices / Calendar / Discord sources | P2 |

## Demo (4 minutes)

| Time | What happens | Fallback |
| --- | --- | --- |
| 0:00–0:30 | Hook: "Big creators have managers who know what Lumen pays. Small creators have each other." | — |
| 0:30–1:00 | Pick Lumen Skincare, goal "paid reel deal" | Cached parse |
| 1:00–1:45 | Board: 3 insiders found (evidence chips), warmest path to each drawn on the map | Replay from event log |
| 1:45–2:30 | Judge A (the mutual) gets the forward on their phone, taps forward; Judge B (insider) answers: "Paid $1,800, net-60, ask for Dana not the agency" | Seeded answer on a timer |
| 2:30–3:00 | One route stalls and reroutes live; a seeded insider adds "agency paid 97 days late" | — |
| 3:00–3:30 | Brief appears: talking points, each cited; intro request drafted through Judge A | — |
| 3:30–4:00 | Paste a scam-ish offer: red flags light up. Close: "Reach anyone through the people who've been there." | Static screen |

Real: target parsing, insider finding, path-finding, rerouting, synthesis, judges' forward + answer. Seeded: the network, evidence, background answers.

## Judge objections

| Objection | Answer |
| --- | --- |
| "Will insiders answer?" | The ask arrives through someone they know and takes one tap. Demo shows a judge answering live. |
| "Where does the network come from?" | Evidence sources (Gmail metadata, invoices, storefront overlap) plus contacts; it grows with every check. Seeded for the demo. |
| "Isn't this Clara for Creators?" | Clara rates known brands. Witness gives a path to a person, cited talking points, and works for unreviewed agencies. |
| "Is the AI making things up?" | Every talking point cites an answer or evidence ID; uncited lines are dropped. |
| "Isn't this a connector app?" | The intro is a side effect; the product is the insider brief. |

## Prizes targeted

1st place · Most AI Native · Best for Creators · Build in Public (post through the weekend; final post before judging) · Best Design (if the board and brief are polished).
