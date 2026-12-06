// Builders for the exact LLM call inputs, from DB state. The API routes and the cache
// warmer (src/lib/llm/warm.ts) both use these, so a warmed cache entry is hit only
// when the live inputs are byte-identical (canonical JSON) to the rehearsed ones.
//
// Rules (keep them stable; changing any of them changes every cache key):
// - answers: this check's answers + prior answers for the brand family, ordered by
//   created_at, id. This check's answers are `live: true`, the rest `live: false`, and
//   context.liveAnswerIds lists the live ids (always present, possibly empty).
// - daysToPay: the one-tap label when stored (days_to_pay_label), else the exact number.
// - dealtWith: brand name of the insider's strongest evidence row in the brand family
//   (weight desc, last_at desc, id); null when the insider has none.
// - evidence: every evidence row for the brand family, ORDER BY id, max 60.
// - every text field is trimmed and clipped to FIELD_CAPS (derived from the LLM schemas),
//   so one over-long legacy row can never make a later brief input fail validation.
// - context.mutualName: mutual (path[1]) of the best answered route, else the best open
//   route, else the best route; null when that route is direct. Kept as context only:
//   synthesizeBrief@3 writes no opener line, so the brief never names the mutual (the
//   intro through the mutual is draftIntro's job). Still part of the cache key.
//
// - managers feature: for a manager check (brands.kind = 'manager') every answer also carries
//   commissionRange, contractLength, exitTerms, dealsCameIn (null when untapped) and
//   context.targetKind = "manager", and answers hold only each client's latest answer (one vote
//   per client, like the card); publicFactsForBrand returns MANAGER_PUBLIC_FACTS. Brand
//   checks get none of these keys, so brand inputs (and cache keys) are byte-identical.
//
// No `server-only` guard: warm-cli (tsx, outside Next) imports this.
import type { Db } from "@/lib/db/open";
import { DEMO_IDS, DEMO_MANAGER_IDS } from "@/lib/llm/demo-ids";
import type {
  AnswerForLlm,
  BrandRef,
  BriefContext,
  CheckOfferInput,
  DraftIntroInput,
  EvidenceForLlm,
  PublicFact,
  ReferralIntroInput,
  ReferralIntroRequest,
  SynthesizeBriefInput,
} from "@/lib/llm/schemas";
import { clipText, FIELD_CAPS as CAP } from "@/lib/db/field-caps";
import { newId } from "@/lib/db/ids";
import { SEED_IDS } from "@/lib/db/seed-data";
import {
  getAnswer,
  getBrand,
  getBrandFamilyIds,
  getCheck,
  getCreator,
  getRoute,
  listAnswersForBrands,
  listAnswersForCheck,
  listBrands,
  listCitableIdsForCheck,
  listEvidenceForBrands,
  listRoutesForCheck,
} from "@/lib/db/queries";
import type { AnswerRow, EvidenceRow, RouteRow } from "@/lib/db/types";

/** Schema caps in src/lib/llm/schemas.ts. */
const MAX_ANSWERS = 30;
const MAX_EVIDENCE = 60;

/**
 * Answer id to use when an insider answers live. Judge B's first answer after a reset
 * gets the fixed DEMO_IDS.answers.judgeB id (the Starpath client's first one gets
 * DEMO_MANAGER_IDS.answers.starpathLive), so the rehearsed (warmed) LLM inputs match
 * the live ones exactly; every other answer gets a random id. The answer API must use this.
 */
export function answerIdForInsider(db: Db, insiderId: string): string {
  if (insiderId === SEED_IDS.judgeB && !getAnswer(db, DEMO_IDS.answers.judgeB)) return DEMO_IDS.answers.judgeB;
  // Managers: the Starpath client's first live answer after a reset gets a fixed id too, so the
  // warmed manager brief and offer check (warm.ts) are hit on the rehearsed manager check.
  if (insiderId === SEED_IDS.managerRiskyClient && !getAnswer(db, DEMO_MANAGER_IDS.answers.starpathLive)) {
    return DEMO_MANAGER_IDS.answers.starpathLive;
  }
  return newId("ans");
}

function parsePath(route: RouteRow): string[] {
  try {
    const p = JSON.parse(route.path_json) as unknown;
    return Array.isArray(p) ? p.map(String) : [];
  } catch {
    return [];
  }
}

function mutualIdOf(route: RouteRow): string | null {
  const p = parsePath(route);
  return p.length >= 3 ? p[1] : null;
}

