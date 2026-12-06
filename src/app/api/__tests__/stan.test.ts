// Route-level tests for POST /api/connect/stan (optional Stan connector).
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONNECT_CSV_MAX_BYTES, MIN_LIST_FOR_MATCHES, type ApiError } from "@/lib/api/contracts";
import { STAN_MAX_MATCHES, StanResponseSchema, StanStoredSchema, type StanResponse } from "@/lib/api/stan";
import { buildSeedBuyerLists, emailAt } from "@/lib/db/seed-customers";
import { buildSeedData, SEED_IDS } from "@/lib/db/seed-data";
import { buildStanSampleFromSeed, STAN_SAMPLE_CUSTOMERS, STAN_SAMPLE_OVERLAP } from "@/lib/db/seed-stan";
import { getStanCustomers, resetStanLimitForTests, STAN_STATE_KEY, STAN_UPLOADS_PER_PROCESS } from "@/lib/server/stan";
import { POST as connectStan } from "../connect/stan/route";
import { body, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const SALT = "stan-route-test-salt-not-a-real-secret";
const SAMPLE_FILE = path.resolve(__dirname, "../../../../public/samples/stan-customers-sample.csv");
const SAMPLE = fs.readFileSync(SAMPLE_FILE, "utf8");
const URL_PATH = "/api/connect/stan";

let env: TestEnv | undefined;
afterEach(async () => {
  await env?.restore();
  env = undefined;
});

async function expectError(res: Response, status: number, code: string, field?: string) {
  expect(res.status).toBe(status);
  const b = await body<ApiError>(res);
  expect(b.error.code).toBe(code);
  if (field) expect(b.error.field).toBe(field);
}

/** Every row of every table except app_state, as JSON. */
function graphTables(): string {
  const tables = (env!.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'app_state' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => `${t}:${JSON.stringify(env!.db.prepare(`SELECT * FROM "${t}"`).all())}`).join("\n");
}

/** Every TEXT value in the DB, app_state included. */
function dbText(): string {
  const tables = (env!.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => JSON.stringify(env!.db.prepare(`SELECT * FROM "${t}"`).all())).join("\n");
}

/** `emails` plus fresh addresses in nobody's list, up to MIN_LIST_FOR_MATCHES (smaller files are not matched). */
const padded = (emails: string[]) => [...emails, ...Array.from({ length: Math.max(0, MIN_LIST_FOR_MATCHES - emails.length) }, (_, k) => emailAt(9000 + k))];

const upload = (csvText: string, headers: Record<string, string> = presenter) => connectStan(postReq(URL_PATH, { csvText }, headers));

describe("sample file", () => {
  it("is the committed output of the deterministic builder (BOM, Name/Email/Phone/Product/Date)", () => {
    expect(SAMPLE).toBe(buildStanSampleFromSeed(buildSeedData()));
    expect(SAMPLE.charCodeAt(0)).toBe(0xfeff);
    expect(SAMPLE.slice(1).split("\n")[0]).toBe("Name,Email,Phone,Product,Date");
  });

  it("uses only .example addresses and 555-01xx numbers; overlap is exactly Noor (4) and Tessa (3), the Lumen insiders", () => {
    const emails = (SAMPLE.match(/[\w.+-]+@[\w.-]+/g) ?? []).map((e) => e.toLowerCase());
    expect(emails.length).toBe(STAN_SAMPLE_CUSTOMERS + 1); // one repeat row
    for (const e of emails) expect(e).toMatch(/\.example$/);
    for (const p of SAMPLE.match(/\+1 416 555 \d{4}/g) ?? []) expect(p).toMatch(/555 01\d\d$/);
    expect(STAN_SAMPLE_OVERLAP).toEqual([
      { creatorId: SEED_IDS.insiderStall, shared: 4 }, // cr_01 Noor Haddad
      { creatorId: SEED_IDS.insiderLate, shared: 3 }, // cr_02 Tessa Okafor
    ]);
    const lists = buildSeedBuyerLists(buildSeedData());
    const set = new Set(emails);
    const overlap = Object.fromEntries([...lists.byCreator].map(([id, list]) => [id, list.filter((e) => set.has(e)).length]).filter(([, n]) => n !== 0));
    expect(overlap).toEqual({ cr_01: 4, cr_02: 3 });
  });
});

describe("POST /api/connect/stan with EMAIL_HASH_SALT", () => {
  beforeEach(() => {
    env = setupApiTest({ EMAIL_HASH_SALT: SALT });
    resetStanLimitForTests();
  });

  it("401 without a presenter session or with a wrong admin header; nothing stored", async () => {
    await expectError(await upload(SAMPLE, {}), 401, "unauthorized");
    await expectError(await upload(SAMPLE, { "x-admin-secret": "wrong-secret" }), 401, "unauthorized");
    expect(getStanCustomers(env!.db)).toBeNull();
  });

  it("matches the sample: 24 customers, 7 shared, Noor H. 4 and Tessa O. 3; no email in the response", async () => {
    const res = await upload(SAMPLE);
    expect(res.status).toBe(200);
    const text = await res.text();
    const r: StanResponse = StanResponseSchema.parse(JSON.parse(text));
    expect(r).toEqual({
      rows: 25,
      customers: 24,
      duplicates: 1,
      invalid: 0,
      truncated: false,
      sharedCustomers: 7,
      matches: [
        { creatorId: "cr_01", name: "Noor H.", sharedCount: 4 },
        { creatorId: "cr_02", name: "Tessa O.", sharedCount: 3 },
      ],
      belowThreshold: 0,
    });
    expect(text).not.toMatch(/@|example|555|Haddad|Okafor/);
  });

  it("display only: no tie, customers row or event; every table but app_state is byte-identical", async () => {
    // Warm the seeded hashes first (the buyers CSV does the same on its first upload).
    await upload("Email\nnobody@mail.example\n");
    const before = graphTables();
    expect((await upload(SAMPLE)).status).toBe(200);
    expect(graphTables()).toBe(before);
  });

  it("stores counts and short names only: no email, hash, phone or product anywhere in the DB", async () => {
    await upload(SAMPLE);
    const stored = StanStoredSchema.strict().parse(JSON.parse(env!.db.prepare("SELECT value FROM app_state WHERE key = ?").pluck().get(STAN_STATE_KEY) as string));
    expect(stored).toMatchObject({ customers: 24, sharedCustomers: 7 });
    const text = dbText();
    const emails = (SAMPLE.match(/[\w.+-]+@[\w.-]+/g) ?? []).map((e) => e.toLowerCase());
    for (const e of emails) expect(text.toLowerCase()).not.toContain(e);
    expect(text).not.toMatch(/416 555|Skin Call|Routine Planner/);
  });

  it("accepts columns in any order, quotes and no BOM; a later upload replaces the result", async () => {
    await upload(SAMPLE);
    const lists = buildSeedBuyerLists(buildSeedData());
    const lucia = padded((lists.own.get("cr_25") ?? []).slice(0, 3));
    const csv = `Product,"Customer, name",Phone,Email\n${lucia.map((e, i) => `"Guide, PDF","Doe, J${i}",555,${e}`).join("\n")}\n`;
    const r = StanResponseSchema.parse(await body(await upload(csv)));
    expect(r.matches).toEqual([{ creatorId: "cr_25", name: "Lucia R.", sharedCount: 3 }]);
    expect(getStanCustomers(env!.db)?.customers).toBe(MIN_LIST_FOR_MATCHES);
  });

  it("names nobody under 3 shared customers (counted in belowThreshold only)", async () => {
    const lists = buildSeedBuyerLists(buildSeedData());
    const two = padded((lists.own.get("cr_25") ?? []).slice(0, 2));
    const r = StanResponseSchema.parse(await body(await upload(`Email\n${two.join("\n")}\n`)));
    expect(r).toMatchObject({ customers: MIN_LIST_FOR_MATCHES, sharedCustomers: 0, matches: [], belowThreshold: 1 });
  });

  it("a file under MIN_LIST_FOR_MATCHES customers gets counts only (security MEDIUM), even with 3+ shared", async () => {
    const noor = (buildSeedBuyerLists(buildSeedData()).own.get("cr_01") ?? []).slice(0, MIN_LIST_FOR_MATCHES - 1);
    const r = StanResponseSchema.parse(await body(await upload(`Email\n${noor.join("\n")}\n`)));
    expect(r).toMatchObject({ customers: MIN_LIST_FOR_MATCHES - 1, sharedCustomers: 0, matches: [], belowThreshold: 0 });
    expect(getStanCustomers(env!.db)).toMatchObject({ customers: MIN_LIST_FOR_MATCHES - 1, sharedCustomers: 0, matches: [] });
  });

  it("sharedCustomers counts the listed (top STAN_MAX_MATCHES) creators only", async () => {
    const lists = buildSeedBuyerLists(buildSeedData());
    const six = ["cr_01", "cr_02", "cr_11", "cr_25", "cr_29", "cr_33"].flatMap((id) => (lists.own.get(id) ?? []).slice(0, 3));
    const r = StanResponseSchema.parse(await body(await upload(`Email\n${padded(six).join("\n")}\n`)));
    expect(r.matches).toHaveLength(STAN_MAX_MATCHES);
    expect(r.sharedCustomers).toBe(STAN_MAX_MATCHES * 3);
  });

  it("a failed parse spends no upload slot", async () => {
    for (let i = 0; i < STAN_UPLOADS_PER_PROCESS + 5; i++) await expectError(await upload("Name,Phone\nA,1\n"), 400, "invalid_input", "csvText");
    expect((await upload(SAMPLE)).status).toBe(200);
  });

  it("400 invalid_input with no email column and for an empty csvText; 400 on a bad body", async () => {
    await expectError(await upload("Name,Phone\nA,1\n"), 400, "invalid_input", "csvText");
    await expectError(await upload(""), 400, "invalid_input", "csvText");
    await expectError(await connectStan(postReq(URL_PATH, { csv: "x" }, presenter)), 400, "invalid_input");
    expect(getStanCustomers(env!.db)).toBeNull();
  });

  it("413 above CONNECT_CSV_MAX_BYTES", async () => {
    await expectError(await upload("Email\n" + "x".repeat(CONNECT_CSV_MAX_BYTES + 10)), 413, "payload_too_large");
  });

  it("429 after the per-process upload cap", async () => {
    const csv = "Email\na@mail.example\n";
    for (let i = 0; i < STAN_UPLOADS_PER_PROCESS; i++) expect((await upload(csv)).status).toBe(200);
    await expectError(await upload(csv), 429, "rate_limited");
  });
});

describe("POST /api/connect/stan without EMAIL_HASH_SALT", () => {
  beforeEach(() => {
    env = setupApiTest();
    resetStanLimitForTests();
  });

  it("503 unavailable before the body is read", async () => {
    await expectError(await upload(SAMPLE), 503, "unavailable");
    expect(getStanCustomers(env!.db)).toBeNull();
  });
});
