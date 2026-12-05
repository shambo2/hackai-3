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

let db: Db;
let file: string;
let cleanup: () => void;
const saved = { stall: process.env.DEMO_STALL_AFTER_MS, late: process.env.DEMO_LATE_ANSWER_AFTER_MS, judge: process.env.JUDGE_ROUTE_TIMEOUT_MS };
const T0 = new Date("2026-12-06T15:00:50.000Z");
const at = (s: number) => new Date(T0.getTime() + s * 1000);

beforeEach(() => {
  ({ db, file, cleanup } = openTempDb());
  resetAndSeed(db);
  configureLlm({ cache: new MemoryLlmCache(), config: { ...TEST_CONFIG, demoMode: true, apiKey: undefined }, logger: () => {} });
});
afterEach(async () => {
  await settleBriefs();
  resetLlmRuntime();
  if (db.open) db.close(); // the reopened handle after the simulated restart
  cleanup();
  for (const [k, v] of [["DEMO_STALL_AFTER_MS", saved.stall], ["DEMO_LATE_ANSWER_AFTER_MS", saved.late], ["JUDGE_ROUTE_TIMEOUT_MS", saved.judge]] as const) {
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
    expect(statusOf(check.id)).toMatchObject({ cr_01: "rerouted", cr_04: "pending", [SEED_IDS.insiderLate]: "pending" });
    schedulerTick(db, at(101)); // idempotent
    expect(listRoutesForCheck(db, check.id)).toHaveLength(4);

    schedulerTick(db, at(110));
    expect(statusOf(check.id)[SEED_IDS.insiderLate]).toBe("answered");
    expect(db.prepare("SELECT count(*) FROM answers").pluck().get()).toBe(2); // no new answers row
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
});
