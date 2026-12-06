// Contract reveal rule (DECISIONS 2026-12-06), end to end through the API: on a manager check a
// contract's terms stay hidden (board chip, citations) until that client answers on that check,
// then the chip and the citation both show them; /api/managers/find, which belongs to no check,
// never shows them. A manager answer's excerpt never falls back to its free-text note.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, FindManagersResponseSchema, type BoardSnapshot } from "@/lib/api/contracts";
import { listRoutesForCheck } from "@/lib/db";
import { insertAnswer, insertCheck, insertRoute } from "@/lib/db/queries";
import { SEED_IDS } from "@/lib/db/seed-data";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { briefDueAt, settleBriefs } from "@/lib/server/brief";
import type { DraftIntroInput } from "@/lib/llm/schemas";
import { fallbackIntro } from "@/lib/server/intro";
import { findManagers } from "@/lib/server/managers";
import { publicFactsForBrand } from "@/lib/server/synthesis-input";
import { schedulerTick } from "@/lib/server/scheduler";
import { citationSource } from "@/lib/server/views";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const TERMS = /%|\$|fee|exclusive|month|notice|commission/i;
const NOW = new Date("2026-12-06T15:00:00.000Z");

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest({ DEMO_BRIEF_SETTLE_MS: "1000" });
});
afterEach(async () => {
  await env.restore();
});

async function snapshot(checkId: string): Promise<BoardSnapshot> {
  return BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
}

const contractIds = (creatorId: string): string[] =>
  env.db.prepare("SELECT id FROM evidence WHERE creator_id = ? AND type = 'contract' ORDER BY id").pluck().all(creatorId) as string[];

function contractChips(snap: BoardSnapshot) {
  return snap.insiders.flatMap((i) => i.evidence.map((e) => ({ insiderId: i.id, ...e }))).filter((e) => e.type === "contract");
}

function allCitations(snap: BoardSnapshot) {
  return [...snap.brief.items.flatMap((i) => i.citations), ...snap.offerFlags.flatMap((f) => f.citations)];
}

describe("contract terms on a manager check", () => {
  it("hidden in chips and citations before the client answers; both show them after", async () => {
    const res = await createCheck(postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter));
    expect(res.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(res);
    const route = listRoutesForCheck(env.db, checkId)[0];
    const client = route.insider_id;
    expect(client).toBe(SEED_IDS.managerRiskyClient);
    const ids = contractIds(client);
    expect(ids.length).toBeGreaterThan(0);

    // Before: every contract chip redacted, every citation (snapshot or direct) free of terms.
    const before = await snapshot(checkId);
    const chipsBefore = contractChips(before);
    expect(chipsBefore.length).toBeGreaterThan(0);
    for (const c of chipsBefore) {
      expect(c.redacted).toBe(true);
      expect(c.detail).not.toMatch(TERMS);
    }
    for (const c of allCitations(before)) if (c.kind === "contract") expect(c.excerpt ?? "").not.toMatch(TERMS);
    for (const id of ids) {
      const c = citationSource(env.db, checkId, id, NOW)!;
      expect(c.excerpt).not.toMatch(TERMS);
      expect(c.excerpt).toMatch(/signed with .+\. Terms not shown\.$/);
    }

    // The client answers on their phone.
    const ok = await answer(
      postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "30% or more", again: "no", dealsCameIn: "no", note: "private words here" }),
      ctx({ token: route.token_insider }),
    );
    expect(ok.status).toBe(200);
    const { answerId } = await body<{ answerId: string }>(ok);
    const due = briefDueAt(env.db, checkId);
    expect(due).not.toBeNull();
    schedulerTick(env.db, new Date(due!));
    await settleBriefs();

    // After: the client's contract chip and its citation show the same clipped terms.
    const after = await snapshot(checkId);
    const mine = contractChips(after).filter((c) => c.insiderId === client);
    expect(mine.length).toBe(ids.length);
    for (const chip of mine) {
      expect(chip.redacted).toBe(false);
      expect(chip.detail).toMatch(TERMS);
      const cite = citationSource(env.db, checkId, chip.id, NOW)!;
      expect(cite.excerpt).toBe(chip.detail);
      expect(cite.excerpt).not.toMatch(/Terms not shown/);
    }
    for (const c of allCitations(after)) {
      if (c.kind === "contract" && ids.includes(c.id)) expect(c.excerpt).toMatch(TERMS);
    }
    // Other clients of the same manager have not answered on this check: still hidden.
    for (const c of contractChips(after).filter((x) => x.insiderId !== client)) expect(c.detail).not.toMatch(TERMS);

    // The note never reaches a manager excerpt.
    const ans = citationSource(env.db, checkId, answerId, NOW)!;
    expect(ans.excerpt).toBe("Cut: 30% or more · Would sign again: no · Got paid deals: no");
    expect(JSON.stringify(after.brief.items.flatMap((i) => i.citations))).not.toContain("private words here");
  });
});

