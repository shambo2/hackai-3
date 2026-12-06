// Managers, phase 2: "find a manager through a referral" (GET /api/managers/find).
//
// Maps DB rows into the pure inputs of src/lib/graph/managers.ts, then
//   similarCreators -> rankManagers -> bestReferralPath
// and shapes the top 3 into FindManagersResponse. Every number is computed by code and
// carries the answer ids behind it (F9). Read-only (no writes); the only AI step is the pick's referral intro.
//
// Privacy: only what answers state leaves the server (commission ranges, red-flag texts).
// This page belongs to no check, so contract terms (fees, length, notice) are never shown here: a
// contract is cited by id, its label ("Contract with Brightline Creator Management") and who
// signed at how many followers. On a check, terms show only once that client has answered on it
// (views.evidenceExcerpt / evidenceChip, DECISIONS 2026-12-06).
import {
  MANAGER_RED_FLAG_LABELS,
  type CitationSource,
  type FindManagersResponse,
  type ManagerPathHop,
  type ManagerPick,
  type ManagerReadiness,
  type ManagerShare,
} from "@/lib/api/contracts";
import { loadTieInputs } from "@/lib/db/graph-input";
import type { Db } from "@/lib/db/open";
import {
  getBrand,
  getCreator,
  listContractEvidenceIds,
  listManagerClientAnswers,
  listManagerships,
  type ManagerClientAnswerRow,
} from "@/lib/db/queries";
import type { CreatorRow } from "@/lib/db/types";
import {
  bestReferralPath,
  formatFollowers,
  rankManagers,
  similarCreators,
  type CreatorProfileInput,
  type ManagerClientAnswerInput,
  type ManagershipInput,
  type RankedManager,
  type ReferralPath,
  type ShareScore,
} from "@/lib/graph";
import { draftReferralIntro, isLlmError, type ReferralIntro } from "@/lib/llm";
import { distinctShortNames } from "@/lib/llm/demo";
import { buildReferralIntroRequest } from "./synthesis-input";
import { citationSource, splitRedFlagText } from "./views";

/** Managers returned. */
export const FIND_MANAGERS_TOP_N = 3;
const MAX_CITATIONS = 8;
/** Referral paths up to this many hops are preferred over longer ones (see refFor). */
const REFERRAL_PREFERRED_MAX_HOPS = 2;
const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

// ---------------------------------------------------------------- row -> graph input mappers

export function toCreatorProfileInput(c: Pick<CreatorRow, "id" | "niche" | "followers">): CreatorProfileInput {
  return { id: c.id, niche: c.niche, followerCount: c.followers };
}

export function toManagershipInput(m: { creator_id: string; manager_id: string; followers_at_signing: number | null }): ManagershipInput {
  return { creatorId: m.creator_id, managerId: m.manager_id, followersAtSigning: m.followers_at_signing };
}

// One red_flags text -> one flag per sentence or list item. Defined in views.ts so the citation
// excerpt shows exactly the flags these stats count.
export { splitRedFlagText };

/** deals_came_in 'yes' | 'no' | 'unsure' | skipped -> true / false / "unsure" / null. */
export function toManagerClientAnswerInput(a: ManagerClientAnswerRow): ManagerClientAnswerInput {
  return {
    id: a.id,
    creatorId: a.creator_id,
    managerId: a.manager_id,
    commissionRange: a.commission_range,
    contractLength: a.contract_length,
    exitTerms: a.exit_terms,
    again: a.again,
    dealsCameIn: a.deals_came_in === "yes" ? true : a.deals_came_in === "no" ? false : a.deals_came_in === "unsure" ? "unsure" : null,
    redFlags: splitRedFlagText(a.red_flags),
    // The answers table has no followers-at-signing column; managerships carry it.
    followersAtSigning: null,
    // One vote per client: the graph keeps each client's latest answer (created_at, then id).
    answeredAt: a.created_at,
  };
}

// ---------------------------------------------------------------- shaping

