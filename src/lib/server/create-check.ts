// POST /api/checks (F1): resolve the brand, rank insiders x paths, persist the check and
// its routes with DEMO_TIMING deadlines (createCheckWithRoutes), then emit the board
// skeleton: check.created -> insider.found* -> route.ranked* -> check.status(waiting).
import type { CreateCheckRequest } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { findBrandByNameOrDomain, setActiveCheckId } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { BrandRow } from "@/lib/db/types";
import { isLlmError, parseTarget } from "@/lib/llm";
import { createCheckWithRoutes } from "./checks";
import { emit } from "./emit";
import { ApiFailure } from "./errors";
import { takeCheckSlot } from "./limits";
import { buildGraph, checkInfo, insiderContext, insiderView, routeView, targetBrand } from "./views";

const UNKNOWN_BRAND = "We don't know anyone who has worked with that brand yet. Try Lumen Skincare.";

/** Exact name/domain match first (no LLM); else parseTarget to normalise free text, then match again. */
export async function resolveBrand(db: Db, text: string, goal: string): Promise<BrandRow> {
  const direct = findBrandByNameOrDomain(db, text);
  if (direct) return direct;
  let target;
  try {
    target = await parseTarget({ target: text, goal });
  } catch (err) {
    if (isLlmError(err) && err.code !== "demo_miss" && err.code !== "invalid_input") {
      throw new ApiFailure("llm_unavailable", "We couldn't read that brand right now. Try the exact brand name.");
    }
    throw new ApiFailure("not_found", UNKNOWN_BRAND);
  }
  const found = findBrandByNameOrDomain(db, target.brand) ?? (target.domain ? findBrandByNameOrDomain(db, target.domain) : undefined);
  if (!found) throw new ApiFailure("not_found", UNKNOWN_BRAND);
  return found;
}

export async function createCheck(db: Db, req: CreateCheckRequest, now: Date = new Date()): Promise<string> {
  const brand = await resolveBrand(db, req.brand, req.goal);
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
  for (const r of routes) {
    const ins = insiderView(db, r.insider_id, ctx);
    if (ins) emit(db, check.id, "insider.found", { insider: ins }, ts);
  }
  routes.forEach((r, i) => emit(db, check.id, "route.ranked", { route: routeView(db, r, i + 1) }, ts));
  emit(db, check.id, "check.status", { status: "running", stage: "waiting_for_answers" }, ts);
  return check.id;
}
