// POST /api/checks (F1): resolve the brand, rank insiders x paths, persist the check and
// its routes with DEMO_TIMING deadlines (createCheckWithRoutes), then emit the board
// skeleton: check.created -> ai.step(parseTarget)? -> ai.step(matchEvidence)? ->
// insider.found* -> route.ranked* -> check.status(waiting).
//
// The two AI steps are shown on the board ("what the AI did"). Either call failing never
// blocks the check: its step is simply not emitted (we never claim work that didn't happen).
import type { AiStepDetail, CreateCheckRequest } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { findBrandByNameOrDomain, findManagerByNameOrDomain, getBrand, getBrandFamilyIds, getCreator, setActiveCheckId } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { BrandRow, EvidenceRow } from "@/lib/db/types";
import { ageInDays } from "@/lib/graph";
import { isLlmError, matchEvidence, parseTarget, type Target } from "@/lib/llm";
import { emitAiStep, plural, withAiSource } from "./ai-steps";
import { createCheckWithRoutes } from "./checks";
import { emit } from "./emit";
import { ApiFailure } from "./errors";
import { takeCheckSlot } from "./limits";
import { buildMatchCandidates, matchReason } from "./match-candidates";
import { buildBrandRef } from "./synthesis-input";
import { buildGraph, checkInfo, insiderContext, insiderView, routeView, targetBrand } from "./views";
import type { AiStepSource } from "@/lib/api/contracts";

const UNKNOWN_BRAND = "We don't know anyone who has worked with that brand yet. Try Lumen Skincare.";

export interface ResolvedBrand {
  brand: BrandRow;
  /** The model's reading of what was typed (null when the call failed or was skipped). */
  parse: { target: Target; source: AiStepSource } | null;
}

async function tryParse(text: string, goal: string): Promise<{ target: Target; source: AiStepSource | null } | { error: unknown }> {
  try {
    const { value, source } = await withAiSource(() => parseTarget({ target: text, goal }));
    return { target: value, source };
  } catch (err) {
    return { error: err };
  }
}

/**
 * Always asks parseTarget how it reads the typed text (shown as an AI step). An exact
 * name/domain match in the DB still wins and needs no model; otherwise the model's
 * normalised brand/domain is matched again.
 */
export async function resolveBrandWithParse(db: Db, text: string, goal: string): Promise<ResolvedBrand> {
  const direct = findBrandByNameOrDomain(db, text);
  const parsed = await tryParse(text, goal);
  if ("error" in parsed) {
    if (direct) return { brand: direct, parse: null };
    const err = parsed.error;
    if (isLlmError(err) && err.code !== "demo_miss" && err.code !== "invalid_input") {
      throw new ApiFailure("llm_unavailable", "We couldn't read that brand right now. Try the exact brand name.");
    }
    throw new ApiFailure("not_found", UNKNOWN_BRAND);
  }
  const { target, source } = parsed;
  const found =
    direct ?? findBrandByNameOrDomain(db, target.brand) ?? (target.domain ? findBrandByNameOrDomain(db, target.domain) : undefined);
  if (!found) throw new ApiFailure("not_found", UNKNOWN_BRAND);
  return { brand: found, parse: source ? { target, source } : null };
}

const UNKNOWN_MANAGER = "We don't know anyone who has worked with that manager yet. Try Starpath Talent Group.";

/**
 * Managers feature: exact manager name/domain match only, no model call. The manager prompts
 * (parseTarget / matchEvidence for managers) belong to llm-engineer; until they exist no AI
 * step is claimed for a manager check.
 */
export function resolveManager(db: Db, text: string): ResolvedBrand {
  const found = findManagerByNameOrDomain(db, text);
  if (!found) throw new ApiFailure("not_found", UNKNOWN_MANAGER);
  return { brand: found, parse: null };
}

/** Kept for callers that only need the brand. */
export async function resolveBrand(db: Db, text: string, goal: string): Promise<BrandRow> {
  return (await resolveBrandWithParse(db, text, goal)).brand;
}

/** "Read “Lumen Skincare” as lumenskincare.example (skincare brand), agency Glow Agency". */
export function parseSummary(db: Db, typed: string, target: Target, brand: BrandRow): string {
  const family = getBrandFamilyIds(db, brand.id)
    .filter((id) => id !== brand.id)
    .map((id) => getBrand(db, id))
    .filter((b): b is BrandRow => Boolean(b));
  const related = family.map((b) => `${b.kind === "agency" ? "agency" : "client brand"} ${b.name}`).join(", ");
  const where = target.domain ? `${target.domain} (${target.category} ${target.kind})` : `${target.brand} (${target.category} ${target.kind})`;
  return `Read “${typed.trim().slice(0, 60)}” as ${where}${related ? `, ${related}` : ""}`;
}