/** Route whose mutual goes in context.mutualName (see header). */
export function primaryRoute(db: Db, checkId: string): RouteRow | undefined {
  const routes = listRoutesForCheck(db, checkId); // score desc, id
  return (
    routes.find((r) => r.status === "answered") ??
    routes.find((r) => r.status === "pending" || r.status === "forwarded") ??
    routes[0]
  );
}

function dealtWithFor(insiderId: string, familyEvidence: readonly EvidenceRow[], brandNames: Map<string, string>): string | null {
  const best = familyEvidence
    .filter((e) => e.creator_id === insiderId)
    .sort((a, b) =>
      b.weight !== a.weight
        ? b.weight - a.weight
        : a.last_at !== b.last_at
          ? (a.last_at < b.last_at ? 1 : -1)
          : a.id < b.id
            ? -1
            : 1,
    )[0];
  return best ? clipText(brandNames.get(best.brand_id), CAP.brandName) : null;
}

function toEvidenceForLlm(db: Db, e: EvidenceRow, brandNames: Map<string, string>): EvidenceForLlm {
  return {
    id: e.id,
    type: e.type,
    detail: clipText(e.detail, CAP.evidenceDetail) ?? "",
    creatorName: clipText(getCreator(db, e.creator_id)?.name, CAP.personName),
    brandName: clipText(brandNames.get(e.brand_id), CAP.brandName),
    amountUsd: e.amount_usd,
    daysToPay: e.days_to_pay,
    date: e.last_at.slice(0, 10),
  };
}

interface AnswerSet {
  answers: AnswerForLlm[];
  liveAnswerIds: string[];
  familyEvidence: EvidenceRow[];
  brandNames: Map<string, string>;
}

function isManagerBrand(db: Db, brandId: string): boolean {
  return getBrand(db, brandId)?.kind === "manager";
}

/** Manager answer fields (manager checks only; see header). */
function managerFields(a: AnswerRow): Pick<AnswerForLlm, "commissionRange" | "contractLength" | "exitTerms" | "dealsCameIn"> {
  return {
    commissionRange: clipText(a.commission_range, CAP.commissionRange),
    contractLength: clipText(a.contract_length, CAP.contractLength),
    exitTerms: clipText(a.exit_terms, CAP.exitTerms),
    dealsCameIn: clipText(a.deals_came_in, CAP.dealsCameIn),
  };
}

function collectAnswers(db: Db, checkId: string, brandId: string): AnswerSet {
  const manager = isManagerBrand(db, brandId);
  const family = getBrandFamilyIds(db, brandId);
  const brandNames = new Map(listBrands(db).map((b) => [b.id, b.name]));
  const familyEvidence = listEvidenceForBrands(db, family);

  const live = listAnswersForCheck(db, checkId);
  const liveIds = new Set(live.map((a) => a.id));
  const insiderOf = new Map<string, string>();
  for (const a of live) {
    const r = getRoute(db, a.route_id);
    if (r) insiderOf.set(a.id, r.insider_id);
  }
  const rows: AnswerRow[] = [...live];
  for (const a of listAnswersForBrands(db, family)) {
    insiderOf.set(a.id, a.insider_id);
    if (!liveIds.has(a.id)) rows.push(a);
  }
  rows.sort((a, b) => (a.created_at !== b.created_at ? (a.created_at < b.created_at ? -1 : 1) : a.id < b.id ? -1 : 1));

  // Managers: one vote per client, like the /managers card (graph latestAnswerPerClient). Only
  // each client's latest answer (created_at, then id) goes in, so the brief and offer check never
  // show or cite a client's older answer next to their new one. Brand checks keep every answer.
  if (manager) {
    const latest = new Map<string, string>();
    for (const a of rows) latest.set(insiderOf.get(a.id) || `id:${a.id}`, a.id);
    const keep = new Set(latest.values());
    for (let i = rows.length - 1; i >= 0; i--) if (!keep.has(rows[i].id)) rows.splice(i, 1);
  }

  // Over the cap: keep every live answer, drop the oldest background ones.
  let kept = rows;
  if (kept.length > MAX_ANSWERS) {
    const background = kept.filter((a) => !liveIds.has(a.id));
    const drop = new Set(background.slice(0, kept.length - MAX_ANSWERS).map((a) => a.id));
    kept = kept.filter((a) => !drop.has(a.id));
  }

  const answers: AnswerForLlm[] = kept.map((a) => {
    const insiderId = insiderOf.get(a.id) ?? "";
    return {
      id: a.id,
      insiderName: clipText(getCreator(db, insiderId)?.name, CAP.personName),
      rateRange: clipText(a.rate_range, CAP.rateRange),
      daysToPay: clipText(a.days_to_pay_label, CAP.daysToPayLabel) ?? a.days_to_pay,
      contact: clipText(a.contact, CAP.contact),
      again: a.again,
      redFlags: clipText(a.red_flags, CAP.redFlags),
      note: clipText(a.note, CAP.note),
      dealtWith: dealtWithFor(insiderId, familyEvidence, brandNames),
      live: liveIds.has(a.id),
      ...(manager ? managerFields(a) : {}),
    };
  });
  return { answers, liveAnswerIds: answers.filter((a) => a.live).map((a) => a.id), familyEvidence, brandNames };
}

