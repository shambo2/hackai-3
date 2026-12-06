// POST /api/checks/[id]/offer (F12): checkOffer, then ground every claim's citations against
// listCitableIdsForOfferCheck. A claim marked consistent/contradicted with nothing citable
// left is downgraded to unverified. Emits offer.submitted, then offer.flag per claim.
// Then, code-built and outside the LLM input/cache key, one line per real domain the offer
// names with its public registration date (domain-age.ts): Contradicted when younger than
// 90 days, Unverified otherwise. The lookup runs alongside checkOffer and is skipped quietly
// on any failure, so it never slows or breaks the check.
import type { OfferFlag } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { newId } from "@/lib/db/ids";
import { getBrand, getCheck, setCheckOfferText } from "@/lib/db/queries";
import { checkOffer, isLlmError } from "@/lib/llm";
import { emit } from "./emit";
import { ApiFailure, notFound } from "./errors";
import { emitAiStep, plural, withAiSource } from "./ai-steps";
import { releaseOfferSlot, takeOfferAttempt, takeOfferSlot } from "./limits";
import { buildCheckOfferInput, listCitableIdsForOfferCheck, publicFactsForBrand } from "./synthesis-input";
import { citationSources } from "./views";
import { domainFlagWords, lookupOfferDomains, type DomainAgeFact, type DomainLookupOptions } from "./domain-age";

const STATUS_WORD: Record<OfferFlag["status"], string> = { consistent: "Consistent", contradicted: "Contradicted", unverified: "Unverified" };

export interface SubmitOfferOptions {
  /** Domain registration lookup options (tests inject a mock fetch). */
  domainLookup?: DomainLookupOptions;
}

export async function submitOffer(
  db: Db,
  checkId: string,
  offerText: string,
  now: () => Date = () => new Date(),
  opts: SubmitOfferOptions = {},
): Promise<OfferFlag[]> {
  const check = getCheck(db, checkId);
  if (!check) throw notFound("Check");
  // The slot is held while the check runs and given back on any failure, so only
  // successful checks count against OFFER_CHECKS_PER_CHECK (merge-review note 2).
  takeOfferAttempt(checkId); // hard cap, failures included (never given back)
  takeOfferSlot(checkId);
  try {
    return await runOfferCheck(db, checkId, check.brand_id, offerText, now, opts);
  } catch (err) {
    releaseOfferSlot(checkId);
    throw err;
  }
}

async function runOfferCheck(db: Db, checkId: string, brandId: string, offerText: string, now: () => Date, opts: SubmitOfferOptions): Promise<OfferFlag[]> {
  setCheckOfferText(db, checkId, offerText); // FieldTooLongError -> 400
  const publicFacts = publicFactsForBrand(db, brandId);
  const input = buildCheckOfferInput(db, checkId, { offerText, publicFacts });
  if (!input) throw new ApiFailure("invalid_input", "Paste the offer.", "offerText");
  // Started before the LLM call so the two overlap; never rejects (empty on any failure).
  const domainFacts = lookupOfferDomains(db, input.offerText, { now: now(), ...opts.domainLookup });

  // Manager checks use the manager offer prompt (checkManagerOffer@1); brand checks are unchanged.
  const targetOpts = getBrand(db, brandId)?.kind === "manager" ? { targetKind: "manager" as const } : {};
  let claims;
  let source;
  try {
    ({ value: claims, source } = await withAiSource(() => checkOffer(input.offerText, input.answers, input.publicFacts, targetOpts)));
  } catch (err) {
    if (isLlmError(err) || err instanceof Error) {
      console.error(`[offer] check ${checkId}: checkOffer failed (${isLlmError(err) ? err.code : "error"})`);
      throw new ApiFailure("llm_unavailable", "We couldn't check that offer right now. Try again in a moment.");
    }
    throw err;
  }

  const citable = listCitableIdsForOfferCheck(db, checkId, publicFacts);
  const at = now();
  const flags: OfferFlag[] = claims.slice(0, 10).map((c) => {
    const ids = c.citations.filter((id) => citable.has(id));
    const citations = citationSources(db, checkId, ids, at, publicFacts);
    const grounded = c.status === "unverified" || citations.length > 0;
    return {
      id: newId("of"),
      claim: c.claim.slice(0, 200),
      status: grounded ? c.status : "unverified",
      reason: (grounded ? c.reason : "Nothing we can cite confirms or contradicts this yet.").slice(0, 240),
      citations,
    };
  });
  const domainFlags = (await domainFacts).map((f) => domainFlag(db, checkId, f, at));

  emit(db, checkId, "offer.submitted", { offerText: input.offerText }, at.toISOString());
  for (const flag of [...flags, ...domainFlags]) emit(db, checkId, "offer.flag", { flag }, at.toISOString());
  if (source) {
    const n = (db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type = 'offer.submitted'").pluck().get(checkId) as number) || 1;
    emitAiStep(db, checkId, {
      id: `ai_offer_${n}`,
      step: "checkOffer",
      source,
      summary: `Split the offer into ${plural(flags.length, "claim")} and checked each one`,
      details: flags.map((f) => ({ text: f.claim, reason: `${STATUS_WORD[f.status]}: ${f.reason}` })),
    }, at);
  }
  return [...flags, ...domainFlags];
}

/** One code-built line for a domain's registration date, citing it as a public source. */
function domainFlag(db: Db, checkId: string, f: DomainAgeFact, at: Date): OfferFlag {
  const { claim, reason } = domainFlagWords(f);
  return {
    id: newId("of"),
    claim: claim.slice(0, 200),
    status: f.young ? "contradicted" : "unverified",
    reason: reason.slice(0, 240),
    citations: citationSources(db, checkId, [f.fact.id], at, [f.fact]),
  };
}
