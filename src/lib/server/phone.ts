// Phone pages (F5): token resolution for /f, /a and /api/routes/[token]/..., plus the
// MutualPage / InsiderPage bodies. A token is a route token (token_mutual for /f and
// forward, token_insider for /a and answer) or a judge's creator token from /api/join,
// which resolves to that judge's newest route in the matching role (A = mutual, B = insider).
import { ANSWER_QUESTION_ORDER, MANAGER_ANSWER_QUESTION_ORDER, MANAGER_COMMISSION_OPTIONS, type InsiderPage, type JudgeSlot, type MutualPage, type PhoneKind } from "@/lib/api/contracts";
import type { Question } from "@/lib/llm/schemas";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import type { Db } from "@/lib/db/open";
import {
  getBrand,
  getCheck,
  getCreator,
  getCreatorByToken,
  getActiveCheckId,
  getRouteForRoleInCheck,
  getRouteByInsiderToken,
  getRouteByMutualToken,
} from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import type { CreatorRow, RouteRow } from "@/lib/db/types";
import { designQuestions, isLlmError } from "@/lib/llm";
import { emitAiStep, hasAiStep, withAiSource } from "./ai-steps";
import { mutualIdOf } from "./checks";
import { notFound } from "./errors";
import { fallbackIntro, introForRoute } from "./intro";
import { buildBrandRef, buildDraftIntroInput } from "./synthesis-input";
import { creatorName, personCard, whySentence } from "./views";

export type PhoneRole = "mutual" | "insider";

/** Token shape accepted anywhere (route tokens and creator tokens are both newToken()). */
export const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export const SLOT_CREATOR: Record<JudgeSlot, string> = { A: SEED_IDS.judgeA, B: SEED_IDS.judgeB };
const SLOT_ROLE: Record<JudgeSlot, PhoneRole> = { A: "mutual", B: "insider" };

export function slotOfCreator(id: string): JudgeSlot | null {
  return id === SEED_IDS.judgeA ? "A" : id === SEED_IDS.judgeB ? "B" : null;
}

/** A judge's route in the ACTIVE check only (never an older or foreign check). */
export function activeRouteForJudge(db: Db, judgeId: string, role: PhoneRole): RouteRow | undefined {
  const active = getActiveCheckId(db);
  return active ? getRouteForRoleInCheck(db, active, judgeId, role) : undefined;
}

export type Resolved = { kind: "route"; route: RouteRow } | { kind: "waiting"; judge: CreatorRow };

/** Route (or a waiting judge) for a phone token in `role`. Throws not_found for anything else. */
export function resolvePhoneToken(db: Db, token: string, role: PhoneRole): Resolved {
  if (!TOKEN_RE.test(token)) throw notFound("Link");
  const route = role === "mutual" ? getRouteByMutualToken(db, token) : getRouteByInsiderToken(db, token);
  if (route) return { kind: "route", route };
  const judge = getCreatorByToken(db, token);
  const slot = judge ? slotOfCreator(judge.id) : null;
  if (!judge || !slot || SLOT_ROLE[slot] !== role) throw notFound("Link");
  const own = activeRouteForJudge(db, judge.id, role);
  return own ? { kind: "route", route: own } : { kind: "waiting", judge };
}

/** The phone pages' check kind, from the target row (never from the goal text). */
export function phoneKind(brand: { kind: string } | undefined): PhoneKind {
  return brand?.kind === "manager" ? "manager" : "brand";
}

// ---------------------------------------------------------------- /api/f/[token]

export async function mutualPage(db: Db, token: string): Promise<MutualPage> {
  const r = resolvePhoneToken(db, token, "mutual");
  if (r.kind === "waiting") return { state: "waiting", you: { name: creatorName(db, r.judge.id) } };
  const route = r.route;
  const check = getCheck(db, route.check_id);
  const mutualId = mutualIdOf(route);
  if (!check || !mutualId) throw notFound("Link");
  const state = route.status === "pending" ? "open" : route.status === "forwarded" || route.status === "answered" ? "forwarded" : "closed";
  const target = getBrand(db, check.brand_id);
  const input = buildDraftIntroInput(db, route.id);
  const intro = (await introForRoute(db, route.id)) ?? (input ? fallbackIntro(input) : { subject: "Quick intro", body: "Could you introduce us?" });
  return {
    state,
    you: { name: creatorName(db, mutualId) },
    requester: personCard(getCreator(db, check.requester_id)),
    insider: personCard(getCreator(db, route.insider_id)),
    brand: { name: (target?.name ?? "the brand").slice(0, FIELD_CAPS.brandName), kind: phoneKind(target) },
    goal: check.goal.slice(0, FIELD_CAPS.goal),
    why: whySentence(db, route.insider_id, check.brand_id),
    intro,
  };
}

// ---------------------------------------------------------------- /api/a/[token]

