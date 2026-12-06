/**
 * Plain words for the "find a manager" page (GET /api/managers/find). Pure; unit-tested.
 * Every number on the page comes from the response; nothing here invents a figure.
 */
import type { CitationSource, FindManagersResponse, ManagerPathHop, ManagerPick, ManagerShare } from "@/lib/api/contracts";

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

/**
 * Clients who answered this question (yes, no or unsure). `answered` is new in the contract;
 * falls back to `total` for a response that predates it.
 */
function answeredOf(s: ManagerShare): number {
  return (s as ManagerShare & { answered?: number }).answered ?? s.total;
}

/** "3 of 3" (yes out of clients who answered), or null when no client answered. */
export function shareValue(s: ManagerShare): string | null {
  const answered = answeredOf(s);
  return answered > 0 ? `${s.yes} of ${answered}` : null;
}

/** One compact line of numbers for a manager that is not the pick. */
export function managerGist(m: ManagerPick): string {
  const parts = [
    m.commissionPct !== null ? `${formatPct(m.commissionPct)} cut` : null,
    answeredOf(m.signAgain) > 0 ? `${shareValue(m.signAgain)} would sign again` : null,
    answeredOf(m.dealsCameIn) > 0 ? `${shareValue(m.dealsCameIn)} got paid deals` : null,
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
  // 3-hop path (You -> friend -> friend -> client): name the middle hop so the line matches the note.
  const knowsClient = hops[hops.length - 2];
  return `Ask ${first.name} to pass your note to ${knowsClient.name}, who knows ${client.name}.`;
}

/** The manager to lead with, or null. */
export function pickOf(d: FindManagersResponse): ManagerPick | null {
  return d.pickManagerId ? (d.managers.find((m) => m.managerId === d.pickManagerId) ?? null) : null;
}

export interface PageSources {
  /** Source id -> 1-based number, in the order the page shows them. */
  numberOf: ReadonlyMap<string, number>;
  /**
   * The citation for an id: the server-resolved source from `response.sources` (label, author,
   * excerpt, age) when it sent one, else the generic "Answer from a client of X" (or the given
   * fallback source, e.g. a readiness citation that already carries its own label).
   */
  resolve: (id: string, fallback: string | CitationSource) => CitationSource;
}

/** `sources` is an optional, additive field on the find response (backend-data 8d4af9a). */
type WithSources = FindManagersResponse & { sources?: readonly CitationSource[] };

/** Id -> server-resolved source, falling back to answerSource(). */
export function sourceResolver(d: FindManagersResponse): PageSources["resolve"] {
  const byId = new Map(((d as WithSources).sources ?? []).map((s) => [s.id, s] as const));
  return (id, fallback) => byId.get(id) ?? (typeof fallback === "string" ? answerSource(id, fallback) : fallback);
}

/**
 * One numbering for the page, in the order marks appear: the pick's stats, its readiness line
 * and its happy client, then the other managers' flags (their one-line numbers carry no marks).
 * A source cited twice keeps its first number, so no number is ever skipped. The drafted referral
 * message is the text a person sends: it carries no marks, so its sources get no number here.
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
  }
  for (const m of d.managers) if (m !== pick) for (const f of m.redFlags) add(f.answerIds);
  return { numberOf: seen, resolve: sourceResolver(d) };
}

/** A drafted message split at blank lines into trimmed, non-empty paragraphs ("...thanks.\n\nRiley" -> 2). */
export function messageParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Marks for one line in ascending number order ("1 2 3 4", never "4 2 3 1"); unnumbered last. Display order only. */
export function byNumber<T extends { id: string }>(sources: readonly T[], numberOf: ReadonlyMap<string, number>): T[] {
  const n = (s: T) => numberOf.get(s.id) ?? Number.POSITIVE_INFINITY;
  return [...sources].sort((a, b) => n(a) - n(b));
}

/**
 * When the three stats on the pick cite the very same answers, the page shows one source row
 * under them instead of the same chips three times. Returns those ids (in the commission
 * order), or null when any stat cites a different set or none.
 */
export function sharedStatSources(m: ManagerPick): string[] | null {
  const sets = [m.commissionAnswerIds, m.signAgain.answerIds, m.dealsCameIn.answerIds];
  const key = (ids: readonly string[]) => [...new Set(ids)].sort().join("|");
  const first = key(sets[0]);
  if (!first || !sets.every((ids) => key(ids) === first)) return null;
  return [...new Set(sets[0])];
}

/** "From 3 client answers" (the label on the shared source row). */
export function sharedSourcesLabel(n: number): string {
  return `From ${n} client ${n === 1 ? "answer" : "answers"}`;
}

/**
 * Split a sentence before its last word, so the last word and the citation marks after it can
 * be kept on one line ("[7]" never wraps alone). "" head for a one-word text.
 */
export function splitLastWord(text: string): { head: string; last: string } {
  const t = text.replace(/\s+$/, "");
  const i = t.search(/\S+$/);
  if (i <= 0) return { head: "", last: t };
  return { head: t.slice(0, i), last: t.slice(i) };
}

/**
 * Where to send the drafted referral: the channel you already share with the first person on
 * the path (hops[1]), from your tie to them (hops[0].tie). Null when the path has no tie.
 */
export function sendHint(hops: readonly ManagerPathHop[]): string | null {
  const to = hops[1];
  const tie = hops[0]?.tie;
  if (!to || !tie) return null;
  const first = to.name.split(" ")[0] || to.name;
  switch (tie) {
    case "met":
      return `You met ${first} in person. Send it by text or DM.`;
    case "email":
      return `You and ${first} have emailed. Reply in that thread.`;
    case "community":
      return `You and ${first} share a community. Send it as a DM there.`;
    case "contact":
      return `${first} is one of your contacts. Send it by text or DM.`;
    case "shared_buyers":
      return `You and ${first} share buyers. Send it by DM.`;
  }
}
