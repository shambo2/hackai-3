// ui-reviewer findings on manager pages: (1) commission options do not overlap and stay
// consistent with the seed and parseCommissionMidpoint; (2) every manager citation carries a
// checkable excerpt built by code (contract terms only on a check where that client answered,
// never on /find); (3) label + author never repeat
// a name, and manager answers say "client", not "insider".
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CitationSourceSchema, FindManagersResponseSchema, MANAGER_COMMISSION_OPTIONS } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { resetAndSeed } from "@/lib/db/seed";
import { buildManagerWorld, SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { parseCommissionMidpoint } from "@/lib/graph";
import { publicFactsForBrand } from "./synthesis-input";
import { findManagers } from "./managers";
import { defaultManagerQuestions } from "./phone";
import { citationSource, citationSources } from "./views";

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => cleanup());

const NOW = new Date("2026-12-06T15:00:50.000Z");

/** "15-19%" -> [15..19]; "Under 15%" -> [0..14]; "30% or more" -> [30..100]. Whole percents. */
function band(label: string): number[] {
  const range = /^(\d+)-(\d+)%$/.exec(label);
  const under = /^Under (\d+)%$/.exec(label);
  const over = /^(\d+)% or more$/.exec(label);
  const [lo, hi] = range ? [Number(range[1]), Number(range[2])] : under ? [0, Number(under[1]) - 1] : over ? [Number(over[1]), 100] : [NaN, NaN];
  expect(Number.isFinite(lo) && Number.isFinite(hi), label).toBe(true);
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

describe("manager commission options (finding 1)", () => {
  it("the /a options do not overlap and cover 0-100% with no gap", () => {
    const opts = defaultManagerQuestions("Brightline Creator Management").find((q) => q.field === "commission_range")!.options;
    expect(opts).toEqual([...MANAGER_COMMISSION_OPTIONS]);
    expect(opts).toEqual(["Under 15%", "15-19%", "20-24%", "25-29%", "30% or more"]);
    const all = opts.flatMap(band);
    expect(new Set(all).size).toBe(all.length); // no percent in two options (20% is only in "20-24%")
    expect(all.length).toBe(101);
    expect(opts.filter((o) => band(o).includes(20))).toEqual(["20-24%"]);
  });

  it("parseCommissionMidpoint gives strictly increasing midpoints in option order", () => {
    const mids = MANAGER_COMMISSION_OPTIONS.map((o) => parseCommissionMidpoint(o));
    expect(mids).toEqual([15, 17, 22, 27, 30]);
  });

  it("every seeded client answer uses one of the options", () => {
    const answers = buildManagerWorld().answers;
    expect(answers.length).toBeGreaterThan(0);
    for (const a of answers) expect(MANAGER_COMMISSION_OPTIONS as readonly string[]).toContain(a.commission_range);
  });

  it("ranking with the new labels: Brightline first, Starpath's mean cut highest", async () => {
    const r = (await findManagers(db, SEED_IDS.requester))!;
    expect(r.managers[0].managerId).toBe(SEED_IDS.managerTop);
    expect(r.pickManagerId).toBe(SEED_IDS.managerTop);
    const pct = Object.fromEntries(r.managers.map((m) => [m.managerId, m.commissionPct]));
    expect(pct[SEED_IDS.managerTop]).toBe(17);
    expect(pct[SEED_IDS.managerMid]).toBe(22);
    // Only answers from creators like you count: Starpath's are "30% or more" (30) and maybe "25-29%" (27).
    expect(pct[SEED_IDS.managerRisky]).toBeGreaterThanOrEqual(27);
    expect(pct[SEED_IDS.managerRisky]!).toBeGreaterThan(pct[SEED_IDS.managerMid]!);
  });
});

describe("find page citations (finding 2)", () => {
  it("resolves every cited id with a checkable excerpt built from the answer fields", async () => {
    const r = FindManagersResponseSchema.parse(await findManagers(db, SEED_IDS.requester));
    const sources = new Map((r.sources ?? []).map((s) => [s.id, s]));
    const cited = new Set<string>();
    for (const m of r.managers) {
      [...m.commissionAnswerIds, ...m.signAgain.answerIds, ...m.dealsCameIn.answerIds, ...m.redFlags.flatMap((f) => f.answerIds)].forEach((id) => cited.add(id));
      m.readiness?.citations.forEach((c) => cited.add(c.id));
      m.happyClient?.answerIds.forEach((id) => cited.add(id));
    }
    expect(cited.size).toBeGreaterThan(0);
    for (const id of cited) expect(sources.has(id), id).toBe(true);

    expect(sources.get("ans_mgr_bright_1")).toMatchObject({
      kind: "answer",
      label: "Leah's answer",
      author: "Client of Brightline Creator Management",
      excerpt: "Cut: 15-19% · Contract: 6 months · Leaving: 30 days notice, no fee · Would sign again: yes · Got paid deals: yes · Contact: their talent lead, by email",
    });
    expect(sources.get("ans_mgr_star_1")?.excerpt).toBe(
      "Cut: 30% or more · Contract: 24 months · Leaving: buyout fee to leave early · Would sign again: no · Got paid deals: no · Flagged: charged a $299 upfront fee, took a 30% cut of self-found deals, 24 months exclusive",
    );
    for (const s of sources.values()) {
      expect(CitationSourceSchema.parse(s)).toEqual(s);
      expect(s.excerpt, s.id).toBeTruthy();
    }
  });

  it("contract citations say who signed and at how many followers, never the terms", async () => {
    const r = (await findManagers(db, SEED_IDS.requester))!;
    const contracts = (r.sources ?? []).filter((s) => s.kind === "contract");
    const readiness = r.managers.flatMap((m) => m.readiness?.citations ?? []).filter((c) => c.kind === "contract");
    for (const c of [...contracts, ...readiness]) {
      expect(c.excerpt).toMatch(/signed with .+\. Terms not shown\.$/);
      expect(c.excerpt).not.toMatch(/%|\$|fee|exclusive|month|notice|commission/i);
    }
    // No check (the /find page): hidden whoever has answered.
    expect(citationSource(db, null, "ev_mgr_bright_1", NOW)?.excerpt).toMatch(/^Leah signed with Brightline Creator Management at \d+(\.\d)?K followers\. Terms not shown\.$/);
  });

  it("on a check, a contract shows its terms once that client answered on that check (DECISIONS 2026-12-06)", () => {
    // Leah (ev_mgr_bright_1) answered on the seeded Brightline check: terms shown there.
    const shown = citationSource(db, SEED_IDS.managerTopCheck, "ev_mgr_bright_1", NOW)!;
    expect(shown.excerpt).toMatch(/15% commission/);
    expect(shown.excerpt).not.toMatch(/Terms not shown/);
    // Same contract on a check where Leah has not answered: hidden.
    const other = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerTop, goal: "sign with a manager" });
    const hidden = citationSource(db, other.id, "ev_mgr_bright_1", NOW)!;
    expect(hidden.excerpt).not.toMatch(/%|\$|fee|exclusive|month|notice|commission/i);
    expect(hidden.excerpt).toMatch(/signed with .+\. Terms not shown\.$/);
  });
});