/** Used when designQuestions fails (no key, demo_miss): the rehearsed one-tap set. */
export function defaultQuestions(brandName: string, requesterName: string): Question[] {
  return orderQuestions([
    { id: "rate", field: "rate_range", label: `What did ${brandName} pay per post?`.slice(0, 120), options: ["Under $500", "$500-$1,500", "$1,500-$2,000", "$2,000+"] },
    { id: "pay", field: "days_to_pay", label: "How long did they take to pay?", options: ["Under 30 days", "30-45 days", "46-75 days (net-60)", "75+ days"] },
    { id: "who", field: "contact", label: `Who should ${requesterName} ask for?`.slice(0, 120), options: ["The brand's partnerships team", "Their agency", "Not sure"] },
    { id: "again", field: "again", label: "Would you work with them again?", options: ["yes", "no", "unsure"] },
  ]);
}

/**
 * Managers feature: the one-tap set for a manager check (no model call yet; llm-engineer owns a
 * manager designQuestions). Commission is the one required tap. Max 5 questions.
 */
export function defaultManagerQuestions(managerName: string): Question[] {
  return orderQuestions(
    [
      { id: "commission", field: "commission_range", label: `What cut did ${managerName} take?`.slice(0, 120), options: [...MANAGER_COMMISSION_OPTIONS] },
      { id: "length", field: "contract_length", label: "How long was the contract?", options: ["6 months or less", "12 months", "18 months", "24 months or more"] },
      { id: "exit", field: "exit_terms", label: "How easy was it to leave?", options: ["30 days notice, no fee", "60 days notice", "Had to pay to leave", "Could not leave early"] },
      { id: "deals", field: "deals_came_in", label: "Did they bring you paid deals?", options: ["yes", "no", "unsure"] },
      { id: "again", field: "again", label: "Would you sign with them again?", options: ["yes", "no", "unsure"] },
    ],
    MANAGER_ANSWER_QUESTION_ORDER,
  );
}

/** ANSWER_QUESTION_ORDER: rate (the one required tap), contact, then the optional rest. Stable. */
export function orderQuestions(questions: readonly Question[], order: readonly string[] = ANSWER_QUESTION_ORDER): Question[] {
  const rank = (q: Question) => {
    const i = order.indexOf(q.field);
    return i === -1 ? order.length : i;
  };
  return questions
    .map((q, i) => ({ q, i }))
    .sort((a, b) => rank(a.q) - rank(b.q) || a.i - b.i)
    .map((x) => x.q);
}

/** The model's questions for this check, plus a one-time ai.step; the rehearsed set on any failure. */
async function questionsFor(db: Db, checkId: string, brandId: string, goal: string, insiderName: string, fallback: () => Question[]): Promise<Question[]> {
  const ref = buildBrandRef(db, brandId);
  if (!ref) return fallback();
  try {
    const { value, source } = await withAiSource(() => designQuestions(ref, goal));
    const questions = orderQuestions(value).slice(0, 5);
    if (source && !hasAiStep(db, checkId, "ai_questions")) {
      emitAiStep(db, checkId, {
        id: "ai_questions",
        step: "designQuestions",
        source,
        summary: `Wrote ${questions.length} one-tap questions for ${insiderName}`,
        details: questions.map((q) => ({ text: q.label, reason: null })),
      });
    }
    return questions;
  } catch (err) {
    if (!isLlmError(err)) console.error(`[ai] check ${checkId}: designQuestions failed`);
    return fallback();
  }
}

export async function insiderPage(db: Db, token: string): Promise<InsiderPage> {
  const r = resolvePhoneToken(db, token, "insider");
  if (r.kind === "waiting") return { state: "waiting", you: { name: creatorName(db, r.judge.id) } };
  const route = r.route;
  const check = getCheck(db, route.check_id);
  if (!check) throw notFound("Link");
  const target = getBrand(db, check.brand_id);
  const brandName = target?.name ?? "the brand";
  const requester = getCreator(db, check.requester_id);
  const state = route.status === "pending" || route.status === "forwarded" ? "open" : route.status === "answered" ? "answered" : "closed";
  const kind = phoneKind(target);
  const isManager = kind === "manager";
  const questions = isManager
    ? defaultManagerQuestions(brandName)
    : await questionsFor(db, check.id, check.brand_id, check.goal, creatorName(db, route.insider_id), () =>
        defaultQuestions(brandName, requester?.name ?? "they"),
      );
  const mutualId = mutualIdOf(route);
  return {
    state,
    you: { name: creatorName(db, route.insider_id) },
    requester: personCard(requester),
    mutual: mutualId ? { name: creatorName(db, mutualId) } : null,
    brand: { name: brandName.slice(0, FIELD_CAPS.brandName), kind },
    goal: check.goal.slice(0, FIELD_CAPS.goal),
    questions,
    noteMax: FIELD_CAPS.note,
  };
}