/** Input for synthesizeBrief(answers, evidence, context). Null for an unknown check. */
export function buildSynthesisInput(db: Db, checkId: string): Required<SynthesizeBriefInput> | null {
  const check = getCheck(db, checkId);
  if (!check) return null;
  const brand = getBrand(db, check.brand_id);
  const { answers, liveAnswerIds, familyEvidence, brandNames } = collectAnswers(db, checkId, check.brand_id);
  const evidence = familyEvidence.slice(0, MAX_EVIDENCE).map((e) => toEvidenceForLlm(db, e, brandNames));

  const route = primaryRoute(db, checkId);
  const mutualId = route ? mutualIdOf(route) : null;
  const context: BriefContext = {
    brand: clipText(brand?.name, CAP.brandName),
    goal: clipText(check.goal, CAP.goal),
    mutualName: mutualId ? clipText(getCreator(db, mutualId)?.name, CAP.personName) : null,
    liveAnswerIds,
    ...(isManagerBrand(db, check.brand_id) ? { targetKind: "manager" as const } : {}),
  };
  return { answers, evidence, context };
}

/**
 * Public facts for the offer check (F15). Until public-source ingest exists, the demo
 * target (Lumen family) gets these fixed facts; other brands get none.
 */
export const DEMO_PUBLIC_FACTS: readonly PublicFact[] = [
  { id: DEMO_IDS.publicFacts.offerDomainAge, fact: "lumen-skincare-partners.example was registered 9 days ago.", source: "WHOIS" },
  { id: DEMO_IDS.publicFacts.lumenDomain, fact: "Lumen Skincare's official site is lumenskincare.example.", source: "brand site" },
  { id: DEMO_IDS.publicFacts.lumenNoFees, fact: "Lumen Skincare creator FAQ: we never charge creators fees to partner with us.", source: "brand site" },
];

/**
 * Managers feature: general facts every manager offer check gets (invented guide, labelled
 * "(demo)"). They are what lets checkManagerOffer mark an upfront fee, a "standard" long
 * exclusive or a cut of self-found deals as contradicted, with a citable source (F12/F15).
 */
export const MANAGER_PUBLIC_FACTS: readonly PublicFact[] = [
  {
    id: DEMO_MANAGER_IDS.publicFacts.noFees,
    fact: "Creator managers guide: most managers earn a commission on deals they bring in and don't charge creators an upfront fee.",
    source: "Creator managers guide (demo)",
  },
  {
    id: DEMO_MANAGER_IDS.publicFacts.terms,
    fact: "Creator managers guide: common contracts run 6 to 12 months with 30 to 60 days notice to leave, and most take no cut of deals the creator finds alone.",
    source: "Creator managers guide (demo)",
  },
];

export function publicFactsForBrand(db: Db, brandId: string): PublicFact[] {
  if (isManagerBrand(db, brandId)) return MANAGER_PUBLIC_FACTS.map((f) => ({ ...f }));
  return getBrandFamilyIds(db, brandId).includes(SEED_IDS.lumen) ? DEMO_PUBLIC_FACTS.map((f) => ({ ...f })) : [];
}

/**
 * IDs an offer-check claim may cite (F12/F15 grounding): everything listCitableIdsForCheck
 * allows plus the public-fact ids buildCheckOfferInput passes by default (publicFactsForBrand).
 * Pass `publicFacts` if the route gave checkOffer a different list.
 */
export function listCitableIdsForOfferCheck(db: Db, checkId: string, publicFacts?: readonly PublicFact[]): Set<string> {
  const ids = listCitableIdsForCheck(db, checkId);
  const check = getCheck(db, checkId);
  if (!check) return ids;
  for (const f of publicFacts ?? publicFactsForBrand(db, check.brand_id)) ids.add(f.id);
  return ids;
}

/**
 * Input for checkOffer(offerText, answers, publicFacts). offerText defaults to the
 * check's offer_text; publicFacts default to publicFactsForBrand. Null when the check
 * is unknown or there is no offer text.
 */
