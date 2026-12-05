/**
 * DEMO_MODE fixture resolution. Pure and deterministic: no network, no clock.
 * Each resolver returns the wrapped output object (same shape the model would
 * return) or `undefined` on a miss; the engine validates it with the call's
 * zod schema and turns a miss into LlmError("demo_miss").
 */
import checkOfferFx from "./demo-fixtures/checkOffer.json";
import designQuestionsFx from "./demo-fixtures/designQuestions.json";
import draftIntroFx from "./demo-fixtures/draftIntro.json";
import matchEvidenceFx from "./demo-fixtures/matchEvidence.json";
import parseTargetFx from "./demo-fixtures/parseTarget.json";
import synthesizeBriefFx from "./demo-fixtures/synthesizeBrief.json";
import { DEMO_IDS, DEMO_UNSOURCED_ID } from "./demo-ids";
import {
  INTRO_MAX_WORDS,
  wordCount,
  type AnswerForLlm,
  type BrandRef,
  type BriefItem,
  type CheckOfferInput,
  type DraftIntroInput,
  type EvidenceCandidate,
  type OfferClaim,
  type ParseTargetInput,
  type SynthesizeBriefInput,
} from "./schemas";

interface MatchRule {
  matchAny?: string[];
  matchAll?: string[];
}

interface Placeholder {
  id: string;
  pool: string;
  matchAny: string[];
  /** Marks the placeholder for the live insider answer (Judge B). */
  live?: boolean;
}

function lc(v: unknown): string {
  return (typeof v === "string" ? v : JSON.stringify(v ?? "")).toLowerCase();
}

export function ruleMatches(rule: MatchRule, haystack: string): boolean {
  const h = haystack.toLowerCase();
  if (rule.matchAll && !rule.matchAll.every((k) => h.includes(k.toLowerCase()))) return false;
  if (rule.matchAny && !rule.matchAny.some((k) => h.includes(k.toLowerCase()))) return false;
  return Boolean(rule.matchAll?.length || rule.matchAny?.length);
}

