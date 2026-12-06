// Route-level tests for POST /api/connect/linkedin (PRD P2 LinkedIn connections CSV).
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_CSV_MAX_BYTES, type ApiError } from "@/lib/api/contracts";
import { LinkedInResponseSchema, LinkedInStoredSchema, type LinkedInResponse } from "@/lib/api/linkedin";
import { SEED_IDS, DEMO_NOW } from "@/lib/db/seed-data";
import { getLinkedInConnections, LINKEDIN_STATE_KEY, matchLinkedIn, LINKEDIN_UPLOADS_PER_PROCESS, resetLinkedInLimitForTests } from "@/lib/server/linkedin";
import { insiderContext } from "@/lib/server/views";
import { POST as connectLinkedIn } from "../connect/linkedin/route";
import { body, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../../public/samples/linkedin-connections-sample.csv"), "utf8");
const URL_PATH = "/api/connect/linkedin";

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
  resetLinkedInLimitForTests();
});
afterEach(async () => {
  await env.restore();
});

async function expectError(res: Response, status: number, code: string, field?: string) {
  expect(res.status).toBe(status);
  const b = await body<ApiError>(res);
  expect(b.error.code).toBe(code);
  if (field) expect(b.error.field).toBe(field);
}

/** Every row of every table except app_state, as JSON. */
function graphTables(): string {
  const tables = (env.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'app_state' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => `${t}:${JSON.stringify(env.db.prepare(`SELECT * FROM "${t}"`).all())}`).join("\n");
}

const upload = (csvText: string) => connectLinkedIn(postReq(URL_PATH, { csvText }, presenter));