function share(s: ShareScore): ManagerShare {
  // answered: clients who answered this question (yes/no/unsure; skipped left out), the card's
  // denominator. answerIds cites exactly those answers. yes/total/share are unchanged (additive).
  return { yes: s.positive, total: s.total, share: s.share, answered: s.answered, answerIds: [...s.answeredAnswerIds] };
}

/**
 * Resolve one cited id with views.citationSource: label, role ("Client of X"), when, and an
 * excerpt built by code (answer fields, never the note; a contract says only who signed).
 * No check id (checkId null), so contract terms stay hidden here whoever has answered.
 */
function cite(db: Db, id: string, kind: CitationSource["kind"], now: Date = new Date()): CitationSource {
  return citationSource(db, null, id, now) ?? { id, kind };
}

/** Every id the picks cite, resolved once, in first-seen order (FindManagersResponse.sources). */
export function pickSources(db: Db, picks: readonly ManagerPick[], now: Date = new Date()): CitationSource[] {
  const seen = new Map<string, CitationSource>();
  const add = (id: string, kind: CitationSource["kind"] = "answer") => {
    if (seen.has(id) || seen.size >= 100) return;
    seen.set(id, cite(db, id, kind, now));
  };
  for (const p of picks) {
    p.commissionAnswerIds.forEach((id) => add(id));
    p.signAgain.answerIds.forEach((id) => add(id));
    p.dealsCameIn.answerIds.forEach((id) => add(id));
    for (const f of p.redFlags) f.answerIds.forEach((id) => add(id));
    for (const c of p.readiness?.citations ?? []) if (!seen.has(c.id) && seen.size < 100) seen.set(c.id, c);
    p.happyClient?.answerIds.forEach((id) => add(id));
    p.referral?.intro?.citations.forEach((id) => add(id));
  }
  return [...seen.values()];
}

/**
 * The readiness line, built by code. A client's signing count counts only when something
 * citable backs it: their answer (source "answer") or their contract evidence with this
 * manager (source "managership": the managership row records the signing, the contract is the
 * citable record of it). "current" counts (today's followers) are never called "at signing"
 * and have no citation, so they are left out. No backed client -> null (F9: dropped).
 */
export function readinessLine(db: Db, m: Pick<RankedManager, "managerId" | "readiness">): ManagerReadiness | null {
  if (!m.readiness) return null;
  const kept: { followers: number; citations: CitationSource[] }[] = [];
  for (const s of m.readiness.sources) {
    if (s.source === "answer" && s.answerIds.length > 0) {
      kept.push({ followers: s.followers, citations: s.answerIds.map((id) => cite(db, id, "answer")) });
    } else if (s.source === "managership") {
      const ids = listContractEvidenceIds(db, s.creatorId, m.managerId);
      if (ids.length > 0) kept.push({ followers: s.followers, citations: ids.map((id) => cite(db, id, "contract")) });
    }
  }
  if (kept.length === 0) return null;
  const counts = kept.map((k) => k.followers);
  const minFollowers = Math.min(...counts);
  const maxFollowers = Math.max(...counts);
  const lo = formatFollowers(minFollowers);
  const hi = formatFollowers(maxFollowers);
  const label = lo === hi ? lo : `${lo}-${hi}`;
  const text =
    kept.length === 1 ? `One client like you signed at ${label} followers.` : `Clients like you signed at ${label} followers.`;
  const seen = new Set<string>();
  const citations: CitationSource[] = [];
  for (const c of kept.flatMap((k) => k.citations)) {
    if (seen.has(c.id) || citations.length >= MAX_CITATIONS) continue;
    seen.add(c.id);
    citations.push(c);
  }
  return { text, minFollowers, maxFollowers, label, citations };
}

