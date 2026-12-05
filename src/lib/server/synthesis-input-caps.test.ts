/**
 * QA (Block 1 re-gate): llm <-> db shape contract. The DB stores answer free text without
 * length limits; the LLM input schemas cap it (contact 200, note 1000, ...). An answer row
 * the builders cannot turn into a valid LLM input must never be persisted, because the
 * builders also include *prior* brand-family answers: one bad row would break every later
 * brief for that brand. Either insertAnswer rejects it, or the builders clip to the caps.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { insertAnswer, updateRouteStatus } from "@/lib/db/queries";
import { CheckOfferInputSchema, SynthesizeBriefInputSchema } from "@/lib/llm/schemas";
import { createCheckWithRoutes } from "./checks";
import { answerIdForInsider, buildCheckOfferInput, buildSynthesisInput } from "./synthesis-input";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

function check() {
  return createCheckWithRoutes(db, {
    requesterId: SEED_IDS.requester,
    brandId: SEED_IDS.lumen,
    goal: "paid reel deal",
    offerText: "Hi from Glow Agency, $2,500 for a reel, net-15.",
  });
}

describe("over-long free-text answer", () => {
  it("is either rejected at insert, or every later builder output still passes the LLM input schemas", () => {
    const first = check();
    const route = first.routes[0];
    updateRouteStatus(db, route.id, "forwarded", ["pending"]);
    updateRouteStatus(db, route.id, "answered", ["forwarded"]);

    let inserted = true;
    try {
      insertAnswer(db, {
        id: answerIdForInsider(db, route.insider_id),
        routeId: route.id,
        again: "yes",
        contact: "c".repeat(250),
        rateRange: "r".repeat(150),
        daysToPayLabel: "d".repeat(150),
        redFlags: "f".repeat(600),
        note: "n".repeat(1500),
      });
    } catch {
      inserted = false;
    }
    if (!inserted) return; // rejected at the DB/query layer: contract holds

    // This check, and a later check on the same brand (where it is a background answer).
    for (const checkId of [first.check.id, check().check.id]) {
      const synth = SynthesizeBriefInputSchema.safeParse(buildSynthesisInput(db, checkId));
      expect(synth.success ? "ok" : synth.error.issues.map((i) => i.path.join(".") + ": " + i.message)).toBe("ok");
      const offer = CheckOfferInputSchema.safeParse(buildCheckOfferInput(db, checkId));
      expect(offer.success ? "ok" : offer.error.issues.map((i) => i.path.join(".") + ": " + i.message)).toBe("ok");
    }
  });
});
