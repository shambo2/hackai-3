// Security follow-up (manager cite excerpts v2):
// 1. A manager answer may not send redFlags or contact (the manager /a page never asks them):
//    400 invalid_input naming the field, nothing stored, no event.
// 2. The board answer feed (snapshot and the stored route.answered payload) never shows an email
//    address or phone number a person typed, on brand and manager checks. Text without one is
//    byte-identical (the seeded Lumen notes).
// 3. A manager's contract evidence names its author as a client ("Jules Moreno (client)"); brand
//    evidence keeps the plain name.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardSnapshotSchema, InsiderPageSchema, type ApiError } from "@/lib/api/contracts";
import { getAnswerForRoute, listRoutesForCheck } from "@/lib/db";
import { buildSeedData, SEED_IDS } from "@/lib/db/seed-data";
import type { AnswerRow, RouteRow } from "@/lib/db/types";
import { BRAND_ONLY_FREE_TEXT_KEYS } from "@/lib/server/route-flow";
import { answerView, boardSafeText, citationSource } from "@/lib/server/views";
import { POST as createCheck } from "../checks/route";
import { GET as getCheck } from "../checks/[id]/route";
import { GET as insiderPage } from "../a/[token]/route";
import { POST as answer } from "../routes/[token]/answer/route";
import { body, ctx, getReq, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

const NOW = new Date("2026-12-06T15:00:50.000Z");
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PHONE = /\d[\d\s().-]{5,}\d/;

async function routeFor(payload: Record<string, unknown>, insiderId?: string): Promise<RouteRow> {
  const res = await createCheck(postReq("/api/checks", payload, presenter));
  expect(res.status).toBe(201);
  const { checkId } = await body<{ checkId: string }>(res);
  const routes = listRoutesForCheck(env.db, checkId);
  return insiderId ? routes.find((r) => r.insider_id === insiderId)! : routes[0];
}
const managerRoute = () => routeFor({ brand: "Starpath Talent Group", goal: "they sent me a DM", kind: "manager" }, SEED_IDS.managerRiskyClient);
const lumenRoute = () => routeFor({ brand: "Lumen Skincare", goal: "paid reel deal" });
const send = (route: RouteRow, payload: Record<string, unknown>) =>
  answer(postReq(`/api/routes/${route.token_insider}/answer`, payload), ctx({ token: route.token_insider }));
const answeredEvents = (checkId: string) =>
  env.db.prepare("SELECT COUNT(*) FROM events WHERE check_id = ? AND type IN ('route.answered','route.stalled')").pluck().get(checkId);
const lastAnsweredPayload = (checkId: string) =>
  JSON.parse(
    env.db.prepare("SELECT payload_json FROM events WHERE check_id = ? AND type = 'route.answered' ORDER BY id DESC LIMIT 1").pluck().get(checkId) as string,
  ) as { answer: { note?: string | null; contact?: string | null; redFlags?: string | null } };
async function snapshot(checkId: string) {
  return BoardSnapshotSchema.parse(await body(await getCheck(getReq(`/api/checks/${checkId}`), ctx({ id: checkId }))));
}

describe("manager answers: redFlags and contact are rejected", () => {
  it("the manager /a page asks neither", async () => {
    const route = await managerRoute();
    const page = InsiderPageSchema.parse(await body(await insiderPage(getReq(`/api/a/${route.token_insider}`), ctx({ token: route.token_insider }))));
    if (page.state === "waiting") throw new Error("expected a ready page");
    for (const q of page.questions) expect(["red_flags", "contact"]).not.toContain(q.field);
  });

  it.each([
    ["redFlags", { redFlags: "Upfront fee, write to pay@starpath.example" }],
    ["redFlags", { redFlags: "Upfront fee" }],
    ["contact", { contact: "dana.k@starpath.example" }],
    ["contact", { contact: "Their talent lead, by email" }],
  ])("400 invalid_input naming %s; nothing stored, no event", async (field, extra) => {
    expect(BRAND_ONLY_FREE_TEXT_KEYS).toContain(field);
    const route = await managerRoute();
    const r = await send(route, { commissionRange: "20-24%", ...extra });
    expect(r.status).toBe(400);
    const err = (await body<ApiError>(r)).error;
    expect(err.code).toBe("invalid_input");
    expect(err.field).toBe(field);
    expect(getAnswerForRoute(env.db, route.id)).toBeUndefined();
    expect(answeredEvents(route.check_id)).toBe(0);
    // Without the extra field the same answer goes through (the route is still open).
    expect((await send(route, { commissionRange: "20-24%" })).status).toBe(200);
  });

  it("a brand answer still takes contact and redFlags", async () => {
    const route = await lumenRoute();
    const r = await send(route, { rateRange: "$500-$1,500", contact: "Brand partnerships team", redFlags: "Late payment" });
    expect(r.status).toBe(200);
    expect(getAnswerForRoute(env.db, route.id)).toMatchObject({ contact: "Brand partnerships team", red_flags: "Late payment" });
  });
});

describe("board answer feed never shows an email or phone number", () => {
  it("boardSafeText strips contact details and leaves other text byte-identical", () => {
    // Each match becomes a visible placeholder, so the sentence still reads on the projector.
    expect(boardSafeText("Agency paid late. Ask for Dana, dana.k@starpath.example")).toBe("Agency paid late. Ask for Dana, (email hidden)");
    expect(boardSafeText("Call me on +1 416 555 0199 if you sign.")).toBe("Call me on (phone hidden) if you sign.");
    expect(boardSafeText("Email me at dana@studio.example or call 416-555-0199 for the details.")).toBe(
      "Email me at (email hidden) or call (phone hidden) for the details.",
    );
    expect(boardSafeText("Call (416) 555-0199.")).toBe("Call (phone hidden).");
    expect(boardSafeText("dana.k@starpath.example")).toBe("(email hidden)");
    // ISO dates and year ranges are not phone numbers; mixed with a real one, only the phone goes.
    expect(boardSafeText("Paid on 2026-03-15, call 416 555 0199.")).toBe("Paid on 2026-03-15, call (phone hidden).");
    // 30 60 90 and dates under 7 digits are not phone numbers; untouched text is the same string.
    for (const s of ["Paid on 2026-03-15", "Contract ran 2024 - 2025", "Contract ran 2024-2025 (2026-01-02).", "Paid in 30 60 90 day rounds.", "Booked direct with Lumen. Clear brief, paid in 42 days (net-45).", "  spaced  ", "$1,800 for 1 reel"]) {
      expect(boardSafeText(s)).toBe(s);
    }
    expect(boardSafeText(null)).toBeNull();
  });

  it("must hide: every phone form, glued to text by a hyphen or not, leaves no 7-digit run", () => {
    const mustHide = [
      "+1 416 555 0199",
      "(416) 555-0199",
      "4165550199",
      "(+1) 416 555 0199",
      "416-555-0199",
      "phone-416-555-0199",
      "ref-4165550199",
      "2026-03-15-4165550199",
      "Call:-416 555 0199",
      "2345-6789",
      "416/555-0199",
      "416–555–0199",
    ];
    for (const s of mustHide) {
      const out = boardSafeText(s) ?? "";
      expect(out, s).toContain("(phone hidden)");
      // No phone digits left: no run of 3+ digits that is not part of the kept date.
      expect(out.replace(/2026-03-15/g, "").replace(/\D/g, "").length, `${s} -> ${out}`).toBeLessThan(3);
    }
    expect(boardSafeText("Call:-416 555 0199")).toBe("Call:- (phone hidden)");
    expect(boardSafeText("(+1) 416 555 0199")).toBe("(phone hidden)");
  });

  it("must keep: dates, year ranges and money ranges are byte-identical", () => {
    const mustKeep = [
      "on 2026-03-15",
      "2024 - 2025",
      "2024-2025",
      "2024–2025",
      "Paid 2026/03/15 and 03/15/2026.",
      "$1,500-$2,000",
      "Rate was $1,500-$2,000 for 2024 - 2025, paid on 2026-03-15.",
    ];
    for (const s of mustKeep) expect(boardSafeText(s), s).toBe(s);
  });

  it("manager check: the note in the snapshot and the stored event has no email", async () => {
    const route = await managerRoute();
    const ok = await send(route, { commissionRange: "30% or more", again: "no", note: "Ask them about the fee. Reach the owner at dana.k@starpath.example or 416-555-0199." });
    expect(ok.status).toBe(200);
    // Stored as typed (the brief's synthesis input may read it); only the board payload is stripped.
    expect(getAnswerForRoute(env.db, route.id)?.note).toContain("dana.k@starpath.example");
    const fromEvent = lastAnsweredPayload(route.check_id).answer;
    expect(fromEvent.note).toBe("Ask them about the fee. Reach the owner at (email hidden) or (phone hidden).");
    const snap = await snapshot(route.check_id);
    const a = snap.answers.find((x) => x.routeId === route.id)!;
    expect(a.note).toBe(fromEvent.note);
    const json = JSON.stringify(snap.answers);
    expect(json).not.toMatch(EMAIL);
    expect(json).not.toContain("416-555-0199");
  });

  it("brand check: note and contact in the feed drop the email and phone; the cite excerpt too", async () => {
    const route = await lumenRoute();
    const ok = await send(route, { rateRange: "$500-$1,500", contact: "Dana, dana.k@lumenskincare.example", note: "Paid on time. Text 647 555 0123 for the brief." });
    expect(ok.status).toBe(200);
    const fromEvent = lastAnsweredPayload(route.check_id).answer;
    expect(fromEvent.contact).toBe("Dana, (email hidden)");
    expect(fromEvent.note).toBe("Paid on time. Text (phone hidden) for the brief.");
    const snap = await snapshot(route.check_id);
    const json = JSON.stringify(snap.answers);
    expect(json).not.toMatch(EMAIL);
    expect(json).not.toMatch(/647 555 0123/);
    const id = getAnswerForRoute(env.db, route.id)!.id;
    expect(citationSource(env.db, route.check_id, id, NOW)?.excerpt).toBe("Paid on time. Text (phone hidden) for the brief.");
  });

  it("seeded Lumen answers render byte-identical in the feed", () => {
    const seed = buildSeedData();
    const lumenRows = env.db
      .prepare("SELECT a.* FROM answers a JOIN routes r ON r.id = a.route_id JOIN checks c ON c.id = r.check_id JOIN brands b ON b.id = c.brand_id WHERE b.kind <> 'manager'")
      .all() as AnswerRow[];
    expect(lumenRows.length).toBeGreaterThan(0);
    for (const a of lumenRows) {
      const route = env.db.prepare("SELECT * FROM routes WHERE id = ?").get(a.route_id) as RouteRow;
      const v = answerView(env.db, a, route, { live: false });
      const seeded = seed.answers.find((s) => s.id === a.id);
      expect(v.note, a.id).toBe(seeded?.note ?? a.note);
      expect(v.contact, a.id).toBe(a.contact);
      expect(v.redFlags, a.id).toBe(a.red_flags);
      for (const t of [v.note, v.contact, v.redFlags]) if (t) expect(t).not.toMatch(EMAIL);
    }
    // No seeded note carries a phone-like run, so the strip never fires on seed data.
    for (const a of seed.answers) if (a.note) expect(a.note.match(PHONE)?.[0].replace(/\D/g, "").length ?? 0, a.id).toBeLessThan(7);
  });
});

describe("contract evidence reads alongside the clients' answers", () => {
  it("a manager contract's author is the client, marked (client); brand evidence is unchanged", () => {
    const c = citationSource(env.db, null, "ev_mgr_star_1", NOW)!;
    expect(c.kind).toBe("contract");
    expect(c.author).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \(client\)$/);
    const lumenEv = env.db.prepare("SELECT e.id, c.name FROM evidence e JOIN creators c ON c.id = e.creator_id WHERE e.brand_id = ? LIMIT 1").get(SEED_IDS.lumen) as {
      id: string;
      name: string;
    };
    expect(citationSource(env.db, null, lumenEv.id, NOW)?.author).toBe(lumenEv.name);
  });
});
