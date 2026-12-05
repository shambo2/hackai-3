# Witness — Stan data add-on (only if organizers approve)

Use this only after organizers confirm Stan is allowed as an optional connector. The core product must still work without it.

## Ask organizers first (Discord)

> "Is it OK if a standalone project supports Stan as one of several optional storefront connectors (alongside Gumroad, Shopify and a CSV upload)? The product doesn't depend on Stan."

If the answer is no or unclear, skip this file entirely.

## What Stan actually exposes

- **No public API and no native webhooks.** The only automation surface is **Zapier** (app slug `stan-creator`).
- **4 triggers, no actions:**
  - **New Customer** — a purchase or lead sign-up (filterable by product)
  - **New Membership** — a recurring membership purchase
  - **Pre-Cancellation Membership** — member clicked cancel (access continues to period end)
  - **Cancelled Membership** — access ended
- **Fields:** name, email, phone (per Stan's help docs). Timestamps, price and product ID are unverified — check in the Zap editor.
- **Not available:** community activity (who replied to whom), coaching booking answers, affiliate sales, brand deals (Stan has no brand-deal feature), Stanley data, any write-back into Stan.
- Zapier may poll rather than fire instantly; live events can lag by minutes. Test before relying on it.

## What Witness uses it for

**Shared-buyer ties between creators.** Each creator who connects Stan streams their customers into Witness. Witness stores only a salted hash of each email, then counts overlaps between creators:

> "You and Maya share 14 buyers" → a `shared_buyers` tie, weight scaled by overlap size.

This is the same feature as the CSV / Gumroad / Shopify connectors; Stan is one source of it.

## Build steps (~2–3 hours)

1. **Webhook endpoint:** `POST /api/connectors/stan/:creatorToken` accepts Zapier's JSON (`name`, `email`, `phone`, optional `product`). Validate a shared secret header.
2. **Hash on arrival:** `sha256(lowercase(trim(email)) + SALT)`; store `(creator_id, email_hash, first_seen)` in a `customers` table; discard the raw email.
3. **Overlap job:** on each insert, recompute overlap counts with other creators; upsert `ties(type='shared_buyers', weight=f(overlap), detail='14 shared buyers')`; emit an SSE event so the board can show a new tie appearing.
4. **Connect page:** `/connect` lists connectors (Stan via Zapier, Gumroad, Shopify, CSV). Stan option shows the webhook URL + a 3-step Zapier guide (Trigger: Stan → New Customer; Action: Webhooks by Zapier → POST).
5. **Backfill:** creators can also upload a customer CSV exported from any platform, hashed the same way.

## Demo use

- Set up one real Stan test store and a Zap to the webhook before judging (Zapier testing needs a real recent purchase or lead — a free lead magnet works).
- On stage: a judge signs up to the test store's free lead magnet on their phone → a few seconds/minutes later a new shared-buyer tie appears on the map. If Zapier lags, show the seeded tie and mention the live one will arrive.
- Keep it to ~20 seconds of the demo; the core story stays the insider brief.

## Pitch wording

- Do say: "Works with the stores creators already use — Stan, Gumroad, Shopify, or a CSV."
- Don't say: "Only Stan can build this" or frame Witness as a Stan feature (organizer rule: no Stan extensions).

## Data handling

- Only hashed emails are stored; raw emails are discarded on arrival.
- Overlaps are shown as counts, never as names of shared buyers.
- Seed data stays fictional.
