/**
 * Plain words for the "find a manager" page (GET /api/managers/find). Pure; unit-tested.
 * Every number on the page comes from the response; nothing here invents a figure.
 */
import type { CitationSource, FindManagersResponse, ManagerPathHop, ManagerPick, ManagerReferral, ManagerShare } from "@/lib/api/contracts";

/** A client answer as a citation (the card names the kind; the label names whose client). */
export function answerSource(id: string, managerName: string): CitationSource {
  return { id, kind: "answer", label: `Answer from a client of ${managerName}`.slice(0, 80) };
}

export function answerSources(ids: readonly string[], managerName: string): CitationSource[] {
  return ids.map((id) => answerSource(id, managerName));
}

/** 17.5 -> "17.5%", 30 -> "30%". */
export function formatPct(n: number): string {
  return `${Math.round(n * 10) / 10}%`;
}

/** 6200 -> "6.2K", 12000 -> "12K", 950 -> "950". */
export function formatFollowers(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(Math.round(n / 100) / 10).toString()}K`;
  return `${(Math.round(n / 100_000) / 10).toString()}M`;
}

/** "3 of 3", or null when no answer said. */
export function shareValue(s: ManagerShare): string | null {
  return s.total > 0 ? `${s.yes} of ${s.total}` : null;
}

/** One compact line of numbers for a manager that is not the pick. */
export function managerGist(m: ManagerPick): string {
  const parts = [
    m.commissionPct !== null ? `${formatPct(m.commissionPct)} cut` : null,
    m.signAgain.total ? `${m.signAgain.yes} of ${m.signAgain.total} would sign again` : null,
    m.dealsCameIn.total ? `${m.dealsCameIn.yes} of ${m.dealsCameIn.total} got paid deals` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "No client answers yet";
}

/** Short role line under each person on the referral path. */
export function referralRole(hop: Pick<ManagerPathHop, "role">): string {
  if (hop.role === "you") return "You";
  if (hop.role === "client") return "Client";
  return "Friend";
}

/** The one next step, in plain words. Null when there is no warm path. */
export function nextStepLine(m: ManagerPick): string | null {
  const hops = m.referral?.hops;
  if (!hops || hops.length < 2) return null;
  const client = hops[hops.length - 1];
  if (hops.length === 2) return `Ask ${client.name} what it is like to work with ${m.name}.`;
  const first = hops[1];
  if (hops.length === 3) return `Ask ${first.name} to introduce you to ${client.name}.`;
  return `Ask ${first.name} to pass your note on to ${client.name}.`;
}

/**
 * Sources behind the drafted referral message. The contract adds `citations` to the intro
 * (backend-data, in progress); until then the intro carries none and this returns [].
 */
export function introCitations(intro: NonNullable<ManagerReferral["intro"]>): CitationSource[] {
  const c = (intro as { citations?: unknown }).citations;
  return Array.isArray(c) ? (c as CitationSource[]) : [];
}

/** The manager to lead with, or null. */
export function pickOf(d: FindManagersResponse): ManagerPick | null {
  return d.pickManagerId ? (d.managers.find((m) => m.managerId === d.pickManagerId) ?? null) : null;
}

export interface PageSources {
  /** Source id -> 1-based number, in the order the page shows them. */
  numberOf: ReadonlyMap<string, number>;
}

/**
 * One numbering for the page, in the order marks appear: the pick's stats, its readiness line
 * and its happy client, then the other managers' flags (their one-line numbers carry no marks).
 * A source cited twice keeps its first number, so no number is ever skipped.
 */
export function numberSources(d: FindManagersResponse): PageSources {
  const seen = new Map<string, number>();
  const add = (ids: readonly string[]) => ids.forEach((id) => (seen.has(id) ? null : seen.set(id, seen.size + 1)));
  const pick = pickOf(d);
  if (pick) {
    add(pick.commissionAnswerIds);
    add(pick.signAgain.answerIds);
    add(pick.dealsCameIn.answerIds);
    add(pick.readiness?.citations.map((c) => c.id) ?? []);
    if (pick.referral) add(pick.happyClient?.answerIds ?? []);
    if (pick.referral?.intro) add(introCitations(pick.referral.intro).map((c) => c.id));
  }
  for (const m of d.managers) if (m !== pick) for (const f of m.redFlags) add(f.answerIds);
  return { numberOf: seen };
}
