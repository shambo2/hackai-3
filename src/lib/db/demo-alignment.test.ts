import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEMO_IDS } from "@/lib/llm/demo-ids";
import type { Db } from "./connection";
import { insertCheck, listCitableIdsForCheck } from "./queries";
import { resetAndSeed } from "./seed";
import { SEED_IDS } from "./seed-data";
import { openTempDb } from "./test-utils";

// DEMO_MODE fixture citations must resolve to seeded rows so the grounding check keeps
// those brief lines. Exceptions: ans_judgeB (created live when Judge B answers) and
// pf_* public facts (passed to checkOffer by the caller; no DB table holds them).

const FIXTURE_DIR = path.resolve(__dirname, "../llm/demo-fixtures");
const LIVE_IDS = new Set([DEMO_IDS.answers.judgeB.toLowerCase()]);

function fixtureCitationIds(): string[] {
  const ids = new Set<string>();
  for (const f of fs.readdirSync(FIXTURE_DIR).filter((n) => n.endsWith(".json"))) {
    const text = fs.readFileSync(path.join(FIXTURE_DIR, f), "utf8");
    for (const m of text.matchAll(/"((?:ans|ev)_[A-Za-z0-9_]+)"/g)) {
      if (!LIVE_IDS.has(m[1].toLowerCase())) ids.add(m[1]);
    }
  }
  return [...ids].sort();
}

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

describe("seed <-> LLM demo fixtures", () => {
  it("every answer/evidence citation in the demo fixtures exists in a seeded DB", () => {
    const ids = fixtureCitationIds();
    expect(ids.length).toBeGreaterThan(0);
    const check = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal" });
    const citable = listCitableIdsForCheck(db, check.id);
    expect(ids.filter((id) => !citable.has(id))).toEqual([]);
  });

  it("every seed-owned DEMO_IDS entry exists with matching content", () => {
    const ev = (id: string) => db.prepare("SELECT * FROM evidence WHERE id = ?").get(id) as Record<string, unknown> | undefined;
    const ans = (id: string) =>
      db.prepare("SELECT a.*, r.insider_id FROM answers a JOIN routes r ON r.id = a.route_id WHERE a.id = ?").get(id) as
        | Record<string, unknown>
        | undefined;

    expect(ev(DEMO_IDS.evidence.lumenInvoice)).toMatchObject({ creator_id: SEED_IDS.judgeB, brand_id: "br_lumen", type: "invoice", amount_usd: 1800, days_to_pay: 58 });
    expect(ev(DEMO_IDS.evidence.glowInvoiceLate)).toMatchObject({ brand_id: "br_glow", type: "invoice", days_to_pay: 97 });
    expect(ev(DEMO_IDS.evidence.lumenEmail)).toMatchObject({ brand_id: "br_lumen", type: "email" });
    expect(String(ev(DEMO_IDS.evidence.lumenEmail)!.detail)).toContain("dana@lumenskincare.example");
    expect(ev(DEMO_IDS.evidence.lumenPost)).toMatchObject({ brand_id: "br_lumen", type: "post" });

    const ok = ans(DEMO_IDS.answers.seedOk)!;
    expect(ok).toMatchObject({ insider_id: SEED_IDS.insiderOnTime, again: "yes", rate_range: "$1,500-$2,000 per reel" });
    // Never the live stall insider: the board would say "didn't answer" while the brief cites her answer.
    expect(ok.insider_id).not.toBe(SEED_IDS.insiderStall);
    expect(ok.days_to_pay as number).toBeGreaterThanOrEqual(30);
    expect(ok.days_to_pay as number).toBeLessThanOrEqual(45);
    expect(ans(DEMO_IDS.answers.seedLate)).toMatchObject({ insider_id: SEED_IDS.insiderLate, again: "no", days_to_pay: 97 });
  });
});