describe("citation label and author (finding 3)", () => {
  it("manager answers: role 'Client of X', no repeated name, never 'insider'", () => {
    const c = citationSource(db, SEED_IDS.managerRiskyCheck, "ans_mgr_star_1", NOW)!;
    expect(c.label).toMatch(/'s answer$/);
    expect(c.author).toBe("Client of Starpath Talent Group");
    const first = c.label!.replace(/'s answer$/, "");
    expect(c.author).not.toContain(first);
    expect(`${c.label} from ${c.author}`).not.toMatch(/insider/i);
  });

  it("a live manager answer on a new check: fields excerpt, client role", () => {
    const check = insertCheck(db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerRisky, goal: "sign with a manager" });
    const route = insertRoute(db, { checkId: check.id, insiderId: "cr_m06", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m06"], score: 0.4 });
    const a = insertAnswer(db, { routeId: route.id, commissionRange: "25-29%", again: "no", dealsCameIn: "no", note: "free text note" });
    const c = citationSource(db, check.id, a.id, NOW)!;
    expect(c.author).toBe("Client of Starpath Talent Group");
    expect(c.excerpt).toBe("Cut: 25-29% · Would sign again: no · Got paid deals: no");
  });

  it("brand answers: role 'Insider at X', the label's name is not repeated", () => {
    const c = citationSource(db, SEED_IDS.backgroundCheck, "ans_seed_late", NOW)!;
    expect(c.label).toBe("Tessa's answer");
    expect(c.author).toBe("Insider at Lumen Skincare");
    expect(c.author).not.toContain("Tessa");
  });

  it("public facts: the label carries the source and there is no author to repeat it", () => {
    const facts = publicFactsForBrand(db, SEED_IDS.managerRisky);
    expect(facts.length).toBeGreaterThan(0);
    const out = citationSources(db, null, facts.map((f) => f.id), NOW, facts);
    for (const c of out) {
      expect(c.label).toMatch(/^Public source: /);
      expect(c.author).toBeUndefined();
      expect(c.excerpt).toBeTruthy();
    }
  });
});