function findEntry<E extends MatchRule>(entries: E[], haystack: string): E | undefined {
  return entries.find((e) => ruleMatches(e, haystack));
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Replace {{var}} in every string of a JSON value. Unknown vars become "". */
export function fillTemplate<T>(value: T, vars: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => vars[k] ?? "");
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

/**
 * Map fixture placeholder ids to real input ids. Resolution order:
 *   1. exact id present in a pool;
 *   2. `live` placeholders: a row whose id is in `liveIds` (explicit, preferred; newest wins);
 *   3. keyword match on row content (id excluded), first unused row, placeholder order;
 *   4. `live` placeholders, only when the caller gave no explicit live ids: the newest
 *      (last) unused row of the pool that is not itself a placeholder id. Callers order
 *      answers oldest-first (listAnswersForBrands), so this is the answer given last.
 * A row is never used twice. Unmapped placeholders stay as-is (grounding drops them).
 */
export function buildIdRemap(
  placeholders: Placeholder[],
  pools: Record<string, Array<{ id: string }>>,
  liveIds?: ReadonlySet<string>,
): Map<string, string> {
  const remap = new Map<string, string>();
  const used = new Set<string>();
  const allIds = new Set(Object.values(pools).flatMap((p) => p.map((r) => r.id)));
  const placeholderIds = new Set(placeholders.map((p) => p.id));
  const free = (row: { id: string }) => !used.has(row.id) && !placeholderIds.has(row.id);
  const take = (ph: Placeholder, row: { id: string } | undefined) => {
    if (!row) return;
    remap.set(ph.id, row.id);
    used.add(row.id);
  };

  for (const ph of placeholders) {
    if (allIds.has(ph.id)) {
      remap.set(ph.id, ph.id);
      used.add(ph.id);
    }
  }
  if (liveIds) {
    for (const ph of placeholders) {
      if (!ph.live || remap.has(ph.id)) continue;
      take(ph, [...(pools[ph.pool] ?? [])].reverse().find((row) => free(row) && liveIds.has(row.id)));
    }
  }
  for (const ph of placeholders) {
    if (remap.has(ph.id) || (ph.live && liveIds)) continue;
    const pool = pools[ph.pool] ?? [];
    take(
      ph,
      pool.find((row) => {
        if (!free(row)) return false;
        const { id: _omit, ...rest } = row as Record<string, unknown>;
        void _omit;
        const text = lc(rest);
        return ph.matchAny.some((k) => text.includes(k.toLowerCase()));
      }),
    );
  }
  if (!liveIds) {
    for (const ph of placeholders) {
      if (!ph.live || remap.has(ph.id)) continue;
      take(ph, [...(pools[ph.pool] ?? [])].reverse().find(free));
    }
  }
  return remap;
}

/** Explicit live answer ids from the input, or undefined when the caller gave none. */
export function explicitLiveIds(answers: AnswerForLlm[], contextIds?: readonly string[]): Set<string> | undefined {
  const flagged = answers.some((a) => a.live === true || a.live === false);
  if (!flagged && contextIds === undefined) return undefined;
  return new Set([...(contextIds ?? []), ...answers.filter((a) => a.live === true).map((a) => a.id)]);
}

const NAME_TITLES = new Set(["judge", "dr", "mr", "mrs", "ms", "mx", "prof", "sir", "dame"]);

/** Short form of a name for a friendly greeting: "Sam Rivera" -> "Sam", but "Judge A",
 *  "Dr. Lee" or "Ana B." keep the full name (a title or an initial is not a first name). */
export function shortName(name: string | null | undefined): string {
  const tokens = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "";
  const first = tokens[0].replace(/\.$/, "").toLowerCase();
  if (tokens.length > 1 && (NAME_TITLES.has(first) || tokens.slice(1).some((t) => t.replace(/\.$/, "").length <= 1))) {
    return tokens.join(" ");
  }
  return tokens[0];
}

/** Short names for several people; anyone whose short name collides with another's gets the full name. */
export function distinctShortNames(names: string[]): string[] {
  const short = names.map(shortName);
  return short.map((s, i) =>
    short.some((o, j) => j !== i && o.toLowerCase() === s.toLowerCase() && names[j].trim() !== names[i].trim())
      ? names[i].trim()
      : s,
  );
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 3).trimEnd()}...`;
}

function present(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return clip(String(v), 60);
}

/** "46-75 days (net-60)" -> "in 46-75 days (net-60)"; 60 -> "in 60 days"; "" when unknown. */
export function daysPhrase(days: string | number | null | undefined): string {
  const d = present(days);
  if (!d) return "";
  if (/^\d+(\.\d+)?$/.test(d)) return `in ${d} days`;
  return `in ${d.charAt(0).toLowerCase()}${d.slice(1)}`;
}

/** Largest number in a days answer ("30-45 days" -> 45), or null. */
function maxDays(days: string | number | null | undefined): number | null {
  if (typeof days === "number") return days;
  const nums = (days ?? "").match(/\d+/g)?.map(Number) ?? [];
  return nums.length ? Math.max(...nums) : null;
}

function isNone(v: string | null | undefined): boolean {
  const t = (v ?? "").trim().toLowerCase();
  return !t || t === "none" || t === "no" || t === "n/a" || t === "nothing";
}

export type ContactKind = "dana" | "agency" | "affiliate" | "unsure" | "other";

export function contactKind(contact: string | null | undefined): ContactKind {
  const c = (contact ?? "").trim().toLowerCase();
  if (!c || /not sure|unsure|don'?t know|no idea|^n\/?a$/.test(c)) return "unsure";
  if (c.includes("dana") || c.includes("brand partnership")) return "dana";
  if (c.includes("affiliate")) return "affiliate";
  if (c.includes("agency") || c.includes("glow")) return "agency";
  return "other";
}

/** Same rate band as the seeded on-time insider ("$1,500-$2,000")? */
function sameRate(a: string, b: string): boolean {
  const norm = (x: string) => (x.match(/\d[\d,]*/g) ?? []).map((n) => n.replace(/,/g, "")).join("-");
  return Boolean(norm(a)) && norm(a) === norm(b);
}

/** The live insider answer the templates are filled from: the remapped live row, or the
 *  scripted rehearsal values under the placeholder id (grounding then drops those lines). */
function resolveLive(
  placeholderId: string,
  remap: Map<string, string>,
  answers: AnswerForLlm[],
  scripted: AnswerForLlm,
): AnswerForLlm {
  const liveId = remap.get(placeholderId);
  return (liveId && answers.find((a) => a.id === liveId)) || { ...scripted, id: placeholderId };
}

/** The seeded on-time insider's rate band, from the input if present. */
function seedRateOf(answers: AnswerForLlm[], remap: Map<string, string>, placeholderId: string): string {
  const row = answers.find((a) => a.id === remap.get(placeholderId));
  const rate = (row?.rateRange ?? "").replace(/\s+per\s+\w+$/i, "").trim();
  return clip(rate || "$1,500-$2,000", 40);
}

// ------------------------------------------------------------------ resolvers

export function demoParseTarget(input: ParseTargetInput): unknown {
  const entry = findEntry(parseTargetFx.entries, lc(input.target));
  if (!entry) return undefined;
  const out = clone(entry.output);
  if (input.goal && input.goal.trim()) out.goal = input.goal.trim();
  return out;
}

export function demoDesignQuestions(input: { brand: BrandRef; goal: string }): unknown {
  const entry = findEntry(designQuestionsFx.entries, lc([input.brand.name, input.brand.domain ?? ""].join(" ")));
  return entry ? clone(entry.output) : undefined;
}

export function demoMatchEvidence(input: { brand: BrandRef; candidates: EvidenceCandidate[] }): unknown {
  const brandText = lc([input.brand.name, input.brand.domain ?? "", ...(input.brand.related ?? []).map((r) => r.name)].join(" "));
  const entry = findEntry(matchEvidenceFx.entries, brandText);
  if (!entry) return undefined;
  return {
    matches: input.candidates.map((c) => {
      const t = c.text.toLowerCase();
      const relation = entry.agencyAliases.some((a) => t.includes(a))
        ? "agency"
        : entry.brandAliases.some((a) => t.includes(a))
          ? "brand"
          : "none";
      return {
        candidateId: c.id,
        matches: relation !== "none",
        relation,
        reason: entry.reasons[relation],
      };
    }),
  };
}

type BriefTemplates = (typeof synthesizeBriefFx.entries)[number]["templates"];

interface DraftItem {
  kind: BriefItem["kind"];
  text: string;
  citations: string[];
}

/**
 * Deterministic DEMO_MODE brief. Lines about the live insider are filled from her actual
 * answer fields (rate, days to pay, contact, again, red flags, note) and cite her answer id;
 * lines about the seeded answers/evidence are fixed. Every line has >= 1 citation, and a line
 * cites the live answer only when its text uses something she said. Exactly one line cites
 * DEMO_UNSOURCED_ID (no such row exists) so grounding visibly removes it.
 */
export function buildDemoBrief(
  t: BriefTemplates,
  live: AnswerForLlm,
  ids: { seedOk: string; seedLate: string; lumenInvoice: string; glowInvoice: string; lumenEmail: string },
  vars: { mutual: string; seedRate: string },
): BriefItem[] {
  const items: DraftItem[] = [];
  const L = live.id;
  const fill = (tpl: string, extra: Record<string, string> = {}) =>
    clip(fillTemplate(tpl, { ...vars, ...extra }), 300);

  // 1. rate
  const rate = present(live.rateRange);
  if (!rate) {
    items.push({ kind: "ask_for", text: fill(t.rate.none), citations: [ids.lumenInvoice, ids.seedOk] });
  } else {
    const tpl = sameRate(rate, vars.seedRate) ? t.rate.same : t.rate.other;
    items.push({ kind: "ask_for", text: fill(tpl, { rate }), citations: [L, ids.lumenInvoice, ids.seedOk] });
  }

  // 2. contact (skipped tap: fall back to the email thread, never claim she was unsure)
  if (!present(live.contact)) {
    items.push({ kind: "contact", text: fill(t.contact.none), citations: [ids.lumenEmail] });
  } else {
    const ck = contactKind(live.contact);
    const notAgency = /not (the )?(agency|glow)/i.test(live.note ?? "") ? ", not Glow Agency" : "";
    const contactCites = ck === "dana" || ck === "unsure" ? [L, ids.lumenEmail] : [L];
    items.push({
      kind: "contact",
      text: fill(t.contact[ck], { contact: clip(live.contact ?? "", 80), notAgency }),
      citations: contactCites,
    });
  }

  // 3. the conflict line (always present; cites both sides when the live answer adds a side)
  const days = daysPhrase(live.daysToPay);
  const paidClause = days ? `was paid ${days} and ` : "";
  if (live.again) {
    items.push({ kind: "red_flag", text: fill(t.conflict[live.again], { paidClause }), citations: [L, ids.seedLate] });
  } else if (days) {
    items.push({ kind: "red_flag", text: fill(t.conflict.unknownWithDays, { days }), citations: [L, ids.seedLate] });
  } else {
    items.push({ kind: "red_flag", text: fill(t.conflict.unknown), citations: [ids.seedLate, ids.glowInvoice] });
  }

  // 4. payment terms (cite the live answer only if she reported a long wait or late pay)
  const lateFlag = /late/i.test(live.redFlags ?? "");
  const longWait = (maxDays(live.daysToPay) ?? 0) > 30;
  items.push({
    kind: "ask_for",
    text: fill(t.terms),
    citations: longWait || lateFlag ? [L, ids.seedLate, ids.glowInvoice] : [ids.seedLate, ids.glowInvoice],
  });

  // 4b. one plausible line with no real source (cites DEMO_UNSOURCED_ID). Grounding always
  //     drops it as unknown_source: the visible "AI drafts, code removes" moment.
  items.push({
    kind: t.unsourced.kind as BriefItem["kind"],
    text: fill(t.unsourced.text),
    citations: [DEMO_UNSOURCED_ID],
  });

  // 5. seeded agency warning (unchanged content)
  items.push({ kind: "avoid", text: fill(t.avoid), citations: [ids.seedLate, ids.glowInvoice] });

  // 6. her red flags, if any
  if (!isNone(live.redFlags)) {
    const rf = (live.redFlags ?? "").toLowerCase();
    const tpl = rf.includes("late")
      ? t.redFlag.late
      : rf.includes("scope")
        ? t.redFlag.scope
        : rf.includes("usage")
          ? t.redFlag.usage
          : t.redFlag.other;
    items.push({ kind: "red_flag", text: fill(tpl, { redFlags: clip(live.redFlags ?? "", 120) }), citations: [L] });
  }

  // 7. opener through the mutual, leaning on the live answer
  items.push({ kind: "opener", text: fill(t.opener), citations: [L] });

  return items.map((i) => ({ ...i, citations: [...new Set(i.citations)] }));
}

export function demoSynthesizeBrief(input: SynthesizeBriefInput): unknown {
  const entry = findEntry(synthesizeBriefFx.entries, lc(input));
  if (!entry) return undefined;
  const liveIds = explicitLiveIds(input.answers, input.context?.liveAnswerIds);
  const remap = buildIdRemap(entry.placeholders, { answers: input.answers, evidence: input.evidence }, liveIds);
  const id = (k: string) => remap.get(k) ?? k;
  const live = resolveLive(DEMO_IDS.answers.judgeB, remap, input.answers, entry.scriptedLive as AnswerForLlm);
  const mutual = input.context?.mutualName?.trim() || "A mutual friend";
  return {
    items: buildDemoBrief(
      entry.templates,
      live,
      {
        seedOk: id(DEMO_IDS.answers.seedOk),
        seedLate: id(DEMO_IDS.answers.seedLate),
        lumenInvoice: id(DEMO_IDS.evidence.lumenInvoice),
        glowInvoice: id(DEMO_IDS.evidence.glowInvoiceLate),
        lumenEmail: id(DEMO_IDS.evidence.lumenEmail),
      },
      { mutual: clip(mutual, 80), seedRate: seedRateOf(input.answers, remap, DEMO_IDS.answers.seedOk) },
    ),
  };
}

/**
 * Deterministic DEMO_MODE offer check for the rehearsed scam-ish offer. Claims that lean on
 * the live insider answer are filled from her actual fields and cite her id only when used.
 */
export function demoCheckOffer(input: CheckOfferInput): unknown {
  const entry = findEntry(checkOfferFx.entries, input.offerText);
  if (!entry) return undefined;
  const t = entry.templates;
  const liveIds = explicitLiveIds(input.answers);
  const remap = buildIdRemap(entry.placeholders, { answers: input.answers, publicFacts: input.publicFacts }, liveIds);
  const id = (k: string) => remap.get(k) ?? k;
  const scripted = synthesizeBriefFx.entries[0].scriptedLive as AnswerForLlm;
  const live = resolveLive(DEMO_IDS.answers.judgeB, remap, input.answers, scripted);
  const L = live.id;
  const seedOk = id(DEMO_IDS.answers.seedOk);
  const seedLate = id(DEMO_IDS.answers.seedLate);
  const seedRate = seedRateOf(input.answers, remap, DEMO_IDS.answers.seedOk);
  const fill = (tpl: string, extra: Record<string, string> = {}) => clip(fillTemplate(tpl, { seedRate, ...extra }), 240);

  const rate = present(live.rateRange);
  const days = daysPhrase(live.daysToPay);
  const dana = contactKind(live.contact) === "dana";

  const claims: OfferClaim[] = [
    {
      claim: t.domain.claim,
      status: "contradicted",
      citations: [id(DEMO_IDS.publicFacts.lumenDomain), id(DEMO_IDS.publicFacts.offerDomainAge)],
      reason: fill(t.domain.reason),
    },
    rate
      ? {
          claim: t.rate.claim,
          status: "unverified",
          citations: [L, seedOk],
          reason: fill(sameRate(rate, seedRate) ? t.rate.same : t.rate.other, { rate }),
        }
      : { claim: t.rate.claim, status: "unverified", citations: [seedOk], reason: fill(t.rate.none) },
    {
      claim: t.terms.claim,
      status: "contradicted",
      citations: days ? [L, seedLate] : [seedLate],
      reason: fill(days ? t.terms.withDays : t.terms.none, { days }),
    },
    {
      claim: t.fee.claim,
      status: "contradicted",
      citations: [id(DEMO_IDS.publicFacts.lumenNoFees)],
      reason: fill(t.fee.reason),
    },
    {
      claim: t.approval.claim,
      status: "unverified",
      citations: dana ? [L] : [],
      reason: fill(dana ? t.approval.dana : t.approval.other),
    },
    { claim: t.deadline.claim, status: "unverified", citations: [], reason: fill(t.deadline.reason) },
  ];
  return { claims };
}

export function demoDraftIntro(input: DraftIntroInput): unknown {
  const entry = findEntry(draftIntroFx.entries, input.goal);
  if (!entry) return undefined;
  const [requesterFirst, mutualFirst, insiderFirst] = distinctShortNames([
    input.requester.name,
    input.mutual.name,
    input.insider.name,
  ]).map((n) => clip(n, 60));
  const vars = {
    requester: input.requester.name,
    requesterFirst,
    mutual: input.mutual.name,
    mutualFirst,
    insider: input.insider.name,
    insiderFirst,
    goal: input.goal,
  };
  const full = fillTemplate(clone(entry.output), vars);
  // Very long names could push the full body to the 90-word limit; use the short variant then.
  return wordCount(full.body) < INTRO_MAX_WORDS ? full : fillTemplate(clone(entry.short), vars);
}
