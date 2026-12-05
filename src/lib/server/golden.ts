// Golden run (F10): a rehearsed check's events exported to a JSON file that survives
// /admin reset and `npm run seed` (both drop the events table). Replay reads it back
// into a fresh check. Default path data/demo/golden.json (gitignored); DEMO_GOLDEN_PATH overrides.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { BoardEventSchema, type AdminGoldenSaveResponse, type BoardEvent } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { getBrand, getCheck, getCreator } from "@/lib/db/queries";
import { ApiFailure, notFound } from "./errors";
import { storedEvents } from "./snapshot";

export const GOLDEN_VERSION = 1;

/** The check-row fields replay needs to recreate the check (ids are stable across reseeds). */
const GoldenCheckSchema = z.object({
  requesterId: z.string().min(1),
  brandId: z.string().min(1),
  goal: z.string().min(1),
  offerText: z.string().nullable(),
});

export const GoldenFileSchema = z.object({
  version: z.literal(GOLDEN_VERSION),
  savedAt: z.string().min(1),
  sourceCheckId: z.string().min(1),
  check: GoldenCheckSchema,
  events: z.array(BoardEventSchema).min(1),
});
export type GoldenFile = z.infer<typeof GoldenFileSchema>;
export type GoldenCheck = z.infer<typeof GoldenCheckSchema>;

export function goldenPath(): string {
  const p = process.env.DEMO_GOLDEN_PATH?.trim();
  return path.resolve(p || path.join("data", "demo", "golden.json"));
}

function runDurationMs(events: readonly BoardEvent[]): number {
  if (events.length === 0) return 0;
  return Math.max(0, Date.parse(events[events.length - 1].ts) - Date.parse(events[0].ts));
}

/** Export a check's stored events. Overwrites the previous golden run (atomic rename). */
export function saveGolden(db: Db, checkId: string, now: Date = new Date()): AdminGoldenSaveResponse {
  const check = getCheck(db, checkId);
  const events = check ? storedEvents(db, checkId) : [];
  if (!check || events.length === 0) throw notFound("Check");
  const file: GoldenFile = {
    version: GOLDEN_VERSION,
    savedAt: now.toISOString(),
    sourceCheckId: checkId,
    check: { requesterId: check.requester_id, brandId: check.brand_id, goal: check.goal, offerText: check.offer_text },
    events,
  };
  const target = goldenPath();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(file), "utf8");
  fs.renameSync(tmp, target);
  return { checkId, eventCount: events.length, durationMs: runDurationMs(events), savedAt: file.savedAt };
}

/**
 * Read and validate the golden file. 404 not_found when there is none; 409 conflict when it
 * is unreadable or names a requester/brand the current seed does not have.
 */
export function loadGolden(db: Db): GoldenFile {
  let raw: string;
  try {
    raw = fs.readFileSync(goldenPath(), "utf8");
  } catch {
    throw new ApiFailure("not_found", "No golden run saved yet. Save one from /admin after a good rehearsal.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ApiFailure("conflict", "The golden run file is not valid JSON. Save it again.");
  }
  const r = GoldenFileSchema.safeParse(parsed);
  if (!r.success) throw new ApiFailure("conflict", "The golden run file is out of date or damaged. Save it again.");
  if (!getCreator(db, r.data.check.requesterId) || !getBrand(db, r.data.check.brandId)) {
    throw new ApiFailure("conflict", "The golden run does not match the seeded network. Save it again.");
  }
  if (leaksBeforeAnswer(r.data.events)) {
    throw new ApiFailure(
      "conflict",
      "The golden run was saved before private details were hidden until an insider answers. Run a new rehearsal and save the golden run again.",
    );
  }
  return r.data;
}

/**
 * Privacy (Block 3): true if any insider.found shows unredacted chips before that insider's
 * answer (route.answered / route.stalled carrying their answer) in the run.
 */
export function leaksBeforeAnswer(events: readonly BoardEvent[]): boolean {
  const answered = new Set<string>();
  for (const e of events) {
    if ((e.type === "route.answered" || e.type === "route.stalled") && e.payload.answer) answered.add(e.payload.answer.insiderId);
    if (e.type === "answer.added") answered.add(e.payload.answer.insiderId);
    if (e.type === "insider.found" && !answered.has(e.payload.insider.id)) {
      if (e.payload.insider.evidence.some((c) => !c.redacted || c.amountUsd !== null || c.daysToPay !== null)) return true;
    }
  }
  return false;
}
