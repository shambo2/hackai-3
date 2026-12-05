// CitationSource.label: human-readable source names so the board never shows raw ids.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CitationSourceSchema } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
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
    expect(citationLabel(db, "ev_lumen_invoice_1")).toBe("Invoice to Lumen Skincare");
    expect(citationLabel(db, "ev_lumen_email_1")).toBe("Email thread with Lumen Skincare");
    expect(citationLabel(db, "ev_lumen_post_1")).toBe("Post for Lumen Skincare");
    expect(citationLabel(db, "ev_glow_invoice_1")).toBe("Invoice to Glow Agency");
    expect(citationLabel(db, "pf_1", [{ id: "pf_1", fact: "x", source: "Trade press" }])).toBe("Public source: Trade press");
    expect(citationLabel(db, "nope")).toBeNull();
  });

  it("is carried on every resolved CitationSource and fits the contract", () => {
    const out = citationSources(db, ["ans_seed_late", "ev_lumen_invoice_1", "unknown_id"], NOW);
    expect(out.map((c) => c.label)).toEqual(["Tessa's answer", "Invoice to Lumen Skincare"]);
    for (const c of out) expect(CitationSourceSchema.parse(c)).toEqual(c);
  });
});

describe("invoice citation excerpt", () => {
  const excerpt = () => citationSources(db, ["ev_lumen_invoice_1"], NOW)[0].excerpt;

  it("hides the amount until that insider answers, then shows it", () => {
    expect(excerpt()).not.toMatch(/\$/);
    const check = insertCheck(db, { requesterId: "cr_you", brandId: "br_lumen", goal: "paid reel" });
    const route = insertRoute(db, { checkId: check.id, insiderId: "cr_judge_b", path: ["cr_you", "cr_judge_b"], score: 0.5 });
    insertAnswer(db, { routeId: route.id, again: "yes" });
    expect(excerpt()).toBe("Invoice to Lumen Skincare · $1,800 · 1 reel + 3 stories, paid net-60");
  });
});