function referralHops(db: Db, ref: ReferralPath): ManagerPathHop[] {
  const nodes = ref.path.nodes;
  return nodes.map((id, i) => {
    const hop = ref.path.hops[i];
    return {
      id,
      name: getCreator(db, id)?.name ?? "Unknown",
      role: i === 0 ? "you" : i === nodes.length - 1 ? "client" : "mutual",
      tie: hop ? hop.type : null,
      tieWeight: hop ? Math.max(0, Math.min(1, hop.weight)) : null,
    };
  });
}

function happyClient(db: Db, m: RankedManager, ref: ReferralPath | null): ManagerPick["happyClient"] {
  const id = ref?.clientId ?? m.happyClientIds[0];
  if (!id) return null;
  const answerIds = ref?.answerIds.length ? ref.answerIds : (m.happyAnswerIds[id] ?? []);
  if (answerIds.length === 0) return null;
  const c = getCreator(db, id);
  return { id, name: c?.name ?? "Unknown", followers: c?.followers ?? 0, answerIds: [...answerIds] };
}

/**
 * Shown numbers come from m.allClients: every client of this manager with an answer (the set
 * the manager brief counts), one latest answer each, one denominator for every stat and one
 * citation set. Similarity (creators like you) only ranks; it never shrinks these counts.
 */
function toPick(db: Db, m: RankedManager, ref: ReferralPath | null): ManagerPick {
  const shown = m.allClients;
  return {
    rank: m.rank,
    managerId: m.managerId,
    name: getBrand(db, m.managerId)?.name ?? "Unknown manager",
    score: round4(Math.max(0, Math.min(1, m.score))),
    clientCount: m.clientIds.length,
    answerCount: shown.answerIds.length,
    // A whole percent: the inputs are option bands ("15-19%"), so a decimal would claim precision
    // the answers do not have.
    commissionPct: shown.commission.avgMidpointPct === null ? null : Math.round(shown.commission.avgMidpointPct),
    commissionAnswerIds: [...shown.commission.answerIds],
    signAgain: share(shown.again),
    dealsCameIn: share(shown.deals),
    redFlags: shown.redFlags.map((f) => ({
      kind: f.kind,
      label: MANAGER_RED_FLAG_LABELS[f.kind],
      count: f.count,
      texts: f.texts.slice(0, 10),
      answerIds: [...f.answerIds],
    })),
    readiness: readinessLine(db, m),
    happyClient: happyClient(db, m, ref),
    referral: ref
      ? {
          hops: referralHops(db, ref),
          hopCount: ref.path.hopCount,
          strength: round4(Math.max(0, Math.min(1, ref.path.effectiveStrength))),
          firstHopId: ref.path.firstHop,
          // Filled for the pick only, by draftReferralIntroFor (findManagers).
          intro: null,
        }
      : null,
  };
}

/**
 * The note for a 3-hop path (You -> friend -> their friend -> client), built by code: the friend
 * only knows the next hop, so the ask goes to the next hop, who can pass it to the client. Same
 * wording and inputs as the draftReferralIntro note (names only, first names, requester signs).
 */
export function chainReferralIntro(
  names: { requester: string; mutual: string; next: string; client: string; manager: string },
  citations: readonly string[],
): ReferralIntro {
  const [requester, mutual, next, client] = distinctShortNames([names.requester, names.mutual, names.next, names.client]);
  return {
    subject: `Intro to ${client}?`.slice(0, 100),
    body:
      `Hi ${mutual}, could you pass this to ${next}, who can pass it to ${client}? ` +
      `I'm looking for a manager and heard ${client} is with ${names.manager}. ` +
      `I'd like to hear how it's going and, if ${client} is happy to, get an intro. No pressure, thanks either way.\n\n${requester}`,
    citations: [...new Set(citations)],
  };
}

/**
 * The referral intro for one pick: requester -> first hop (the mutual) -> happy client, citing
 * the happy client's again = "yes" answers. Cached and DEMO_MODE-safe in the LLM layer. Any
 * failure returns null so the page still loads; a direct tie (no mutual) gets no intro.
 * A 3-hop path gets chainReferralIntro (asks the mutual to pass it to the next hop, not to skip
 * to a client they do not know); the LLM prompt is unchanged.
 */