const TYPE_WORD: Record<EvidenceRow["type"], string> = { invoice: "invoice", email: "email thread", post: "post", answer: "answer", contract: "contract" };

/** One matched record for the strip, private-safe: "Judge B's invoice, 40 days ago". */
function matchedLine(db: Db, e: EvidenceRow, now: Date): string {
  const who = getCreator(db, e.creator_id)?.name ?? "Someone";
  const days = Math.floor(ageInDays(e.last_at, now));
  const ago = !Number.isFinite(days) || days < 1 ? "recently" : days === 1 ? "yesterday" : `${days} days ago`;
  return `${who}'s ${TYPE_WORD[e.type]}, ${ago}`;
}

/** matchEvidence over the routed insiders' records -> ai.step. Failures skip the step. */
async function matchStep(db: Db, checkId: string, brand: BrandRow, insiderIds: string[], now: Date): Promise<void> {
  const ref = buildBrandRef(db, brand.id);
  const candidates = buildMatchCandidates(db, insiderIds);
  if (!ref || candidates.length === 0) return;
  let result;
  try {
    result = await withAiSource(() => matchEvidence(ref, candidates));
  } catch (err) {
    console.error(`[ai] check ${checkId}: matchEvidence skipped (${isLlmError(err) ? err.code : "error"})`);
    return;
  }
  if (!result.source) return;
  const byId = new Map(
    (db.prepare(`SELECT * FROM evidence WHERE id IN (${candidates.map(() => "?").join(",")})`).all(...candidates.map((c) => c.id)) as EvidenceRow[]).map(
      (e) => [e.id, e],
    ),
  );
  const matched = result.value.filter((m) => m.matches);
  const details: AiStepDetail[] = matched.flatMap((m) => {
    const e = byId.get(m.candidateId);
    // m.reason (model free text) is never shown: see matchReason.
    return e ? [{ text: matchedLine(db, e, now), reason: matchReason(m.relation, ref) }] : [];
  });
  const names = [ref.name, ...(ref.related ?? []).map((r) => r.name)].join(" or ");
  emitAiStep(
    db,
    checkId,
    {
      id: "ai_match",
      step: "matchEvidence",
      source: result.source,
      summary: `Matched ${matched.length} of ${plural(candidates.length, "record")} to ${names}`,
      details,
    },
    now,
  );
}

export async function createCheck(db: Db, req: CreateCheckRequest, now: Date = new Date()): Promise<string> {
  const isManager = req.kind === "manager";
  const { brand, parse } = isManager ? resolveManager(db, req.brand) : await resolveBrandWithParse(db, req.brand, req.goal);
  takeCheckSlot(); // only real checks count against the per-process cap
  const { check, routes } = createCheckWithRoutes(db, {
    requesterId: SEED_IDS.requester,
    brandId: brand.id,
    goal: req.goal,
    offerText: req.offerText?.trim() ? req.offerText.trim() : null,
    now,
  });
  // Judges' phones follow this check from now on (callers are presenter-only).
  setActiveCheckId(db, check.id);
  const ts = now.toISOString();
  const ctx = insiderContext(db, brand.id, now);
  emit(db, check.id, "check.created", {
    check: checkInfo(db, check, "finding_insiders"),
    target: targetBrand(db, brand.id),
    graph: buildGraph(db, check, ctx),
  }, ts);
  if (parse) {
    emitAiStep(db, check.id, { id: "ai_parse", step: "parseTarget", source: parse.source, summary: parseSummary(db, req.brand, parse.target, brand) }, now);
  }
  if (!isManager) await matchStep(db, check.id, brand, routes.map((r) => r.insider_id), now);
  for (const r of routes) {
    const ins = insiderView(db, r.insider_id, ctx);
    if (ins) emit(db, check.id, "insider.found", { insider: ins }, ts);
  }
  routes.forEach((r, i) => emit(db, check.id, "route.ranked", { route: routeView(db, r, i + 1) }, ts));
  emit(db, check.id, "check.status", { status: "running", stage: "waiting_for_answers" }, ts);
  return check.id;
}