export function buildCheckOfferInput(
  db: Db,
  checkId: string,
  opts: { offerText?: string | null; publicFacts?: PublicFact[] } = {},
): CheckOfferInput | null {
  const check = getCheck(db, checkId);
  if (!check) return null;
  const offerText = clipText(opts.offerText ?? check.offer_text, CAP.offerText);
  if (!offerText) return null;
  const { answers } = collectAnswers(db, checkId, check.brand_id);
  return { offerText, answers, publicFacts: opts.publicFacts ?? publicFactsForBrand(db, check.brand_id) };
}

/**
 * Input for draftIntro(requester, mutual, insider, goal) for one route. Null when the
 * route/check is unknown or the route is direct (no mutual to forward through).
 */
export function buildDraftIntroInput(db: Db, routeId: string): DraftIntroInput | null {
  const route = getRoute(db, routeId);
  if (!route) return null;
  const check = getCheck(db, route.check_id);
  const mutualId = mutualIdOf(route);
  if (!check || !mutualId) return null;
  const requester = getCreator(db, check.requester_id);
  const mutual = getCreator(db, mutualId);
  const insider = getCreator(db, route.insider_id);
  const brand = getBrand(db, check.brand_id);
  if (!requester || !mutual || !insider || !brand) return null;
  return {
    requester: { name: clipText(requester.name, CAP.personName)!, niche: clipText(requester.niche, CAP.niche) },
    mutual: { name: clipText(mutual.name, CAP.personName)! },
    insider: { name: clipText(insider.name, CAP.personName)! },
    goal: clipText(`${check.goal} with ${brand.name}`, CAP.goal)!,
  };
}

/**
 * Managers feature: input for draftManagerIntro (the /f note on a manager check's route),
 * names only: requester, mutual, the client (route insider) and the manager. Null unless the
 * check's target is a manager and the route has a mutual. Brand routes keep buildDraftIntroInput.
 */
export function buildManagerIntroInput(db: Db, routeId: string): ReferralIntroInput | null {
  const route = getRoute(db, routeId);
  if (!route) return null;
  const check = getCheck(db, route.check_id);
  const mutualId = mutualIdOf(route);
  if (!check || !mutualId || !isManagerBrand(db, check.brand_id)) return null;
  const requester = getCreator(db, check.requester_id);
  const mutual = getCreator(db, mutualId);
  const client = getCreator(db, route.insider_id);
  const manager = getBrand(db, check.brand_id);
  if (!requester || !mutual || !client || !manager) return null;
  return {
    requester: { name: clipText(requester.name, CAP.personName)! },
    mutual: { name: clipText(mutual.name, CAP.personName)! },
    client: { name: clipText(client.name, CAP.personName)! },
    manager: { name: clipText(manager.name, CAP.brandName)! },
  };
}

/** BrandRef for designQuestions / matchEvidence: the brand row plus its family as `related`. */
export function buildBrandRef(db: Db, brandId: string): BrandRef | null {
  const brand = getBrand(db, brandId);
  if (!brand) return null;
  const related = getBrandFamilyIds(db, brandId)
    .filter((id) => id !== brandId)
    .map((id) => getBrand(db, id))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .map((b) => ({ name: b.name, domain: b.domain, kind: b.kind }));
  return { name: brand.name, domain: brand.domain, kind: brand.kind, ...(related.length ? { related } : {}) };
}

/**
 * Managers phase 2: draftReferralIntro request from ids (e.g. a ReferralPath: requester,
 * path.firstHop as mutual, clientId, managerId, answerIds as citations). Names come from the
 * DB, clipped like every other input, so the route and the cache warmer build the same request.
 * Null when any id is unknown or the manager id is not a manager.
 */
export function buildReferralIntroRequest(
  db: Db,
  ids: { requesterId: string; mutualId: string; clientId: string; managerId: string; citations?: readonly string[] },
): ReferralIntroRequest | null {
  const requester = getCreator(db, ids.requesterId);
  const mutual = getCreator(db, ids.mutualId);
  const client = getCreator(db, ids.clientId);
  const manager = getBrand(db, ids.managerId);
  if (!requester || !mutual || !client || manager?.kind !== "manager") return null;
  return {
    requesterName: clipText(requester.name, CAP.personName)!,
    mutualName: clipText(mutual.name, CAP.personName)!,
    clientName: clipText(client.name, CAP.personName)!,
    managerName: clipText(manager.name, CAP.brandName)!,
    citations: [...(ids.citations ?? [])],
  };
}