describe("/api/managers/find never shows contract terms", () => {
  it("even after every seeded client has answered on a check, and after a new answer", async () => {
    // Seeded clients already answered on the seeded manager checks; add one more live answer.
    const check = insertCheck(env.db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerTop, goal: "sign with a manager" });
    const route = insertRoute(env.db, { checkId: check.id, insiderId: "cr_m01", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m01"], score: 0.5 });
    insertAnswer(env.db, { routeId: route.id, commissionRange: "15-19%", again: "yes" });
    expect(citationSource(env.db, check.id, "ev_mgr_bright_1", NOW)?.excerpt).toMatch(TERMS);

    const r = FindManagersResponseSchema.parse(await findManagers(env.db, SEED_IDS.requester));
    const contracts = [
      ...(r.sources ?? []).filter((s) => s.kind === "contract"),
      ...r.managers.flatMap((m) => m.readiness?.citations ?? []).filter((c) => c.kind === "contract"),
    ];
    expect(contracts.length).toBeGreaterThan(0);
    for (const c of contracts) expect(c.excerpt ?? "").not.toMatch(TERMS);
  });
});

describe("UI review: citation type, author phrase, exit terms", () => {
  it("(a) public facts carry kindLabel 'Public source' on manager and brand checks; labels unchanged", () => {
    for (const brandId of [SEED_IDS.managerRisky, SEED_IDS.lumen]) {
      const facts = publicFactsForBrand(env.db, brandId);
      expect(facts.length).toBeGreaterThan(0);
      for (const f of facts) {
        const c = citationSource(env.db, null, f.id, NOW, facts)!;
        expect(c.kind).toBe("post");
        expect(c.kindLabel).toBe("Public source");
        expect(c.label).toBe(f.source ? `Public source: ${f.source}`.slice(0, 80) : "Public source");
      }
    }
    // Evidence and answers keep their type names (no kindLabel).
    expect(citationSource(env.db, SEED_IDS.managerTopCheck, "ev_mgr_bright_1", NOW)?.kindLabel).toBeUndefined();
    expect(citationSource(env.db, SEED_IDS.backgroundCheck, "ans_seed_late", NOW)?.kindLabel).toBeUndefined();
  });

  it("(b) answers carry an author phrase that follows the label", () => {
    const m = citationSource(env.db, SEED_IDS.managerTopCheck, "ans_mgr_bright_1", NOW)!;
    expect(`${m.label}, ${m.authorPhrase}`).toBe("Leah's answer, a client of Brightline Creator Management");
    expect(m.author).toBe("Client of Brightline Creator Management");
    const b = citationSource(env.db, SEED_IDS.backgroundCheck, "ans_seed_late", NOW)!;
    expect(`${b.label}, ${b.authorPhrase}`).toBe("Tessa's answer, an insider at Lumen Skincare");
    expect(b.author).toBe("Insider at Lumen Skincare");
  });

  it("(c) the manager excerpt includes the exit tap: 'Leaving: had to pay to leave'", () => {
    const check = insertCheck(env.db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerRisky, goal: "sign with a manager" });
    const route = insertRoute(env.db, { checkId: check.id, insiderId: "cr_m06", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m06"], score: 0.4 });
    const a = insertAnswer(env.db, { routeId: route.id, commissionRange: "30% or more", contractLength: "24 months or more", exitTerms: "Had to pay to leave", again: "no" });
    expect(citationSource(env.db, check.id, a.id, NOW)?.excerpt).toBe("Cut: 30% or more · Contract: 24 months or more · Leaving: had to pay to leave · Would sign again: no");
  });
});

describe("manager answer commission must be one of the options", () => {
  it("400 for a value outside MANAGER_COMMISSION_OPTIONS; 200 for an option", async () => {
    const { checkId } = await body<{ checkId: string }>(
      await createCheck(postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter)),
    );
    const route = listRoutesForCheck(env.db, checkId)[0];
    for (const bad of ["30%+", "15-20%", "lots"]) {
      const res = await answer(postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: bad, again: "no" }), ctx({ token: route.token_insider }));
      expect(res.status, bad).toBe(400);
    }
    expect(listRoutesForCheck(env.db, checkId)[0].status).toBe("pending");
    const ok = await answer(postReq(`/api/routes/${route.token_insider}/answer`, { commissionRange: "30% or more", again: "no" }), ctx({ token: route.token_insider }));
    expect(ok.status).toBe(200);
  });
});

describe("fallback intro reads as a sentence", () => {
  const base = { requester: { name: "Riley Moreau" }, mutual: { name: "Tamsin Reid" }, insider: { name: "Jules Moreno" } } as Omit<DraftIntroInput, "goal">;
  it("a verb goal follows I'm; a noun goal keeps 'working on a'", () => {
    expect(fallbackIntro({ ...base, goal: "deciding whether to sign with Starpath Talent Group" } as DraftIntroInput).body).toContain(
      "I'm deciding whether to sign with Starpath Talent Group and would",
    );
    expect(fallbackIntro({ ...base, goal: "Spring launch" } as DraftIntroInput).body).toContain("I'm working on a Spring launch and would");
  });
});

describe("manager answer excerpt never uses the note", () => {
  it("note only -> empty excerpt; fields + note -> fields only", () => {
    const check = insertCheck(env.db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerRisky, goal: "sign with a manager" });
    const route = insertRoute(env.db, { checkId: check.id, insiderId: "cr_m06", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m06"], score: 0.4 });
    const noteOnly = insertAnswer(env.db, { routeId: route.id, note: "secret note text" });
    expect(citationSource(env.db, check.id, noteOnly.id, NOW)?.excerpt).toBe("");
    const route2 = insertRoute(env.db, { checkId: check.id, insiderId: "cr_m07", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m07"], score: 0.3 });
    const both = insertAnswer(env.db, { routeId: route2.id, commissionRange: "25-29%", note: "secret note text" });
    const c = citationSource(env.db, check.id, both.id, NOW)!;
    expect(c.excerpt).toBe("Cut: 25-29%");
    expect(c.excerpt).not.toContain("secret");
  });
});
