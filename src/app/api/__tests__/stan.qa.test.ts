// QA gaps for POST /api/connect/stan: admin reset clears the stored result, nothing raw is
// logged, the requester's own buyers never name the requester, the 3-buyer threshold holds at
// the boundary across several creators, and the presenter check runs before the salt check.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_LIST_FOR_MATCHES, type ApiError } from "@/lib/api/contracts";
import { StanResponseSchema } from "@/lib/api/stan";
import { buildSeedBuyerLists, emailAt } from "@/lib/db/seed-customers";
import { buildSeedData, SEED_IDS } from "@/lib/db/seed-data";
import { getStanCustomers, resetStanLimitForTests } from "@/lib/server/stan";
import { POST as adminReset } from "../admin/reset/route";
import { POST as connectStan } from "../connect/stan/route";
import { adminHeaders, body, postReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const SALT = "stan-qa-test-salt-not-a-real-secret";
const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../../public/samples/stan-customers-sample.csv"), "utf8");
const upload = (csvText: string, headers: Record<string, string> = presenter) => connectStan(postReq("/api/connect/stan", { csvText }, headers));

let env: TestEnv | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await env?.restore();
  env = undefined;
});

describe("Stan connector QA", () => {
  beforeEach(() => {
    env = setupApiTest({ EMAIL_HASH_SALT: SALT });
    resetStanLimitForTests();
  });

  it("admin reset clears the stan_customers result", async () => {
    expect((await upload(SAMPLE)).status).toBe(200);
    expect(getStanCustomers(env!.db)).not.toBeNull();
    expect((await adminReset(postReq("/api/admin/reset", {}, adminHeaders))).status).toBe(200);
    expect(getStanCustomers(env!.db)).toBeNull();
  });

  it("logs no email, phone or name from the file (success and error paths)", async () => {
    const lines: string[] = [];
    const capture = (...a: unknown[]) => void lines.push(a.map(String).join(" "));
    for (const m of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, m).mockImplementation(capture);
    await upload(SAMPLE);
    await upload("Name,Phone\nPat Quill,+1 416 555 0199\n");
    await upload("Email,Name\nnot-an-email,Pat Quill\nsecret.person@mail.example,Pat Quill\n");
    const out = lines.join("\n");
    expect(out).not.toMatch(/@|\.example|555|Quill|Romano|Haddad|Okafor/);
  });

  it("never names the requester, even when the file is the requester's own buyer list", async () => {
    const lists = buildSeedBuyerLists(buildSeedData());
    const mine = lists.byCreator.get(SEED_IDS.requester) ?? [];
    expect(mine.length).toBeGreaterThanOrEqual(3);
    const r = StanResponseSchema.parse(await body(await upload(`Email\n${mine.join("\n")}\n`)));
    expect(r.matches.map((m) => m.creatorId)).not.toContain(SEED_IDS.requester);
  });

  it("threshold boundary: 2 shared is counted not named, 3 shared is named, across two creators", async () => {
    const lists = buildSeedBuyerLists(buildSeedData());
    const lucia = (lists.own.get("cr_25") ?? []).slice(0, 2);
    const marcus = (lists.own.get("cr_11") ?? []).slice(0, 3);
    // Padded with fresh addresses to MIN_LIST_FOR_MATCHES: smaller files are not matched at all.
    const fill = Array.from({ length: MIN_LIST_FOR_MATCHES - 5 }, (_, k) => emailAt(9000 + k));
    const r = StanResponseSchema.parse(await body(await upload(`Email\n${[...lucia, ...marcus, ...fill].join("\n")}\n`)));
    expect(r.matches.map((m) => m.creatorId)).toEqual(["cr_11"]);
    expect(r.matches[0].sharedCount).toBe(3);
    // Every listed name is "First L." (or one word): never a full last name.
    for (const m of r.matches) expect(m.name).toMatch(/^\S+( \S\.)?$/);
    expect(r.belowThreshold).toBeGreaterThanOrEqual(1);
    expect(r.sharedCustomers).toBe(3); // the 2 below-threshold buyers are not counted as shared
  });

  it("401 comes before 503: no presenter and no salt says unauthorized", async () => {
    await env!.restore();
    env = setupApiTest();
    const res = await upload(SAMPLE, {});
    expect(res.status).toBe(401);
    expect((await body<ApiError>(res)).error.code).toBe("unauthorized");
  });
});
