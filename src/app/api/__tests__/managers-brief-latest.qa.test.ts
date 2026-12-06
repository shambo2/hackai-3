// QA (fix/manager-brief-latest): end to end through the API in DEMO_MODE, a manager check whose
// client answers again yields a brief (and offer input) that cites only each client's LATEST
// answer, never an older one of the same client; counts match the /managers card.
// Prints the Starpath and Brightline briefs so the wording can be read.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema } from "@/lib/api/contracts";
import { listRoutesForCheck } from "@/lib/db";
import { SEED_IDS } from "@/lib/db/seed-data";
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { briefDueAt, buildBrief, settleBriefs } from "@/lib/server/brief";
import { findManagers } from "@/lib/server/managers";
import { buildCheckOfferInput, buildSynthesisInput } from "@/lib/server/synthesis-input";
import { schedulerTick } from "@/lib/server/scheduler";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest({ DEMO_BRIEF_SETTLE_MS: "1000" });
});
afterEach(async () => {
  await env.restore();
});

/** answer id -> client (insider) id, for every answer on any route. */
function clientOf(): Map<string, string> {
  const rows = env.db.prepare("SELECT a.id AS id, r.insider_id AS insider FROM answers a JOIN routes r ON r.id = a.route_id").all() as {
    id: string;
    insider: string;
  }[];
  const m = new Map<string, string>();
  for (const r of rows) m.set(r.id, r.insider);
  return m;
}

/** Answer ids that are NOT their client's latest answer about this manager (created_at, then id). */
function olderAnswerIds(managerId: string): Set<string> {
  const rows = env.db
    .prepare(
      `SELECT a.id AS id, r.insider_id AS insider, a.created_at AS at FROM answers a
       JOIN routes r ON r.id = a.route_id JOIN checks c ON c.id = r.check_id WHERE c.brand_id = ?`,
    )
    .all(managerId) as { id: string; insider: string; at: string }[];
  const latest = new Map<string, { id: string; at: string }>();
  for (const r of rows) {
    const cur = latest.get(r.insider);
    if (!cur || r.at > cur.at || (r.at === cur.at && r.id > cur.id)) latest.set(r.insider, { id: r.id, at: r.at });
  }
  const keep = new Set([...latest.values()].map((v) => v.id));
  return new Set(rows.filter((r) => !keep.has(r.id)).map((r) => r.id));
}

