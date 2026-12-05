// Judge slots (F11). POST /api/join claims slot A (the mutual) or B (the insider): first
// claim wins. The first claim renames the seeded judge creator and gives it a creator token
// (newToken()). A taken slot -> 409 with no token and no rename, unless the caller is the
// presenter/admin (override: rename and a NEW token; the old link stops working).
// A name change while a check is active emits person.renamed on it, so the board, the
// snapshot and the brief show the current name (the routes were ranked with the old one).
// Judges recover through their saved url;
// admin reset clears the slots. GET /api/join/[token] tells the waiting room when that
// judge's ask exists in the ACTIVE check.
import type { JoinRequest, JoinResponse, JoinStatusResponse, JudgeSlot } from "@/lib/api/contracts";
import { isOpen } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { newToken } from "@/lib/db/ids";
import { getActiveCheckId, getCreator, getCreatorByToken, listCreators, renameCreator, setCreatorToken } from "@/lib/db/queries";
import { buildSeedData } from "@/lib/db/seed-data";
import { emit } from "./emit";
import { ApiFailure, conflict, notFound } from "./errors";
import { activeRouteForJudge, SLOT_CREATOR, slotOfCreator, TOKEN_RE } from "./phone";

function pageUrl(slot: JudgeSlot, token: string): string {
  return `${slot === "A" ? "/f" : "/a"}/${token}`;
}

const nameKey = (s: string) => s.trim().toLowerCase();

/** Seeded creator names by id (fixed; computed once). */
let seedNames: ReadonlyMap<string, string> | null = null;
function seededCreatorNames(): ReadonlyMap<string, string> {
  seedNames ??= new Map(buildSeedData().creators.map((c) => [c.id, nameKey(c.name)]));
  return seedNames;
}

/**
 * Name masking maps each person's name to one token, so a judge may not take a name that
 * belongs to someone else: any seeded creator name (incl. "Judge A"/"Judge B") or any
 * current creator name, case-insensitive and trimmed. The slot's own seeded name is
 * allowed ("Judge A" for slot A is the blank-name default: same person).
 */
function assertNameFree(db: Db, slotCreatorId: string, name: string): void {
  const key = nameKey(name);
  const seeded = [...seededCreatorNames()].some(([id, n]) => id !== slotCreatorId && n === key);
  const current = listCreators(db).some((c) => c.id !== slotCreatorId && nameKey(c.name) === key);
  if (seeded || current) throw new ApiFailure("invalid_input", "Please use a different name.", "name");
}

export function joinSlot(db: Db, req: JoinRequest, opts: { override?: boolean } = {}): JoinResponse {
  const id = SLOT_CREATOR[req.slot];
  const { res, renamed } = db.transaction(() => {
    const judge = getCreator(db, id);
    if (!judge) throw notFound("Judge slot");
    if (judge.token && !opts.override) throw conflict("That seat is taken.");
    const name = req.name?.trim() || `Judge ${req.slot}`;
    assertNameFree(db, id, name);
    renameCreator(db, id, name); // FieldTooLongError -> 400
    // A presenter override always rotates the token, so a squatter's link stops working.
    let token = judge.token;
    if (!token || opts.override) {
      token = newToken();
      setCreatorToken(db, id, token);
    }
    const out: JoinResponse = { slot: req.slot, name, token, url: pageUrl(req.slot, token) };
    return { res: out, renamed: judge.name !== name };
  })();
  // Routes on the open board were ranked with the old name: tell the board (names only).
  const active = renamed ? getActiveCheckId(db) : null;
  if (active) emit(db, active, "person.renamed", { creatorId: id, name: res.name });
  return res;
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
