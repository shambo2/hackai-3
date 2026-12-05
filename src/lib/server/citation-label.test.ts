// CitationSource.label: human-readable source names so the board never shows raw ids.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CitationSourceSchema } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { citationLabel, citationSources } from "./views";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const NOW = new Date("2026-12-06T15:00:50.000Z");

describe("citationLabel", () => {
  it("names answers by the insider's first name and evidence by type and brand", () => {
    expect(citationLabel(db, "ans_seed_late")).toBe("Tessa's answer");
    expect(citationLabel(db, "ans_seed_ok")).toBe("Amara's answer");
    expect(citationLabel(db, "ev_lumen_invoice_1")).toBe("Invoice to Lumen Skincare");
    expect(citationLabel(db, "ev_lumen_email_1")).toBe("Email thread with Lumen Skincare");
    expect(citationLabel(db, "ev_lumen_post_1")).toBe("Post for Lumen Skincare");
    expect(citationLabel(db, "ev_glow_invoice_1")).toBe("Invoice to Glow Agency");
    expect(citationLabel(db, "pf_1", [{ id: "pf_1", fact: "x", source: "Trade press" }])).toBe("Public source: Trade press");
    expect(citationLabel(db, "nope")).toBeNull();
  });

  it("is carried on every resolved CitationSource and fits the contract", () => {
    const out = citationSources(db, null, ["ans_seed_late", "ev_lumen_invoice_1", "unknown_id"], NOW);
    expect(out.map((c) => c.label)).toEqual(["Tessa's answer", "Invoice to Lumen Skincare"]);
    for (const c of out) expect(CitationSourceSchema.parse(c)).toEqual(c);
  });
});

describe("invoice citation excerpt", () => {
  const excerpt = (checkId: string | null, id = "ev_lumen_invoice_1") => citationSources(db, checkId, [id], NOW)[0].excerpt;

  it("hides the amount until that insider answers on this check, then shows it", () => {
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel" });
    expect(excerpt(check.id)).not.toMatch(/\$/);
    const route = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_b"], score: 0.5 });
    insertAnswer(db, { routeId: route.id, again: "yes" });
    expect(excerpt(check.id)).toBe("Invoice to Lumen Skincare · $1,800 · 1 reel + 3 stories, paid net-60");
    expect(excerpt(null)).not.toMatch(/\$/);
  });

  it("redacts every evidence type's detail until the insider answers on this check", () => {
    const ids = ["ev_lumen_invoice_1", "ev_lumen_email_1", "ev_glow_invoice_1", "ev_06", "ev_lumen_post_1"];
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel" });
    const before = citationSources(db, check.id, ids, NOW);
    expect(before).toHaveLength(ids.length);
    for (const c of [...before, ...citationSources(db, null, ids, NOW)]) {
      expect(c.excerpt).not.toMatch(/@|net-|reminders|\$/i);
    }
    expect(before.find((c) => c.id === "ev_lumen_email_1")?.excerpt).toBe("Email thread with Lumen Skincare");

    const route = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_b"], score: 0.5 });
    insertAnswer(db, { routeId: route.id, again: "yes" });
    const after = citationSources(db, check.id, ids, NOW);
    expect(after.find((c) => c.id === "ev_lumen_email_1")?.excerpt).toMatch(/dana@lumenskincare\.example/);
    expect(after.find((c) => c.id === "ev_lumen_invoice_1")?.excerpt).toMatch(/net-60/);
    // Glow's invoice belongs to another insider who has not answered on this check: still redacted.
    expect(after.find((c) => c.id === "ev_glow_invoice_1")?.excerpt).toBe("Invoice to Glow Agency");
  });

  it("a seeded background answer on another check does not reveal the amount in a new check", () => {
    // Tessa answered on the seeded background check; ev_glow_invoice_1 is her $1,000 Glow invoice.
    expect(excerpt(SEED_IDS.backgroundCheck, "ev_glow_invoice_1")).toMatch(/\$1,000/);
    const fresh = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel" });
    expect(excerpt(fresh.id, "ev_glow_invoice_1")).not.toMatch(/\$/);
    // Noor (live stall insider) never answered anywhere, so her invoice stays redacted.
    expect(excerpt(SEED_IDS.backgroundCheck, "ev_03")).not.toMatch(/\$/);
  });
});
