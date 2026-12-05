// Judge slots (F11). POST /api/join claims slot A (the mutual) or B (the insider): renames
// the seeded judge creator and gives it a creator token (newToken(), kept on re-join).
// GET /api/join/[token] tells the waiting room when that judge's ask exists.
import type { JoinRequest, JoinResponse, JoinStatusResponse, JudgeSlot } from "@/lib/api/contracts";
import { isOpen } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { newToken } from "@/lib/db/ids";
import { getCreator, getCreatorByToken, getLatestCheck, getNewestRouteForRole, renameCreator, setCreatorToken } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { notFound } from "./errors";
import { SLOT_CREATOR, slotOfCreator, TOKEN_RE } from "./phone";

function pageUrl(slot: JudgeSlot, token: string): string {
  return `${slot === "A" ? "/f" : "/a"}/${token}`;
}

export function joinSlot(db: Db, req: JoinRequest): JoinResponse {
  const id = SLOT_CREATOR[req.slot];
  return db.transaction(() => {
    const judge = getCreator(db, id);
    if (!judge) throw notFound("Judge slot");
    renameCreator(db, id, req.name); // FieldTooLongError -> 400
    let token = judge.token;
    if (!token) {
      token = newToken();
      setCreatorToken(db, id, token);
    }
    return { slot: req.slot, name: req.name, token, url: pageUrl(req.slot, token) };
  })();
}

export function joinStatus(db: Db, token: string): JoinStatusResponse {
  if (!TOKEN_RE.test(token)) throw notFound("Link");
  const judge = getCreatorByToken(db, token);
  const slot = judge ? slotOfCreator(judge.id) : null;
  if (!judge || !slot) throw notFound("Link");
  const latest = getLatestCheck(db, [SEED_IDS.backgroundCheck]);
  const route = getNewestRouteForRole(db, judge.id, slot === "A" ? "mutual" : "insider");
  const ready = Boolean(
    latest && route && route.check_id === latest.id && (slot === "A" ? route.status === "pending" : isOpen(route.status)),
  );
  return { slot, name: judge.name, url: pageUrl(slot, token), ready };
}
