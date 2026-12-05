// Judge slots (F11). POST /api/join claims slot A (the mutual) or B (the insider): first
// claim wins. The first claim renames the seeded judge creator and gives it a creator token
// (newToken()). A taken slot -> 409 with no token and no rename, unless the caller is the
// presenter/admin (override: rename and a NEW token; the old link stops working).
// Judges recover through their saved url;
// admin reset clears the slots. GET /api/join/[token] tells the waiting room when that
// judge's ask exists in the ACTIVE check.
import type { JoinRequest, JoinResponse, JoinStatusResponse, JudgeSlot } from "@/lib/api/contracts";
import { isOpen } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { newToken } from "@/lib/db/ids";
import { getCreator, getCreatorByToken, renameCreator, setCreatorToken } from "@/lib/db/queries";
import { conflict, notFound } from "./errors";
import { activeRouteForJudge, SLOT_CREATOR, slotOfCreator, TOKEN_RE } from "./phone";

function pageUrl(slot: JudgeSlot, token: string): string {
  return `${slot === "A" ? "/f" : "/a"}/${token}`;
}

export function joinSlot(db: Db, req: JoinRequest, opts: { override?: boolean } = {}): JoinResponse {
  const id = SLOT_CREATOR[req.slot];
  return db.transaction(() => {
    const judge = getCreator(db, id);
    if (!judge) throw notFound("Judge slot");
    if (judge.token && !opts.override) throw conflict("That seat is taken.");
    const name = req.name?.trim() || `Judge ${req.slot}`;
    renameCreator(db, id, name); // FieldTooLongError -> 400
    // A presenter override always rotates the token, so a squatter's link stops working.
    let token = judge.token;
    if (!token || opts.override) {
      token = newToken();
      setCreatorToken(db, id, token);
    }
    return { slot: req.slot, name, token, url: pageUrl(req.slot, token) };
  })();
}

export function joinStatus(db: Db, token: string): JoinStatusResponse {
  if (!TOKEN_RE.test(token)) throw notFound("Link");
  const judge = getCreatorByToken(db, token);
  const slot = judge ? slotOfCreator(judge.id) : null;
  if (!judge || !slot) throw notFound("Link");
  const route = activeRouteForJudge(db, judge.id, slot === "A" ? "mutual" : "insider");
  const ready = Boolean(route && (slot === "A" ? route.status === "pending" : isOpen(route.status)));
  return { slot, name: judge.name, url: pageUrl(slot, token), ready };
}
