import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { clipText, FIELD_CAPS, FieldTooLongError, isFieldTooLongError } from "@/lib/db/field-caps";
import { getCreator, insertAnswer, insertCheck, listCitableIdsForCheck, renameCreator } from "@/lib/db/queries";
import { DEMO_IDS, SynthesizeBriefInputSchema } from "@/lib/llm";
import { createCheckWithRoutes } from "./checks";
import { buildSynthesisInput, DEMO_PUBLIC_FACTS, listCitableIdsForOfferCheck } from "./synthesis-input";

let db: Db;
let cleanup: () => void;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const lumenCheck = () =>
  createCheckWithRoutes(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen, goal: "paid reel deal", now: new Date(DEMO_NOW) });

describe("FIELD_CAPS", () => {
  it("mirrors the LLM input schema caps", () => {
    expect(FIELD_CAPS).toMatchObject({
      rateRange: 120, daysToPayLabel: 120, contact: 200, redFlags: 500, note: 1000,
      personName: 120, brandName: 120, goal: 300, offerText: 4000, evidenceDetail: 500,
    });
  });

  it("clipText trims and clips", () => {
    expect(clipText("  abc  ", 2)).toBe("ab");
    expect(clipText(null, 5)).toBeNull();
  });
});

describe("write-side validation", () => {
  it("insertAnswer rejects each over-cap field with a typed error and writes nothing", () => {
    const { routes } = lumenCheck();
    const fields = { rateRange: FIELD_CAPS.rateRange, daysToPayLabel: FIELD_CAPS.daysToPayLabel, contact: FIELD_CAPS.contact, redFlags: FIELD_CAPS.redFlags, note: FIELD_CAPS.note };
    for (const [field, max] of Object.entries(fields)) {
      const err = (() => {
        try {
          insertAnswer(db, { routeId: routes[0].id, again: "yes", [field]: "x".repeat(max + 1) });
        } catch (e) {
          return e;
        }
      })();
      expect(isFieldTooLongError(err)).toBe(true);
      expect(err).toMatchObject({ code: "field_too_long", field, max });
    }
    expect((db.prepare("SELECT COUNT(*) n FROM answers WHERE route_id = ?").get(routes[0].id) as { n: number }).n).toBe(0);
    // Exactly at the cap (and surrounding whitespace) is fine.
    insertAnswer(db, { routeId: routes[0].id, again: "yes", note: ` ${"n".repeat(FIELD_CAPS.note)} ` });
  });

  it("renameCreator rejects an over-cap name and keeps the old one", () => {
    expect(() => renameCreator(db, SEED_IDS.judgeA, "a".repeat(FIELD_CAPS.personName + 1))).toThrow(FieldTooLongError);
    expect(getCreator(db, SEED_IDS.judgeA)?.name).toBe("Judge A");
    expect(renameCreator(db, SEED_IDS.judgeA, "a".repeat(FIELD_CAPS.personName))).toBe(true);
  });

  it("insertCheck rejects an over-cap goal or offer", () => {
    const base = { requesterId: SEED_IDS.requester, brandId: SEED_IDS.lumen };
    expect(() => insertCheck(db, { ...base, goal: "g".repeat(FIELD_CAPS.goal + 1) })).toThrow(FieldTooLongError);
    expect(() => insertCheck(db, { ...base, goal: "g", offerText: "o".repeat(FIELD_CAPS.offerText + 1) })).toThrow(FieldTooLongError);
  });
});

describe("builders clip legacy over-long rows", () => {
  it("a row written around the validation still yields a valid synthesis input", () => {
    const { check, routes } = lumenCheck();
    db.prepare("INSERT INTO answers (id, route_id, again, contact, note, created_at) VALUES ('ans_big', ?, 'yes', ?, ?, ?)")
      .run(routes[1].id, "c".repeat(900), "n".repeat(5000), DEMO_NOW);
    db.prepare("UPDATE creators SET name = ? WHERE id = ?").run("m".repeat(400), SEED_IDS.judgeA);
    const input = buildSynthesisInput(db, check.id)!;
    expect(SynthesizeBriefInputSchema.safeParse(input).success).toBe(true);
    const big = input.answers.find((a) => a.id === "ans_big")!;
    expect(big.contact).toHaveLength(FIELD_CAPS.contact);
    expect(big.note).toHaveLength(FIELD_CAPS.note);
    expect(input.context.mutualName).toHaveLength(FIELD_CAPS.personName);
  });
});

describe("listCitableIdsForOfferCheck", () => {
  it("adds the brand's public-fact ids to the check's citable ids", () => {
    const { check } = lumenCheck();
    const base = listCitableIdsForCheck(db, check.id);
    const ids = listCitableIdsForOfferCheck(db, check.id);
    for (const id of base) expect(ids.has(id)).toBe(true);
    for (const id of Object.values(DEMO_IDS.publicFacts)) expect(ids.has(id)).toBe(true);
    expect(ids.size).toBe(base.size + DEMO_PUBLIC_FACTS.length);
    expect(base.has(DEMO_IDS.publicFacts.lumenDomain)).toBe(false);
  });

  it("uses the given public facts instead, and adds none for non-demo brands", () => {
    const { check } = lumenCheck();
    const ids = listCitableIdsForOfferCheck(db, check.id, [{ id: "pf_custom", fact: "x" }]);
    expect(ids.has("pf_custom")).toBe(true);
    expect(ids.has(DEMO_IDS.publicFacts.lumenDomain)).toBe(false);
    const kettle = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: "br_kettle", goal: "recipe video" });
    expect([...listCitableIdsForOfferCheck(db, kettle.id)].sort()).toEqual(["ev_10", "ev_11", "ev_23"]);
    expect(listCitableIdsForOfferCheck(db, "chk_nope").size).toBe(0);
  });
});