async function runCheck(brand: string, client: string, taps: Record<string, string>) {
  const res = await createCheck(postReq("/api/checks", { brand, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  const route = listRoutesForCheck(env.db, checkId).find((r) => r.insider_id === client)!;
  expect(route).toBeDefined();
  const ok = await answer(postReq(`/api/routes/${route.token_insider}/answer`, taps), ctx({ token: route.token_insider }));
  expect(ok.status).toBe(200);
  const { answerId } = await body<{ answerId: string }>(ok);
  // One-route checks auto-build; a check with other routes still open is built as /admin would.
  const due = briefDueAt(env.db, checkId);
  if (due) {
    schedulerTick(env.db, new Date(due));
    await settleBriefs();
  } else await buildBrief(env.db, checkId);
  const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
  expect(snap.brief.ready).toBe(true);
  return { checkId, answerId, insider: route.insider_id, snap };
}

function print(label: string, items: { kind: string; text: string; citations: { id: string }[] }[]) {
  if (!process.env.QA_PRINT) return;
  console.log(`\n=== ${label} ===\n` + items.map((i) => `[${i.kind}] ${i.text}  <${i.citations.map((c) => c.id).join(", ")}>`).join("\n"));
}

describe("QA: manager brief cites only each client's latest answer (DEMO_MODE, through the API)", () => {
  it("Starpath: client answers again; brief + offer input skip his seeded answer; counts == card", async () => {
    const { checkId, answerId, insider, snap } = await runCheck(DEMO_MANAGER_ENTITIES.risky.name, SEED_IDS.managerRiskyClient, {
      commissionRange: "30% or more",
      contractLength: "24 months or more",
      exitTerms: "Had to pay to leave",
      dealsCameIn: "no",
      again: "no",
    });
    expect(insider).toBe(SEED_IDS.managerRiskyClient);
    print("Starpath brief (live answer from the seeded client)", snap.brief.items);
    const older = olderAnswerIds(SEED_IDS.managerRisky);
    expect(older.has("ans_mgr_star_1")).toBe(true);
    for (const i of snap.brief.items) {
      expect(i.citations.length).toBeGreaterThan(0);
      for (const c of i.citations) expect(older.has(c.id), `${i.text} cites older ${c.id}`).toBe(false);
    }
    expect(snap.brief.items.some((i) => i.citations.some((c) => c.id === answerId))).toBe(true);
    const texts = snap.brief.items.map((i) => i.text).join("\n");
    // Manager answers carry no free-text red flags any more: the fee line counts clients whose own
    // answer or contract shows the fee, and every amount comes from those clients' records.
    expect(texts).toMatch(/All 3 clients had to pay an upfront fee \(\$\d+ and \$\d+\) before any deal\./);

    const offer = buildCheckOfferInput(env.db, checkId, { offerText: "A $299 fee sets up your media kit." });
    for (const a of offer!.answers) expect(older.has(a.id)).toBe(false);

    // One answer per client in the brief input.
    const input = buildSynthesisInput(env.db, checkId)!;
    const clients = clientOf();
    const ids = input.answers.map((a) => clients.get(a.id));
    expect(new Set(ids).size).toBe(ids.length);

    const card = (await findManagers(env.db, SEED_IDS.requester))!.managers.find((m) => m.managerId === SEED_IDS.managerRisky)!;
    expect(input.answers.length).toBe(card.answerCount);
    expect(input.answers.filter((a) => a.again === "yes").length).toBe(card.signAgain.yes);
    expect(input.answers.filter((a) => a.dealsCameIn === "yes").length).toBe(card.dealsCameIn.yes);
  });

  it("Starpath: the client answers again and skips 'paid deals'; the brief counts deals out of who answered, like the card", async () => {
    const { checkId, snap } = await runCheck(DEMO_MANAGER_ENTITIES.risky.name, SEED_IDS.managerRiskyClient, {
      commissionRange: "30% or more",
      contractLength: "24 months or more",
      again: "no",
    });
    print("Starpath brief (live answer skips paid deals)", snap.brief.items);
    const card = (await findManagers(env.db, SEED_IDS.requester))!.managers.find((m) => m.managerId === SEED_IDS.managerRisky)!;
    expect(card.dealsCameIn.answered).toBe(2);
    expect(card.signAgain.answered).toBe(3);
    const texts = snap.brief.items.map((i) => i.text);
    expect(texts[0]).toBe("None of the 3 clients would sign again. Of the 2 who answered about paid deals, one said none came in and one was unsure.");
    expect(texts.join(" ")).not.toMatch(/(two|three|\d) of the 3 clients said (no )?paid deals/i);
    expect(buildSynthesisInput(env.db, checkId)!.answers).toHaveLength(3);
  });

  it("Brightline: Leah answers again WITHOUT a contact; her old contact line is not cited or shown", async () => {
    const { checkId, insider, snap } = await runCheck(DEMO_MANAGER_ENTITIES.top.name, SEED_IDS.managerHappyClient, {
      commissionRange: "15-19%",
      contractLength: "6 months or less",
      exitTerms: "30 days notice, no fee",
      dealsCameIn: "yes",
      again: "yes",
    });
    expect(insider).toBe(SEED_IDS.managerHappyClient);
    print("Brightline brief (Leah answers again, no contact)", snap.brief.items);
    const older = olderAnswerIds(SEED_IDS.managerTop);
    expect(older.has("ans_mgr_bright_1")).toBe(true);
    for (const i of snap.brief.items) for (const c of i.citations) expect(older.has(c.id), `${i.text} cites older ${c.id}`).toBe(false);
    const texts = snap.brief.items.map((i) => i.text).join("\n");
    expect(texts).not.toMatch(/talent lead/i); // only in Leah's older answer
    expect(texts).toContain("Talk to a client before you sign. All 3 clients would sign again and said paid deals came in.");
    for (const i of snap.brief.items.filter((x) => x.kind === "contact")) expect(i.text).toMatch(/^(Talk to|A client says|A client dealt with)/);

    const card = (await findManagers(env.db, SEED_IDS.requester))!.managers.find((m) => m.managerId === SEED_IDS.managerTop)!;
    const input = buildSynthesisInput(env.db, checkId)!;
    expect(input.answers.length).toBe(card.answerCount);
    expect(input.answers.filter((a) => a.again === "yes").length).toBe(card.signAgain.yes);
    expect(input.answers.filter((a) => a.dealsCameIn === "yes").length).toBe(card.dealsCameIn.yes);
  });

  it("seed briefs print for Starpath and Brightline (no live answer)", async () => {
    const { demoSynthesizeManagerBrief } = await import("@/lib/llm/demo-managers");
    for (const [label, chk] of [
      ["Starpath seed", SEED_IDS.managerRiskyCheck],
      ["Brightline seed", SEED_IDS.managerTopCheck],
    ] as const) {
      const out = demoSynthesizeManagerBrief(buildSynthesisInput(env.db, chk)!) as { items: { kind: string; text: string; citations: string[] }[] };
      print(label, out.items.map((i) => ({ ...i, citations: i.citations.map((id) => ({ id })) })));
      expect(out.items.length).toBeGreaterThan(0);
    }
  });
});
