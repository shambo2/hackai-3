// QA: a synthetic export shaped like a real 2026 LinkedIn Connections.csv (current Notes preamble
// with URLs, BOM, CRLF, quoted company names with commas, empty Company cells, non-ASCII names,
// 2,000 rows) goes through the route and parses. All people and companies are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_CSV_MAX_BYTES } from "@/lib/api/contracts";
import { LinkedInResponseSchema, LinkedInStoredSchema } from "@/lib/api/linkedin";
import { SEED_IDS } from "@/lib/db/seed-data";
import { LINKEDIN_STATE_KEY, resetLinkedInLimitForTests } from "@/lib/server/linkedin";
import { POST as connectLinkedIn } from "../connect/linkedin/route";
import { postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
  resetLinkedInLimitForTests();
});
afterEach(async () => {
  await env.restore();
});

const PREAMBLE =
  "﻿Notes:\r\n" +
  '"When exporting your connection data, you may notice that some of the email addresses are missing. ' +
  "You will only see email addresses for connections who have allowed their connections to see or download their email address " +
  'using this setting https://www.linkedin.example/psettings/privacy/email. You can learn more here https://www.linkedin.example/help/linkedin/answer/261"\r\n' +
  "\r\n" +
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On\r\n";

const FIRST = ["Zoë", "Søren", "Łucja", "José", "Anaïs", "Ngọc", "Đức", "美玲", "Ольга", "Aoife", "Dana", "Émile"];
const LAST = ["Ødegaard", "Ñúñez", "Łęcka", "Çelik", "Ítalo", "Ōtani", "王", "Смирнова", "Ó Briain", "Kowalczyk", "Ångström", "Zúñiga"];
const COMPANIES = [
  '"Harbourline Studio, Inc."',
  '"Maplebyte, Ltd."',
  "",
  "Nordlicht Design GmbH",
  '"Café Lumière, S.A."',
  "Pinegrove Analytics",
  "",
  '"Brightfield, Marsh & Co."',
];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function buildExport(rows: number): string {
  const lines: string[] = [];
  for (let i = 0; i < rows; i++) {
    const first = FIRST[i % FIRST.length];
    const last = LAST[(i * 7) % LAST.length];
    const email = i % 5 === 0 ? `person${i}@mail.example` : "";
    // Rows 10 and 1500 are at seed brands (quoted, with a comma and a legal form).
    const company = i === 10 ? '"Lumen Skincare, Inc."' : i === 1500 ? '"Glow Agency, Ltd."' : COMPANIES[i % COMPANIES.length];
    const position = i % 3 === 0 ? '"Director, Growth & Partnerships"' : i % 3 === 1 ? "Brand Manager" : "";
    const date = `${String((i % 28) + 1).padStart(2, "0")} ${MONTHS[i % 12]} ${2015 + (i % 12)}`;
    lines.push(`${first},${last},https://www.linkedin.example/in/p-${i},${email},${company},${position},${date}`);
  }
  return PREAMBLE + lines.join("\r\n") + "\r\n";
}

describe("POST /api/connect/linkedin with a realistic 2,000-row export", () => {
  it("parses every row, counts empty Company as no company, matches quoted seed brands, keeps names short", async () => {
    const csv = buildExport(2000);
    expect(Buffer.byteLength(JSON.stringify({ csvText: csv }))).toBeLessThan(CONNECT_CSV_MAX_BYTES);
    const res = await connectLinkedIn(postReq("/api/connect/linkedin", { csvText: csv }, presenter));
    expect(res.status).toBe(200);
    const text = await res.text();
    const r = LinkedInResponseSchema.parse(JSON.parse(text));

    expect(r.connections).toBe(2000);
    expect(r.truncated).toBe(false);
    // 6 non-empty invented companies + Lumen + Glow.
    expect(r.companies).toBe(8);
    expect(r.peopleAtBrands).toBe(2);
    const lumen = r.matches.find((m) => m.brandId === SEED_IDS.lumen);
    expect(lumen).toMatchObject({ count: 1, positions: ["Brand Manager"], latestConnectedOn: "2025-11-11" });
    // Row 10: FIRST[10] = Dana, LAST[70 % 12 = 10] = Ångström -> initial Å.
    expect(lumen?.people).toEqual([{ name: "Dana Å.", position: "Brand Manager" }]);
    expect(r.matches.map((m) => m.brandName).sort()).toEqual(["Glow Agency", "Lumen Skincare"]);
    // 667 "Brand Manager" rows and 667 "Director, Growth & Partnerships" rows: ties sort by word.
    expect(r.topTitleWords).toEqual([
      { word: "Brand", count: 667 },
      { word: "Director", count: 667 },
      { word: "Growth", count: 667 },
    ]);

    // No URL, email, full last name or preamble text in the response or in app_state.
    const stored = (env.db.prepare("SELECT value FROM app_state WHERE key = ?").get(LINKEDIN_STATE_KEY) as { value: string }).value;
    LinkedInStoredSchema.strict().parse(JSON.parse(stored));
    for (const blob of [text, stored]) {
      expect(blob).not.toMatch(/linkedin\.example|mail\.example|@|Ångström|Ødegaard|Смирнова|Harbourline|Maplebyte|psettings/);
    }
  });

  it("non-Latin first and last names keep the first name and one initial character", async () => {
    const csv = PREAMBLE + "美玲,王,,,\"Lumen Skincare, Inc.\",Founder,01 Dec 2026\r\nОльга,Смирнова,,,\"Lumen Skincare, Inc.\",,02 Dec 2026\r\n";
    const r = LinkedInResponseSchema.parse(JSON.parse(await (await connectLinkedIn(postReq("/api/connect/linkedin", { csvText: csv }, presenter))).text()));
    expect(r.matches[0].people).toEqual([
      { name: "美玲 王.", position: "Founder" },
      { name: "Ольга С.", position: "" },
    ]);
  });
});