export async function draftReferralIntroFor(db: Db, requesterId: string, p: ManagerPick): Promise<ReferralIntro | null> {
  const ref = p.referral;
  if (!ref || !p.happyClient || ref.hops.length < 3) return null;
  if (ref.hops.length > 3) {
    const req = buildReferralIntroRequest(db, {
      requesterId,
      mutualId: ref.hops[1].id,
      clientId: p.happyClient.id,
      managerId: p.managerId,
      citations: p.happyClient.answerIds,
    });
    const next = getCreator(db, ref.hops[2].id);
    if (!req || !next) return null;
    return chainReferralIntro(
      { requester: req.requesterName, mutual: req.mutualName, next: next.name, client: req.clientName, manager: req.managerName },
      req.citations ?? [],
    );
  }
  const req = buildReferralIntroRequest(db, {
    requesterId,
    mutualId: ref.hops[1].id,
    clientId: p.happyClient.id,
    managerId: p.managerId,
    citations: p.happyClient.answerIds,
  });
  if (!req) return null;
  try {
    return await draftReferralIntro(req);
  } catch (err) {
    console.error(`[managers] draftReferralIntro failed (${isLlmError(err) ? err.code : "error"})`);
    return null;
  }
}

/**
 * Top managers for creators like `creatorId`. Returns null for an unknown creator.
 * pickManagerId = the first manager by rank with a positive score and a referral path
 * (a manager with no reachable happy client is skipped for the pick, not hidden).
 */
export async function findManagers(db: Db, creatorId: string): Promise<FindManagersResponse | null> {
  const me = getCreator(db, creatorId);
  if (!me) return null;

  const creators = db.prepare("SELECT id, niche, followers FROM creators ORDER BY id").all() as Pick<
    CreatorRow,
    "id" | "niche" | "followers"
  >[];
  const similar = similarCreators(toCreatorProfileInput(me), creators.map(toCreatorProfileInput));
  const ranked = rankManagers(
    similar,
    listManagerships(db).map(toManagershipInput),
    listManagerClientAnswers(db).map(toManagerClientAnswerInput),
  ).filter((m) => getBrand(db, m.managerId)?.kind === "manager");

  const ties = ranked.some((m) => m.happyClientIds.length > 0) ? loadTieInputs(db) : [];
  // A happy client one friend away beats a warmer chain of two friends: each extra hop is one
  // more person who has to pass the note on. Fall back to the full 3-hop search.
  const refFor = (m: RankedManager) =>
    m.happyClientIds.length > 0
      ? (bestReferralPath(ties, me.id, m, { maxHops: REFERRAL_PREFERRED_MAX_HOPS }) ?? bestReferralPath(ties, me.id, m))
      : null;
  const picks = ranked.slice(0, FIND_MANAGERS_TOP_N).map((m) => toPick(db, m, refFor(m)));
  let pick = picks.find((p) => p.score > 0 && p.referral !== null) ?? null;
  // None of the top 3 is reachable: try the next managers by rank; the first one that is
  // takes the last slot (keeping its real rank number).
  if (!pick && picks.length === FIND_MANAGERS_TOP_N) {
    for (const m of ranked.slice(FIND_MANAGERS_TOP_N)) {
      if (m.score <= 0) break; // sorted by score desc
      const ref = refFor(m);
      if (!ref) continue;
      pick = toPick(db, m, ref);
      picks[FIND_MANAGERS_TOP_N - 1] = pick;
      break;
    }
  }

  // One LLM call per request at most (the pick), never for the other managers.
  if (pick?.referral) pick.referral.intro = await draftReferralIntroFor(db, me.id, pick);

  return {
    requester: { id: me.id, name: me.name, niche: me.niche ?? null, followers: me.followers },
    similarCount: similar.length,
    managers: picks,
    pickManagerId: pick?.managerId ?? null,
    sources: pickSources(db, picks),
  };
}
