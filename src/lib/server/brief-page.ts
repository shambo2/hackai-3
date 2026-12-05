// GET /api/brief/[id]: the shareable brief. Board facts (ready flag, dropped count, offer
// flags, intro) come from the folded events; the item list is read from brief_items with
// legacy/ungrounded rows filtered out (listGroundedBriefItems), citations resolved.
// A replayed run (admin replay, golden) has no brief_items rows: its items come from the
// folded brief.item events instead, which were grounded when the original run wrote them.
// Intro names come from the folded routes, which person.renamed keeps current (a judge who
// re-joins after the check started shows up under the new name here too).
import type { BriefPage } from "@/lib/api/contracts";
import { listGroundedBriefItems } from "@/lib/db/brief-items";
import type { Db } from "@/lib/db/open";
import { notFound } from "./errors";
import { buildSnapshot } from "./snapshot";
import { citationSources } from "./views";

function hasBriefRows(db: Db, checkId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM brief_items WHERE check_id = ? LIMIT 1").get(checkId));
}

export function briefPage(db: Db, checkId: string, now: Date = new Date()): BriefPage {
  const snap = buildSnapshot(db, checkId);
  if (!snap) throw notFound("Brief");
  const items = listGroundedBriefItems(db, checkId)
    .map(({ row, citations }) => ({ id: row.id, kind: row.kind, text: row.text.slice(0, 300), citations: citationSources(db, checkId, citations, now) }))
    .filter((i) => i.citations.length > 0)
    .slice(0, 12);
  const hasRows = items.length > 0 || hasBriefRows(db, checkId);
  const shown = hasRows ? items : snap.brief.items.filter((i) => i.citations.length > 0).slice(0, 12);
  const introRoute = snap.routes.find((r) => r.intro && r.mutualName);
  return {
    checkId,
    brand: { name: snap.target.name, kind: snap.target.kind },
    goal: snap.check.goal,
    requesterName: snap.check.requester.name,
    createdAt: snap.check.createdAt,
    brief: { ready: snap.brief.ready, items: snap.brief.ready ? shown : [], droppedCount: snap.brief.droppedCount, dropped: snap.brief.dropped },
    offerFlags: snap.offerFlags,
    intro:
      introRoute && introRoute.intro && introRoute.mutualName
        ? { mutualName: introRoute.mutualName, insiderName: introRoute.insiderName, ...introRoute.intro }
        : null,
  };
}
