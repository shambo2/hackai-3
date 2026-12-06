/** Plain-words copy and number formatting for the pages. Pure; unit-tested. */
import type { BoardSnapshot, CheckStage, Route } from "@/lib/api/contracts";
import { personWord } from "./kind-copy";

const ACTIVE: Route["status"][] = ["pending", "forwarded", "answered"];

export function activeRoutes(s: BoardSnapshot): Route[] {
  return s.routes.filter((r) => ACTIVE.includes(r.status));
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The board's one headline: where the check is, in plain words. */
export function stageHeadline(s: BoardSnapshot): string {
  const stage: CheckStage = s.check.stage;
  const brand = s.target.name;
  switch (stage) {
    case "finding_insiders":
      return s.insiders.length
        ? `Found ${plural(s.insiders.length, "creator")} who worked with ${brand}`
        : `Looking for creators who worked with ${brand}`;
    case "waiting_for_answers": {
      const answered = s.routes.filter((r) => r.status === "answered").length;
      // A stall is a beat, not a count going backwards: say what happens next.
      const stalled = s.routes.find((r) => r.status === "stalled");
      if (stalled) {
        const who = firstName(stalled.insiderName);
        return `${who} ${stalled.stallReason === "unsure" ? "wasn't sure" : "didn't answer"}, trying another path`;
      }
      const live = activeRoutes(s).length;
      if (answered) {
        // Nothing left on the way (a manager check often has a single path): just the count.
        if (live - answered <= 0 && s.target.kind === "manager") return `${plural(answered, "answer")} in`;
        return `${plural(answered, "answer")} in, ${live - answered} still on the way`;
      }
      return `${plural(s.insiders.length, personWord(s.target.kind))}, ${plural(live, "warm path")}`;
    }
    case "writing_brief":
      return "Writing your brief";
    case "done":
      return "Your brief is ready";
    case "failed":
      return "This check stopped";
  }
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * Screen-reader summary of the map: "You, 12 people and brands. 1 warm path is lit: You to A to B."
 * `others` = nodes besides you; `paths` = each lit path as its hop names.
 */
export function mapSummary(others: number, paths: readonly (readonly string[])[]): string {
  const lit = paths.length === 1 ? "1 warm path is lit" : `${paths.length} warm paths are lit`;
  const list = paths.map((hops) => hops.join(" to ")).join("; ");
  return `You, ${others} people and brands. ${lit}${list ? `: ${list}` : ""}.`;
}

/** Short subline under the headline: the next thing that happens. */
export function stageSubline(s: BoardSnapshot): string {
  switch (s.check.stage) {
    case "finding_insiders":
      return s.target.kind === "manager"
        ? "Checking contracts and emails in your network."
        : "Checking invoices, emails and paid posts in your network.";
    case "waiting_for_answers":
      return "Each ask goes through someone they know. One tap to answer.";
    case "writing_brief":
      return "Every talking point will cite an answer or a record.";
    case "done":
      return "Every line cites an answer or a record.";
    case "failed":
      return "Something went wrong on our side. Start a new check to try again.";
  }
}

/** "now", "12s", "4m", "2h", "3d". Future times read as "now". */
export function relativeTime(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 5) return "now";
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h`;
  return `${Math.round(h / 24)}d`;
}

/** "0:42" until the deadline; null when past, unparsable, or more than an hour away (not worth a timer). */
export function countdown(deadlineIso: string | null, now: number): string | null {
  if (!deadlineIso) return null;
  const t = Date.parse(deadlineIso);
  if (Number.isNaN(t)) return null;
  const s = Math.ceil((t - now) / 1000);
  if (s <= 0 || s > 3600) return null;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Whole days between an ISO time and now (for evidence age). */
export function ageDays(iso: string, now: number): number | undefined {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** Short role line under each person on a path, in plain words. */
export function hopRole(role: "you" | "mutual" | "insider"): string {
  return role === "you" ? "You" : role === "mutual" ? "Friend" : "Insider";
}

export function formatDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The friendly label for the canonical `again` / `deals_came_in` values. Other labels pass through. */
export function optionLabel(field: string, option: string): string {
  if (field !== "again" && field !== "deals_came_in") return option;
  return option === "yes" ? "Yes" : option === "no" ? "No" : option === "unsure" ? "Not sure" : option;
}

/**
 * The exact dollar figure an insider quoted in their note ("Paid $1,800, net-60"), so the
 * answer shows $1,800 instead of only the tapped range. Null when the note quotes none.
 */
export function quotedAmount(note: string | null | undefined): string | null {
  const m = note?.match(/\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(\s?[kK]\b)?/);
  if (!m) return null;
  const n = Math.round(Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1));
  if (!Number.isFinite(n) || n <= 0) return null;
  return `$${n.toLocaleString("en-US")}`;
}
