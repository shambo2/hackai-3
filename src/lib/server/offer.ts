// POST /api/checks/[id]/offer (F12): checkOffer, then ground every claim's citations against
// listCitableIdsForOfferCheck. A claim marked consistent/contradicted with nothing citable
// left is downgraded to unverified. Emits offer.submitted, then offer.flag per claim.
import type { OfferFlag } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { newId } from "@/lib/db/ids";
import { getCheck, setCheckOfferText } from "@/lib/db/queries";
import { checkOffer, isLlmError } from "@/lib/llm";
import { emit } from "./emit";
import { ApiFailure, notFound } from "./errors";
import { takeOfferSlot } from "./limits";
import { buildCheckOfferInput, listCitableIdsForOfferCheck, publicFactsForBrand } from "./synthesis-input";
import { citationSources } from "./views";

export async function submitOffer(db: Db, checkId: string, offerText: string, now: () => Date = () => new Date()): Promise<OfferFlag[]> {
  const check = getCheck(db, checkId);
  if (!check) throw notFound("Check");
  takeOfferSlot(checkId);
  setCheckOfferText(db, checkId, offerText); // FieldTooLongError -> 400
  const publicFacts = publicFactsForBrand(db, check.brand_id);
  const input = buildCheckOfferInput(db, checkId, { offerText, publicFacts });
  if (!input) throw new ApiFailure("invalid_input", "Paste the offer.", "offerText");

  let claims;
  try {
    claims = await checkOffer(input.offerText, input.answers, input.publicFacts);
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
    const citations = citationSources(db, ids, at, publicFacts);
    const grounded = c.status === "unverified" || citations.length > 0;
    return {
      id: newId("of"),
      claim: c.claim.slice(0, 200),
      status: grounded ? c.status : "unverified",
      reason: (grounded ? c.reason : "Nothing we can cite confirms or contradicts this yet.").slice(0, 240),
      citations,
    };
  });

  emit(db, checkId, "offer.submitted", { offerText: input.offerText }, at.toISOString());
  for (const flag of flags) emit(db, checkId, "offer.flag", { flag }, at.toISOString());
  return flags;
}
