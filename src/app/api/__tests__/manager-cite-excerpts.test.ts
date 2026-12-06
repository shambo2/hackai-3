// ui-reviewer finding (managers loop 3): a manager line that names a red flag must cite at
// least one answer whose source quote shows that flag. The manager answer excerpt now carries the
// client's red flags as fixed kind labels ("Flagged: upfront fee, ...") and the contact as a fixed
// role phrasing ("Contact: their talent lead, by email"), never free text, an email or a phone number. Brand excerpts are unchanged. Also: a 3-hop referral note asks the friend to
// pass it to the next hop, and /managers sends the average cut as a whole percent.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, FindManagersResponseSchema, type CitationSource } from "@/lib/api/contracts";
import { insertAnswer, insertCheck, insertRoute, listRoutesForCheck } from "@/lib/db";
import type { AnswerRow } from "@/lib/db/types";
import { SEED_IDS } from "@/lib/db/seed-data";
import { DEMO_MANAGER_ENTITIES, DEMO_MANAGER_OFFER_TEXT } from "@/lib/llm/demo-ids";
import { demoSynthesizeManagerBrief } from "@/lib/llm/demo-managers";
import { BriefOutputSchema } from "@/lib/llm/schemas";
import { buildManagerRehearsedInputs } from "@/lib/llm/warm";
import { briefDueAt, settleBriefs } from "@/lib/server/brief";
import { chainReferralIntro, findManagers } from "@/lib/server/managers";
import { schedulerTick } from "@/lib/server/scheduler";
import { citationSource, managerAnswerExcerpt, managerContactExcerpt, managerFlagsExcerpt } from "@/lib/server/views";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { POST as offer } from "../checks/[id]/offer/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { POST as adminBuildBrief } from "../admin/build-brief/route";
import { adminHeaders, body, ctx, getReq, postReq, presenter, REHEARSED_TAPS, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest({ DEMO_BRIEF_SETTLE_MS: "1000" });
});
afterEach(async () => {
  await env.restore();
});

const NOW = new Date("2026-12-06T15:00:50.000Z");
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
/** The fixed excerpt label per counted red-flag kind ("other" never shows). */
const FLAG_LABEL: Record<string, string> = { upfront_fee: "upfront fee", cut_of_own_deals: "cut of own deals", long_exclusive: "long lock-in" };

/** Flag topics a line can name, and what a cited excerpt must then show. */
const TOPICS: { name: string; line: RegExp; excerpt: RegExp }[] = [
  { name: "upfront fee", line: /\b(upfront|onboarding|setup|signing) fee|\bpaid one\b|\bfee\b/i, excerpt: /up\s*-?\s*front|signing fee|pay to join/i },
  { name: "self-found cut", line: /self-found|found themselves|find yourself|found yourself|own deals/i, excerpt: /self\s*-?\s*found|own deal|deals i found/i },
];

function expectFlagShown(text: string, cites: readonly CitationSource[]) {
  const answers = cites.filter((c) => c.kind === "answer");
  for (const t of TOPICS) {
    if (!t.line.test(text) || answers.length === 0) continue;
    expect(
      answers.some((c) => t.excerpt.test(c.excerpt ?? "")),
      `"${text}" names ${t.name} but no cited answer shows it: ${answers.map((c) => `${c.id}=${c.excerpt}`).join(" | ")}`,
    ).toBe(true);
  }
}