describe("POST /api/connect/linkedin", () => {
  it("401 without a presenter session or with a wrong admin header; nothing stored", async () => {
    await expectError(await connectLinkedIn(postReq(URL_PATH, { csvText: SAMPLE })), 401, "unauthorized");
    await expectError(await connectLinkedIn(postReq(URL_PATH, { csvText: SAMPLE }, { "x-admin-secret": "wrong-secret" })), 401, "unauthorized");
    expect(getLinkedInConnections(env.db)).toBeNull();
  });

  it("matches the sample file to seed brands and returns counts for the rest", async () => {
    const res = await upload(SAMPLE);
    expect(res.status).toBe(200);
    const text = await res.text();
    const r = LinkedInResponseSchema.parse(JSON.parse(text));
    expect(r).toMatchObject({ connections: 24, companies: 17, peopleAtBrands: 3, truncated: false });
    expect(r.topTitleWords).toEqual([
      { word: "Manager", count: 9 },
      { word: "Marketing", count: 3 },
      { word: "Partnerships", count: 3 },
    ]);
    // One person each: the most recent connection first, so the demo's brand (Lumen) leads.
    expect(r.matches.map((m) => m.brandName)).toEqual(["Lumen Skincare", "Glow Agency", "Kettle & Crumb"]);
    const lumen = r.matches.find((m) => m.brandId === SEED_IDS.lumen);
    expect(lumen).toEqual({
      brandId: SEED_IDS.lumen,
      brandName: "Lumen Skincare",
      count: 1,
      positions: ["Brand Manager"],
      latestConnectedOn: "2026-09-12",
      people: [{ name: "Dana K.", position: "Brand Manager" }],
    });
    expect(r.matches.find((m) => m.brandId === "br_kettle")?.people).toEqual([{ name: "Greta S.", position: "Marketing Coordinator, Social" }]);
    // Nothing that identifies a person beyond first name + initial leaves the server.
    expect(text).not.toMatch(/linkedin\.example|@|Kowalczyk|Ramsay|Solberg|Bertrand|Harbourline/);
  });

  it("stores only matched people: first name, last initial, position, date; no URL, email, last name or unmatched row", async () => {
    await upload(SAMPLE);
    const rows = env.db.prepare("SELECT key, value FROM app_state WHERE key = ?").all(LINKEDIN_STATE_KEY) as { key: string; value: string }[];
    expect(rows).toHaveLength(1);
    const stored = LinkedInStoredSchema.strict().parse(JSON.parse(rows[0].value));
    for (const m of stored.matches) {
      expect(Object.keys(m).sort()).toEqual(["brandId", "brandName", "count", "latestConnectedOn", "people", "positions"]);
      for (const p of m.people) {
        expect(Object.keys(p).sort()).toEqual(["name", "position"]);
        expect(p.name).toMatch(/^\S+ [A-Z]\.$/);
      }
    }
    const all = (env.db.prepare("SELECT key, value FROM app_state").all() as { key: string; value: string }[]).map((r) => `${r.key}=${r.value}`).join("\n");
    for (const banned of ["linkedin.example", "mail.example", "@", "Kowalczyk", "Ramsay", "Solberg", "Harbourline", "Maplebyte", "Bertrand", "Creative Director", "Student"]) {
      expect(all).not.toContain(banned);
    }
  });

  it("does not touch the graph: every table but app_state is byte-identical, Lumen insiders unchanged", async () => {
    const before = graphTables();
    const now = new Date(DEMO_NOW);
    const ctxBefore = JSON.stringify(insiderContext(env.db, SEED_IDS.lumen, now));
    expect((await upload(SAMPLE)).status).toBe(200);
    expect(graphTables()).toBe(before);
    expect(JSON.stringify(insiderContext(env.db, SEED_IDS.lumen, now))).toBe(ctxBefore);
  });

  it("orders brands by people, then most recent connection, then name", () => {
    const brands = [
      { id: "b_a", name: "Alder" },
      { id: "b_b", name: "Birch" },
      { id: "b_c", name: "Cedar" },
      { id: "b_d", name: "Dogwood" },
    ];
    const row = (company: string, connectedOn: string | null) => ({ name: "Sam T.", company, position: "Lead", connectedOn });
    const r = matchLinkedIn(
      {
        rows: [row("Alder", "2025-01-01"), row("Birch", "2026-03-01"), row("Cedar", null), row("Dogwood", "2024-01-01"), row("Dogwood", "2024-02-01"), row("Cedar", null)],
        truncated: false,
      },
      brands,
    );
    // Dogwood and Cedar have 2 people (Dogwood has a date, Cedar none); Birch beats Alder on date.
    expect(r.matches.map((m) => m.brandName)).toEqual(["Dogwood", "Cedar", "Birch", "Alder"]);
  });

  it("a new upload replaces the last one", async () => {
    await upload(SAMPLE);
    const csv = "First Name,Last Name,URL,Email Address,Company,Position,Connected On\nZed,Quill,,,Pixelpine Audio LLC,Producer,01 Jan 2026\n";
    const r = await body<LinkedInResponse>(await upload(csv));
    expect(r.matches.map((m) => m.brandId)).toEqual(["br_pixelpine"]);
    expect(getLinkedInConnections(env.db)?.matches.map((m) => m.brandId)).toEqual(["br_pixelpine"]);
  });

  it("parses a BOM, the Notes preamble, CRLF and quoted commas", async () => {
    const csv =
      "﻿Notes:\r\n\"Some email addresses may be missing, for example, when a member hides them.\"\r\n\r\n" +
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On\r\n" +
      'Dana,Kowalczyk,,,"Lumen Skincare, Inc.","Director, Brand ""Glow"" Programs",05 Oct 2026\r\n' +
      "Ana,Li,,,Somewhere Else,Founder,01 Jan 2020\r\n";
    const r = await body<LinkedInResponse>(await upload(csv));
    expect(r).toMatchObject({ connections: 2, companies: 2, peopleAtBrands: 1 });
    expect(r.matches[0]).toMatchObject({ brandId: SEED_IDS.lumen, positions: ['Director, Brand "Glow" Programs'], latestConnectedOn: "2026-10-05" });
    expect(r.matches[0].people).toEqual([{ name: "Dana K.", position: 'Director, Brand "Glow" Programs' }]);
  });

  it("400 invalid_input when no LinkedIn header is found, and for an empty body", async () => {
    await expectError(await upload("name,email\nA,a@b.example\n"), 400, "invalid_input", "csvText");
    await expectError(await upload(""), 400, "invalid_input", "csvText");
    expect(getLinkedInConnections(env.db)).toBeNull();
  });

  it("413 above CONNECT_CSV_MAX_BYTES", async () => {
    const big = "First Name,Last Name,URL,Email Address,Company,Position,Connected On\n" + "x".repeat(CONNECT_CSV_MAX_BYTES + 10);
    await expectError(await upload(big), 413, "payload_too_large");
  });

  it("429 after the per-process upload cap", async () => {
    const csv = "First Name,Company\nA,B\n";
    for (let i = 0; i < LINKEDIN_UPLOADS_PER_PROCESS; i++) expect((await upload(csv)).status).toBe(200);
    await expectError(await upload(csv), 429, "rate_limited");
  });
});
