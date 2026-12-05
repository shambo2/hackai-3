// CitationSource.label: human-readable source names so the board never shows raw ids.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CitationSourceSchema } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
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
    expect(citationLabel(db, "ev_lumen_email_1")).toBe("Email with Lumen Skincare");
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