describe("/managers red-flag stats cite answers that show the flag", () => {
  it("every cited answer of each red-flag stat shows that flag in its excerpt", async () => {
    const ids = env.db.prepare("SELECT id FROM creators ORDER BY id").pluck().all() as string[];
    let checked = 0;
    for (const id of [SEED_IDS.requester, ...ids]) {
      const r = FindManagersResponseSchema.parse(await findManagers(env.db, id));
      const sources = new Map((r.sources ?? []).map((s) => [s.id, s]));
      for (const m of r.managers) {
        for (const f of m.redFlags) {
          expect(f.answerIds.length).toBeGreaterThan(0);
          if (f.kind === "other") continue;
          for (const aid of f.answerIds) {
            const ex = sources.get(aid)?.excerpt ?? "";
            expect(ex, `${m.name} "${f.label}" cites ${aid}`).toContain("Flagged: ");
            expect(ex, `${m.name} "${f.label}" cites ${aid}`).toContain(FLAG_LABEL[f.kind]);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("the Starpath fee stat (Charged an upfront fee) cites answers that show the fee", async () => {
    const r = (await findManagers(env.db, SEED_IDS.requester))!;
    const star = r.managers.find((m) => m.managerId === SEED_IDS.managerRisky)!;
    const fee = star.redFlags.find((f) => f.kind === "upfront_fee")!;
    expect(fee.label).toBe("Charged an upfront fee");
    const sources = new Map((r.sources ?? []).map((s) => [s.id, s]));
    expect(sources.get("ans_mgr_star_1")?.excerpt).toBe(
      "Cut: 30% or more · Contract: 24 months · Leaving: buyout fee to leave early · Would sign again: no · Got paid deals: no · Flagged: upfront fee $299, cut of own deals, long lock-in",
    );
    // Seed nit: the exit tap reads "Leaving: paid a buyout", not "paid a buyout to leave".
    expect(sources.get("ans_mgr_star_2")?.excerpt).toBe(
      "Cut: 25-29% · Contract: 18 months · Leaving: paid a buyout · Would sign again: no · Got paid deals: no · Flagged: upfront fee $249, cut of own deals, long lock-in",
    );
    for (const id of fee.answerIds) expect(sources.get(id)?.excerpt).toMatch(/upfront fee/i);
  });

  it("the average cut is a whole percent", async () => {
    for (const id of [SEED_IDS.requester, "cr_judge_a", "cr_m05"]) {
      const r = (await findManagers(env.db, id))!;
      for (const m of r.managers) if (m.commissionPct !== null) expect(Number.isInteger(m.commissionPct), `${m.name} ${m.commissionPct}`).toBe(true);
    }
  });
});

describe("manager brief and offer lines cite answers that show the flag", () => {
  it("fee and self-found lines in the brief and offer flags cite an answer that shows them", async () => {
    const res = await createCheck(
      postReq("/api/checks", { brand: DEMO_MANAGER_ENTITIES.risky.name, goal: DEMO_MANAGER_ENTITIES.goal, kind: "manager" }, presenter),
    );
    expect(res.status).toBe(201);
    const { checkId } = await body<{ checkId: string }>(res);
    const route = listRoutesForCheck(env.db, checkId)[0];
    const ok = await answer(
      postReq(`/api/routes/${route.token_insider}/answer`, {
        commissionRange: "30% or more",
        contractLength: "24 months or more",
        exitTerms: "Had to pay to leave",
        dealsCameIn: "no",
        again: "no",
      }),
      ctx({ token: route.token_insider }),
    );
    expect(ok.status).toBe(200);
    const due = briefDueAt(env.db, checkId)!;
    schedulerTick(env.db, new Date(due));
    await settleBriefs();
    expect((await offer(postReq("", { offerText: DEMO_MANAGER_OFFER_TEXT }, presenter), ctx({ id: checkId }))).status).toBe(200);

    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
    expect(snap.brief.items.length).toBeGreaterThan(0);
    const feeLines = [...snap.brief.items.map((i) => i.text), ...snap.offerFlags.map((f) => `${f.claim} ${f.reason ?? ""}`)].filter((t) => TOPICS[0].line.test(t));
    expect(feeLines.length).toBeGreaterThan(0);
    for (const i of snap.brief.items) expectFlagShown(i.text, i.citations);
    // F9 for the numbers: every dollar amount a brief line prints shows in one of its cited excerpts.
    const feeLine = snap.brief.items.find((i) => /upfront fee/i.test(i.text) && /\$\d/.test(i.text));
    expect(feeLine?.text).toMatch(/\$299/);
    expect(feeLine?.text).toMatch(/\$249/);
    for (const i of snap.brief.items) {
      for (const amt of i.text.match(/\$\s?\d[\d,]*\d|\$\d/g) ?? []) {
        expect(
          i.citations.some((c) => (c.excerpt ?? "").includes(amt)),
          `"${i.text}" prints ${amt} but no cited excerpt shows it: ${i.citations.map((c) => `${c.id}=${c.excerpt}`).join(" | ")}`,
        ).toBe(true);
      }
    }
    for (const f of snap.offerFlags) expectFlagShown(`${f.claim} ${f.reason ?? ""}`, f.citations);
  });
});

describe("no email or phone number in a manager excerpt", () => {
  it("contact is a fixed role phrasing or 'shared a contact'; flags are fixed kind labels", () => {
    expect(managerContactExcerpt("Their talent lead, by email")).toBe("their talent lead, by email");
    expect(managerContactExcerpt("talent.lead@starpath.example")).toBe("shared a contact");
    expect(managerContactExcerpt("Email: talent.lead@starpath.example")).toBe("shared a contact");
    expect(managerContactExcerpt("Talent lead, talent.lead@starpath.example")).toBe("their talent lead");
    expect(managerContactExcerpt("Dana Kim at the front desk, call 416 555 0199")).toBe("shared a contact");
    expect(managerContactExcerpt("Ask for Dana, the account manager, on Instagram")).toBe("their account manager, by DM");
    expect(managerContactExcerpt("Founder")).toBe("their founder");
    expect(managerContactExcerpt("+1 416 555 0199")).toBe("shared a contact");
    expect(managerContactExcerpt("  ")).toBeNull();
    expect(managerFlagsExcerpt("None")).toBeNull();
    expect(managerFlagsExcerpt("Upfront fee, write to pay@starpath.example")).toBe("upfront fee");
    expect(managerFlagsExcerpt("Rude on calls; ghosted me for weeks")).toBeNull();
    // A dollar amount is the one thing taken from the text: "$" and digits only, on the fee label.
    expect(managerFlagsExcerpt("Charged a $299 upfront fee. Signing fee again. 24 months exclusive")).toBe("upfront fee $299, long lock-in");
    expect(managerFlagsExcerpt("Upfront fee of $249. Cut of self-found deals.")).toBe("upfront fee $249, cut of own deals");
    expect(managerFlagsExcerpt("Charged a $1,299 upfront fee, then $ 50 more")).toBe("upfront fee $1,299 and $50");
    // No fee flag: an amount never shows on its own.
    expect(managerFlagsExcerpt("Took 30% of a $5,000 deal; 24 months exclusive")).toBe("long lock-in");
    expect(managerFlagsExcerpt(null)).toBeNull();
  });

  it("every seeded manager contact renders as a fixed role phrasing", () => {
    const contacts = env.db.prepare("SELECT contact FROM answers WHERE commission_range IS NOT NULL AND contact IS NOT NULL").pluck().all() as string[];
    expect(contacts.length).toBeGreaterThan(0);
    for (const c of contacts) expect(managerContactExcerpt(c), c).toMatch(/^(their [a-z ]+(, by (email|phone|text|DM))?|shared a contact)$/);
    expect(citationSource(env.db, null, "ans_mgr_bright_1", NOW)?.excerpt).toContain("Contact: their talent lead, by email");
  });

  it("every manager answer excerpt, seeded and live, is free of emails", () => {
    const check = insertCheck(env.db, { requesterId: SEED_IDS.requester, brandId: SEED_IDS.managerRisky, goal: "sign with a manager" });
    const route = insertRoute(env.db, { checkId: check.id, insiderId: "cr_m06", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m06"], score: 0.4 });
    const live = insertAnswer(env.db, {
      routeId: route.id,
      commissionRange: "25-29%",
      again: "no",
      contact: "owner@starpath.example",
      redFlags: "Upfront fee. Reach me at me@creator.example",
      note: "free text note: call me",
    });
    const c = citationSource(env.db, check.id, live.id, NOW)!;
    expect(c.excerpt).toBe("Cut: 25-29% · Would sign again: no · Flagged: upfront fee · Contact: shared a contact");
    expect(c.excerpt).not.toContain("free text note");

    const rows = env.db.prepare("SELECT * FROM answers WHERE commission_range IS NOT NULL").all() as AnswerRow[];
    expect(rows.length).toBeGreaterThan(5);
    for (const a of rows) expect(managerAnswerExcerpt(a), a.id).not.toMatch(EMAIL);
  });
});

describe("brand answer excerpts are unchanged", () => {
  it("brand answers keep note-or-fields, with no Flagged/Contact labels", () => {
    const old = (a: AnswerRow): string => {
      if (a.note?.trim()) return a.note.trim();
      const parts = [a.rate_range, a.days_to_pay_label ?? (a.days_to_pay != null ? `paid in ${a.days_to_pay} days` : null), a.contact].filter(
        (x): x is string => Boolean(x && x.trim()),
      );
      if (a.again) parts.push(`would work again: ${a.again}`);
      return parts.join(" · ");
    };
    const rows = env.db
      .prepare("SELECT a.* FROM answers a JOIN routes r ON r.id = a.route_id JOIN checks c ON c.id = r.check_id JOIN brands b ON b.id = c.brand_id WHERE b.kind <> 'manager'")
      .all() as AnswerRow[];
    expect(rows.length).toBeGreaterThan(0);
    for (const a of rows) {
      const route = env.db.prepare("SELECT check_id FROM routes WHERE id = ?").pluck().get(a.route_id) as string;
      const c = citationSource(env.db, route, a.id, NOW)!;
      expect(c.excerpt, a.id).toBe(old(a).slice(0, 500));
      expect(c.excerpt).not.toMatch(/Flagged:|Contact:/);
    }
  });
});

describe("3-hop referral note goes to the next hop", () => {
  it("Judge A -> Riley -> Tamsin -> Leah: asks Riley to pass it to Tamsin, who can pass it to Leah", async () => {
    const r = (await findManagers(env.db, "cr_judge_a"))!;
    const pick = r.managers.find((m) => m.managerId === r.pickManagerId)!;
    expect(pick.referral!.hops.map((h) => h.name)).toEqual(["Judge A", "Riley Moreau", "Tamsin Reid", "Leah Ferreira"]);
    const intro = pick.referral!.intro!;
    expect(intro.body).toMatch(/^Hi Riley, could you pass this to Tamsin, who can pass it to Leah\?/);
    expect(intro.body).not.toMatch(/pass this to Leah/);
    expect(intro.body.trim().split(/\s+/).length).toBeLessThan(90);
    expect(intro.citations).toEqual(pick.happyClient!.answerIds);
  });

  it("2-hop pick is unchanged: Riley -> Tamsin -> Leah", async () => {
    const r = (await findManagers(env.db, SEED_IDS.requester))!;
    const pick = r.managers.find((m) => m.managerId === r.pickManagerId)!;
    expect(pick.referral!.hopCount).toBe(2);
    expect(pick.referral!.intro!.body).toMatch(/^Hi Tamsin, could you pass this to Leah\?/);
  });

  it("chainReferralIntro keeps full names when first names clash", () => {
    const i = chainReferralIntro({ requester: "Ana Ruiz", mutual: "Sam Lee", next: "Sam Rivera", client: "Leah Ferreira", manager: "Brightline Creator Management" }, ["a1", "a1"]);
    expect(i.body).toMatch(/^Hi Sam Lee, could you pass this to Sam Rivera, who can pass it to Leah\?/);
    expect(i.body.endsWith("\n\nAna")).toBe(true);
    expect(i.citations).toEqual(["a1"]);
  });
});

describe("brief fee amounts match the excerpt amounts", () => {
  it("a trailing comma after an amount is dropped in the brief, as in the excerpt ($299, not $299,)", () => {
    const base = buildManagerRehearsedInputs().riskyBrief;
    const answers = base.answers.map((a) => (a.id === "ans_mgr_star_2" ? { ...a, redFlags: "Upfront fee of $299, then 18 months exclusive" } : { ...a, redFlags: null }));
    const evidence = base.evidence.filter((e) => !/\$/.test(e.detail));
    const out = BriefOutputSchema.parse(demoSynthesizeManagerBrief({ ...base, answers, evidence }));
    const fee = out.items.find((i) => /upfront fee/.test(i.text))!;
    expect(fee.text).toContain("($299)");
    expect(managerFlagsExcerpt("Upfront fee of $299, then 18 months exclusive")).toBe("upfront fee $299, long lock-in");
  });
});

// F9 (ui-reviewer, fix/starpath-contact): the Starpath brief printed "scouts@starpathtalent.example"
// citing an email thread whose excerpt, before its owner answered on that check, is only "Email
// thread with Starpath Talent Group". Every email address and dollar amount a DEMO_MODE brief line
// prints must show in one of the excerpts it cites, through the real API, Starpath and Lumen.
describe("F9: every email and $amount in a demo brief line shows in a cited excerpt", () => {
  const EMAILS = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
  const AMOUNTS = /\$\s?\d[\d,]*\d|\$\d/g;
  const MANAGER_TAPS = { commissionRange: "30% or more", contractLength: "24 months or more", exitTerms: "Had to pay to leave", dealsCameIn: "no", again: "no" };

  async function newCheckId(brand: string, goal: string, kind?: "manager"): Promise<string> {
    const res = await createCheck(postReq("/api/checks", { brand, goal, ...(kind ? { kind } : {}) }, presenter));
    expect(res.status).toBe(201);
    return (await body<{ checkId: string }>(res)).checkId;
  }

  /** `insider` answers `taps` on the check (null = nobody answers live), then the brief is built. */
  async function briefOf(checkId: string, insider: string | null, taps: Record<string, unknown>) {
    if (insider) {
      const route = listRoutesForCheck(env.db, checkId).find((r) => r.insider_id === insider);
      expect(route, `no route to ${insider}`).toBeDefined();
      expect((await answer(postReq("", taps), ctx({ token: route!.token_insider }))).status).toBe(200);
    }
    expect((await adminBuildBrief(postReq("", { checkId }, adminHeaders))).status).toBe(200);
    const snap = BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
    expect(snap.brief.items.length).toBeGreaterThan(0);
    return snap.brief.items;
  }

  /** Each email and amount in a line is in one of its cited excerpts. Returns how many were checked. */
  function expectGrounded(items: Awaited<ReturnType<typeof briefOf>>): number {
    let checked = 0;
    for (const i of items) {
      for (const tok of [...(i.text.match(EMAILS) ?? []), ...(i.text.match(AMOUNTS) ?? [])]) {
        expect(
          i.citations.some((c) => (c.excerpt ?? "").includes(tok)),
          `"${i.text}" prints ${tok} but no cited excerpt shows it: ${i.citations.map((c) => `${c.id}=${c.excerpt}`).join(" | ")}`,
        ).toBe(true);
        checked++;
      }
    }
    return checked;
  }

  const starpathContact = (items: Awaited<ReturnType<typeof briefOf>>) => items.find((i) => i.citations.some((c) => c.id === "ev_mgr_star_4"));
  const NO_ADDRESS = "A client dealt with Starpath Talent Group by email. Get any offer from them by email, not a DM.";

  it("Starpath, brief before any live answer: the contact line names the manager, not the address", async () => {
    const checkId = await newCheckId(DEMO_MANAGER_ENTITIES.risky.name, DEMO_MANAGER_ENTITIES.goal, "manager");
    const items = await briefOf(checkId, null, {});
    const contact = starpathContact(items);
    expect(contact?.text).toBe(NO_ADDRESS);
    expect(contact?.citations.find((c) => c.id === "ev_mgr_star_4")?.excerpt).toBe("Email thread with Starpath Talent Group");
    for (const i of items) expect(i.text).not.toMatch(EMAILS);
    expect(expectGrounded(items)).toBeGreaterThan(0); // the fee amounts
  });

  it("Starpath, another client answers live (not the thread's owner): still no address", async () => {
    const checkId = await newCheckId(DEMO_MANAGER_ENTITIES.risky.name, DEMO_MANAGER_ENTITIES.goal, "manager");
    insertRoute(env.db, { checkId, insiderId: "cr_m06", path: [SEED_IDS.requester, SEED_IDS.managerMutual, "cr_m06"], score: 0.4 });
    const items = await briefOf(checkId, "cr_m06", MANAGER_TAPS);
    expect(starpathContact(items)?.text).toBe(NO_ADDRESS);
    for (const i of items) expect(i.text).not.toMatch(EMAILS);
    expect(expectGrounded(items)).toBeGreaterThan(0);
  });

  it("Starpath, the thread's owner answers live: the address shows in the line and in its cited excerpt", async () => {
    const checkId = await newCheckId(DEMO_MANAGER_ENTITIES.risky.name, DEMO_MANAGER_ENTITIES.goal, "manager");
    const items = await briefOf(checkId, SEED_IDS.managerRiskyClient, MANAGER_TAPS);
    const contact = starpathContact(items);
    expect(contact?.text).toBe("A client dealt with scouts@starpathtalent.example. Use that address, not a DM, to check anything they send you.");
    expect(contact?.citations.find((c) => c.id === "ev_mgr_star_4")?.excerpt).toContain("scouts@starpathtalent.example");
    expect(expectGrounded(items)).toBeGreaterThan(1);
  });

  const { contact: _skipped, ...NO_CONTACT } = REHEARSED_TAPS;
  void _skipped;
  it.each([
    ["rehearsed taps", REHEARSED_TAPS, false],
    ["contact skipped", NO_CONTACT, true],
    ["contact not sure", { ...REHEARSED_TAPS, contact: "Not sure" }, true],
  ] as const)("Lumen (%s): every email and amount shows in a cited excerpt", async (_name, taps, namesAddress) => {
    const checkId = await newCheckId("Lumen Skincare", "paid reel deal");
    const items = await briefOf(checkId, SEED_IDS.judgeB, taps);
    expect(expectGrounded(items)).toBeGreaterThan(0);
    // The skipped / unsure contact lines print dana@ from ev_lumen_email_1, shown in full once Judge B answered.
    expect(items.some((i) => i.text.includes("dana@lumenskincare.example"))).toBe(namesAddress);
  });
});
