import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureLlm, DEMO_IDS, MemoryLlmCache, resetLlmRuntime, synthesizeBrief } from "@/lib/llm";
import { TEST_CONFIG } from "@/lib/llm/test-helpers";
import { createCheckWithRoutes } from "@/lib/server/checks";
import { buildSynthesisInput } from "@/lib/server/synthesis-input";
import { insertGroundedBriefItems } from "./brief-items";
import type { Db } from "./open";
import { insertBriefItem, listBriefItems, UngroundedBriefItemError } from "./queries";
import { resetAndSeed } from "./seed";
import { DEMO_NOW, SEED_IDS } from "./seed-data";
import { openTempDb } from "./test-utils";

let db: Db;
let cleanup: () => void;
let checkId: string;

beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  checkId = createCheckWithRoutes(db, {
    requesterId: SEED_IDS.requester,
    brandId: SEED_IDS.lumen,
    goal: "paid reel deal",
    now: new Date(DEMO_NOW),
  }).check.id;
});
afterEach(() => {
  resetLlmRuntime();
  cleanup();
});

const count = () => listBriefItems(db, checkId).length;

describe("insertBriefItem (low level)", () => {
  it("rejects empty citations with a typed error", () => {
    const err = (() => {
      try {
        insertBriefItem(db, { checkId, kind: "ask_for", text: "x", citations: [] });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(UngroundedBriefItemError);
    expect(err).toMatchObject({ code: "ungrounded_brief_item", reason: "no_citations" });
    expect(count()).toBe(0);
  });

  it("rejects an unknown id, including another brand's evidence", () => {
    expect(() => insertBriefItem(db, { checkId, kind: "avoid", text: "x", citations: [DEMO_IDS.evidence.lumenInvoice, "ans_made_up"] })).toThrow(
      expect.objectContaining({ reason: "unknown_citation", unknownIds: ["ans_made_up"] }),
    );
    expect(() => insertBriefItem(db, { checkId, kind: "avoid", text: "x", citations: ["ev_10"] })).toThrow(UngroundedBriefItemError);
    expect(count()).toBe(0);
  });

  it("accepts a grounded item", () => {
    const row = insertBriefItem(db, { checkId, kind: "red_flag", text: "Agency paid 97 days late", citations: [DEMO_IDS.answers.seedLate] });
    expect(JSON.parse(row.citations_json)).toEqual([DEMO_IDS.answers.seedLate]);
    expect(count()).toBe(1);
  });

  it("the DB trigger (migration 3) blocks raw empty or malformed citations", () => {
    const raw = (c: string) =>
      db.prepare("INSERT INTO brief_items (id, check_id, kind, text, citations_json) VALUES (?, ?, 'opener', 't', ?)").run(`bi_${c.length}${Math.random()}`, checkId, c);
    for (const bad of ["[]", "", "not json", "{}", "[1]", '[""]']) expect(() => raw(bad)).toThrow(/non-empty JSON array/);
    raw(JSON.stringify(["ev_lumen_email_1"]));
    const row = listBriefItems(db, checkId)[0];
    expect(() => db.prepare("UPDATE brief_items SET citations_json = '[]' WHERE id = ?").run(row.id)).toThrow(/non-empty JSON array/);
  });
});

describe("insertGroundedBriefItems", () => {
  it("a mixed batch inserts only grounded items, in order, and returns the dropped ones", () => {
    const items = [
      { kind: "ask_for" as const, text: "Ask for $1,800", citations: [DEMO_IDS.evidence.lumenInvoice, DEMO_IDS.answers.seedOk] },
      { kind: "opener" as const, text: "Uncited opener", citations: [] },
      { kind: "contact" as const, text: "Ask for Dana", citations: [DEMO_IDS.answers.judgeB] }, // not answered yet
      { kind: "avoid" as const, text: "Avoid Glow Agency", citations: [DEMO_IDS.answers.seedLate] },
    ];
    const { kept, dropped } = insertGroundedBriefItems(db, checkId, items);
    expect(kept.map((r) => r.text)).toEqual(["Ask for $1,800", "Avoid Glow Agency"]);
    expect(dropped.map((d) => [d.item.text, d.reason])).toEqual([
      ["Uncited opener", "no_citations"],
      ["Ask for Dana", "unknown_citation"],
    ]);
    expect(listBriefItems(db, checkId).map((r) => r.text)).toEqual(["Ask for $1,800", "Avoid Glow Agency"]);
  });

  it("model output (DEMO_MODE) citing a not-yet-existing answer never reaches the DB", async () => {
    configureLlm({ cache: new MemoryLlmCache(), config: { ...TEST_CONFIG, demoMode: true, apiKey: undefined }, logger: () => {} });
    const input = buildSynthesisInput(db, checkId)!;
    // Simulate a model that also emits a hallucinated, uncited-in-practice line.
    const items = [
      ...(await synthesizeBrief(input.answers, input.evidence, input.context)),
      { kind: "ask_for" as const, text: "Invented claim", citations: ["ev_does_not_exist"] },
    ];
    const { kept, dropped } = insertGroundedBriefItems(db, checkId, items);
    expect(dropped.length).toBeGreaterThan(0);
    const stored = listBriefItems(db, checkId);
    expect(stored).toHaveLength(kept.length);
    const storedCitations = stored.flatMap((r) => JSON.parse(r.citations_json) as string[]);
    expect(storedCitations).not.toContain("ev_does_not_exist");
    expect(storedCitations).not.toContain(DEMO_IDS.answers.judgeB);
    for (const r of stored) expect((JSON.parse(r.citations_json) as string[]).length).toBeGreaterThan(0);
  });
});
