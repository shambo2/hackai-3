/**
 * Placeholder ids used by the DEMO_MODE fixtures. backend-data's seed should
 * create rows with exactly these ids (answers / evidence / public facts) so
 * fixture citations survive the deterministic grounding check (F9).
 *
 * The live insider answer (Judge B) is resolved in this order: exact id `ans_judgeB`;
 * an answer flagged `live: true` or listed in `context.liveAnswerIds` (preferred; the API
 * route passes both); a "dana" keyword match; then the newest unclaimed answer. The
 * brief/offer templates are then filled from that answer's actual fields (rate, days to
 * pay, contact, again, red flags, note), so any one-tap combination stays grounded.
 * Placeholders that resolve to nothing are kept as-is and grounding drops those lines.
 *
 * Invented data only: no real brands, people or domains (.example TLD).
 */
export const DEMO_IDS = {
  answers: {
    /** Judge B (live insider). Scripted taps: $1,500-$2,000, 46-75 days (net-60), "Dana, brand partnerships", again yes. */
    judgeB: "ans_judgeB",
    /** Seeded insider who dealt with Glow Agency: paid 97 days late, again no. */
    seedLate: "ans_seed_late",
    /** Seeded insider who dealt with Lumen directly: $1,500-$2,000, 30-45 days, again yes. */
    seedOk: "ans_seed_ok",
  },
  evidence: {
    /** Invoice: Lumen Skincare paid $1,800 for 1 reel + 3 stories, 58 days to pay. */
    lumenInvoice: "ev_lumen_invoice_1",
    /** Invoice: Glow Agency (for Lumen) paid 97 days after invoice. */
    glowInvoiceLate: "ev_glow_invoice_1",
    /** Email thread with dana@lumenskincare.example (brand partnerships). */
    lumenEmail: "ev_lumen_email_1",
    /** Paid-partnership post tagged with Lumen Skincare. */
    lumenPost: "ev_lumen_post_1",
  },
  publicFacts: {
    /** "lumen-skincare-partners.example was registered 9 days ago." */
    offerDomainAge: "pf_offer_domain_age",
    /** "Lumen Skincare's official site is lumenskincare.example." */
    lumenDomain: "pf_lumen_domain",
    /** "Lumen Skincare creator FAQ: we never charge creators fees." */
    lumenNoFees: "pf_lumen_no_fees",
  },
} as const;

/**
 * The one id the DEMO_MODE brief cites on purpose that no seed row, answer or record has.
 * buildDemoBrief drafts one plausible but unsupported line citing it ("Lumen offers a $500
 * bonus when a reel passes 1M views"), and the deterministic grounding check (F9) removes
 * it as an unknown source. This models the real behaviour, where the model drafts and code
 * removes, so the "removed: no source" moment shows without a model. Never seed this id.
 */
export const DEMO_UNSOURCED_ID = "ev_unverified_bonus";

/** Every placeholder id the fixtures may cite (excludes DEMO_UNSOURCED_ID). */
export const DEMO_CITATION_IDS: readonly string[] = [
  ...Object.values(DEMO_IDS.answers),
  ...Object.values(DEMO_IDS.evidence),
  ...Object.values(DEMO_IDS.publicFacts),
];

/** Rehearsed demo entities (invented). */
export const DEMO_ENTITIES = {
  brand: { name: "Lumen Skincare", domain: "lumenskincare.example", kind: "brand", category: "skincare" },
  agency: { name: "Glow Agency", domain: "glowagency.example", kind: "agency", category: "influencer agency" },
  contactName: "Dana",
  goal: "paid reel deal",
} as const;

/** The rehearsed scam-ish offer pasted in the last demo beat (F12). */
export const DEMO_OFFER_TEXT =
  "Hi! I'm Kara from Glow Agency, the official creator partner for Lumen Skincare. " +
  "We'd love you for a paid reel: $2,500, paid net-15. To lock your spot, send a $149 refundable " +
  "starter-kit fee today. Dana on the Lumen team approved you personally, but this offer expires in 24 hours. " +
  "Reply to kara@lumen-skincare-partners.example";

// ---------------------------------------------------------------- managers feature

/** Public-fact ids for manager offer checks (src/lib/server/synthesis-input.ts MANAGER_PUBLIC_FACTS). */
export const DEMO_MANAGER_IDS = {
  publicFacts: {
    /** "...most managers earn a commission on deals they bring in and don't charge creators an upfront fee." */
    noFees: "pf_mgr_no_fees",
    /** "...common contracts run 6 to 12 months with 30 to 60 days notice, and most take no cut of deals the creator finds alone." */
    terms: "pf_mgr_terms",
  },
  answers: {
    /** The Starpath client's (SEED_IDS.managerRiskyClient) first live answer after a reset (answerIdForInsider). */
    starpathLive: "ans_mgr_star_live",
  },
} as const;

/** Rehearsed manager flows (invented; rows in src/lib/db/seed-data.ts buildManagerWorld). */
export const DEMO_MANAGER_ENTITIES = {
  /** Phase 1: the risky manager that cold-DMed the creator. */
  risky: { name: "Starpath Talent Group", domain: "starpathtalent.example" },
  /** Phase 2: the top pick, reached through a referral. */
  top: { name: "Brightline Creator Management", domain: "brightlinemgmt.example" },
  /** Goal for a manager check. Warmed cache entries are hit only with exactly this goal. */
  goal: "deciding whether to sign",
  /** Phase 2 referral: you -> mutual -> happy client -> manager. */
  mutualName: "Tamsin Reid",
  happyClientName: "Leah Ferreira",
} as const;

/** The rehearsed manager pitch pasted in phase 1: upfront fee, long exclusive, cut of self-found deals. */
export const DEMO_MANAGER_OFFER_TEXT =
  "Hi! I'm Jade, a talent scout at Starpath Talent Group, and we'd love to sign you. " +
  "Our standard terms: a 24-month exclusive contract, and we take 30% of all your brand income, " +
  "including deals you find yourself, like every agency does. A one-time $299 onboarding fee sets up " +
  "your media kit. Most of our creators land a paid deal in their first month. " +
  "Reply to scouts@starpathtalent.example by Friday to lock in your spot.";
