// Scheduler: restart-safe (state from the DB file, not memory) and env-configurable.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listRoutesForCheck } from "@/lib/db/queries";
import { openDb, type Db } from "@/lib/db/open";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { configureLlm, MemoryLlmCache, resetLlmRuntime } from "@/lib/llm";
import { TEST_CONFIG } from "@/lib/llm/test-helpers";
import { createCheckWithRoutes } from "./checks";
import { briefDueAt, settleBriefs } from "./brief";
import { schedulerTick } from "./scheduler";
import { stopPendingReroutes } from "./route-flow";

let db: Db;
let file: string;
let cleanup: () => void;
const saved = {
  stall: process.env.DEMO_STALL_AFTER_MS,
  late: process.env.DEMO_LATE_ANSWER_AFTER_MS,
  judge: process.env.JUDGE_ROUTE_TIMEOUT_MS,
  gap: process.env.DEMO_REROUTE_GAP_MS,
};
const T0 = new Date("2026-12-06T15:00:50.000Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);

beforeEach(() => {
  ({ db, file, cleanup } = openTempDb());
  resetAndSeed(db);
  configureLlm({ cache: new MemoryLlmCache(), config: { ...TEST_CONFIG, demoMode: true, apiKey: undefined }, logger: () => {} });
});
afterEach(async () => {
  stopPendingReroutes();
  await settleBriefs();
  resetLlmRuntime();
  if (db.open) db.close(); // the reopened handle after the simulated restart
  cleanup();
  for (const [k, v] of [
    ["DEMO_STALL_AFTER_MS", saved.stall],
    ["DEMO_LATE_ANSWER_AFTER_MS", saved.late],
    ["JUDGE_ROUTE_TIMEOUT_MS", saved.judge],
    ["DEMO_REROUTE_GAP_MS", saved.gap],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const lumen = () => createCheckWithRoutes(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal", now: T0 });
const statusOf = (checkId: string) => Object.fromEntries(listRoutesForCheck(db, checkId).map((r) => [r.insider_id, r.status]));

describe("schedulerTick", () => {
  it("does nothing early, then stalls + reroutes at t0+100 s and answers late at t0+110 s, after a restart", () => {
    const { check } = lumen();
    schedulerTick(db, at(99));
    expect(statusOf(check.id)).toEqual({ [SEED_IDS.judgeB]: "pending", cr_01: "pending", [SEED_IDS.insiderLate]: "pending" });

    // "Restart": close the file and reopen it; the next tick works from DB state alone.
    db.close();
    db = openDb(file);
    schedulerTick(db, at(100));
    // Default DEMO_REROUTE_GAP_MS (2.5 s): the board sees "stalled" first.
    expect(statusOf(check.id)).toEqual({ [SEED_IDS.judgeB]: "pending", cr_01: "stalled", [SEED_IDS.insiderLate]: "pending" });
    // Restart inside the gap (the in-memory timer is lost); the sweep still reroutes.
    stopPendingReroutes();
    db.close();
    db = openDb(file);
    schedulerTick(db, at(102));
    expect(statusOf(check.id).cr_01).toBe("stalled");
    schedulerTick(db, at(102.5));
    expect(statusOf(check.id)).toMatchObject({ cr_01: "rerouted", cr_04: "pending", [SEED_IDS.insiderLate]: "pending" });
    schedulerTick(db, at(103.5)); // idempotent
    expect(listRoutesForCheck(db, check.id)).toHaveLength(4);
    const evs = db
      .prepare("SELECT type, ts FROM events WHERE check_id = ? AND type IN ('route.stalled','route.rerouted') ORDER BY id")
      .all(check.id) as { type: string; ts: string }[];
    expect(evs).toEqual([
      { type: "route.stalled", ts: at(100).toISOString() },
      { type: "route.rerouted", ts: at(102.5).toISOString() },
    ]);

    schedulerTick(db, at(110));
    expect(statusOf(check.id)[SEED_IDS.insiderLate]).toBe("answered");
    expect(db.prepare("SELECT count(*) FROM answers").pluck().get()).toBe(10); // no new answers row (2 brand + 8 manager seeds)
    // Judge B still open: the brief waits.
    expect(briefDueAt(db, check.id)).toBeNull();
  });

  it("0 disables a timer; JUDGE_ROUTE_TIMEOUT_MS > 0 gives judge routes a deadline", () => {
    process.env.DEMO_STALL_AFTER_MS = "0";
    process.env.DEMO_LATE_ANSWER_AFTER_MS = "0";
    process.env.JUDGE_ROUTE_TIMEOUT_MS = "300000";
    const { check, routes } = lumen();
    expect(routes.map((r) => r.deadline_at)).toEqual([at(300).toISOString(), null, null]);
    schedulerTick(db, at(200));
    expect(Object.values(statusOf(check.id)).every((s) => s === "pending")).toBe(true);
  });
  it("DEMO_REROUTE_GAP_MS=0 reroutes in the same tick; a custom gap is honoured by the in-process timer", async () => {
    process.env.DEMO_REROUTE_GAP_MS = "0";
    const first = lumen();
    schedulerTick(db, at(100));
    expect(statusOf(first.check.id)).toMatchObject({ cr_01: "rerouted", cr_04: "pending" });

    process.env.DEMO_REROUTE_GAP_MS = "40";
    const { check } = lumen();
    schedulerTick(db, at(100));
    expect(statusOf(check.id).cr_01).toBe("stalled");
    await new Promise((r) => setTimeout(r, 120)); // the timer fires with no scheduler tick
    expect(statusOf(check.id)).toMatchObject({ cr_01: "rerouted", cr_04: "pending" });
    const [stalled, rerouted] = db
      .prepare("SELECT type, ts FROM events WHERE check_id = ? AND type IN ('route.stalled','route.rerouted') ORDER BY id")
      .all(check.id) as { type: string; ts: string }[];
    expect([stalled.type, rerouted.type]).toEqual(["route.stalled", "route.rerouted"]);
    expect(Date.parse(rerouted.ts)).toBeGreaterThan(Date.parse(stalled.ts));
  });
});
