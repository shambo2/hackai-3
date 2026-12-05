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
import type {
  CheckOfferInput,
  DraftIntroInput,
  EvidenceCandidate,
  ParseTargetInput,
  SynthesizeBriefInput,
  BrandRef,
} from "./schemas";

interface MatchRule {
  matchAny?: string[];
  matchAll?: string[];
}

interface Placeholder {
  id: string;
  pool: string;
  matchAny: string[];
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
 * Map fixture placeholder ids to real input ids: exact id if present, else the
 * first unused row in the pool whose content (id excluded) contains a keyword.
 */
export function buildIdRemap(
  placeholders: Placeholder[],
  pools: Record<string, Array<{ id: string }>>,
): Map<string, string> {
  const remap = new Map<string, string>();
  const used = new Set<string>();
  const allIds = new Set(Object.values(pools).flatMap((p) => p.map((r) => r.id)));
  for (const ph of placeholders) {
    if (allIds.has(ph.id)) {
      remap.set(ph.id, ph.id);
      used.add(ph.id);
    }
  }
  for (const ph of placeholders) {
    if (remap.has(ph.id)) continue;
    const pool = pools[ph.pool] ?? [];
    const hit = pool.find((row) => {
      if (used.has(row.id) || placeholders.some((p) => p.id === row.id)) return false;
      const { id: _omit, ...rest } = row as Record<string, unknown>;
      void _omit;
      const text = lc(rest);
      return ph.matchAny.some((k) => text.includes(k.toLowerCase()));
    });
    if (hit) {
      remap.set(ph.id, hit.id);
      used.add(hit.id);
    }
  }
  return remap;
}

function remapCitations<T extends { citations: string[] }>(items: T[], remap: Map<string, string>): T[] {
  return items.map((it) => ({
    ...it,
    citations: [...new Set(it.citations.map((c) => remap.get(c) ?? c))],
  }));
}

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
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

export function demoSynthesizeBrief(input: SynthesizeBriefInput): unknown {
  const entry = findEntry(synthesizeBriefFx.entries, lc(input));
  if (!entry) return undefined;
  const remap = buildIdRemap(entry.placeholders, { answers: input.answers, evidence: input.evidence });
  const mutual = input.context?.mutualName?.trim() || "A mutual friend";
  const filled = fillTemplate(clone(entry.output), { mutual, mutualFirst: firstName(mutual) });
  return { items: remapCitations(filled.items, remap) };
}

export function demoCheckOffer(input: CheckOfferInput): unknown {
  const entry = findEntry(checkOfferFx.entries, input.offerText);
  if (!entry) return undefined;
  const remap = buildIdRemap(entry.placeholders, { answers: input.answers, publicFacts: input.publicFacts });
  return { claims: remapCitations(clone(entry.output).claims, remap) };
}

export function demoDraftIntro(input: DraftIntroInput): unknown {
  const entry = findEntry(draftIntroFx.entries, input.goal);
  if (!entry) return undefined;
  return fillTemplate(clone(entry.output), {
    requester: input.requester.name,
    requesterFirst: firstName(input.requester.name),
    mutual: input.mutual.name,
    mutualFirst: firstName(input.mutual.name),
    insider: input.insider.name,
    insiderFirst: firstName(input.insider.name),
    goal: input.goal,
  });
}
