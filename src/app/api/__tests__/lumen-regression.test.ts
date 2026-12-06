// HARD RULE (managers feature, docs/DECISIONS.md): the Lumen Skincare brand demo must not
// change. lumen-baseline.json was computed on origin/main (1a7b16e) BEFORE the managers work:
// the seed rows that existed then, and the Lumen check as created through the real service
// (DEMO_MODE, fixed clock): insiders, scores, ranked paths, evidence ids, the board snapshot
// (map nodes and links included) and the LLM input builders whose hashes are cache keys.
//
// Regenerate ONLY on purpose: WRITE_LUMEN_BASELINE=1 npx vitest run src/app/api/__tests__/lumen-regression.test.ts
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listRoutesForCheck } from "@/lib/db";
import { buildSeedData, DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { listCitableIdsForCheck } from "@/lib/db/queries";
import { createCheck } from "@/lib/server/create-check";
import { buildSnapshot } from "@/lib/server/snapshot";
import {
  buildBrandRef,
  buildDraftIntroInput,
  buildSynthesisInput,
  listCitableIdsForOfferCheck,
  publicFactsForBrand,
} from "@/lib/server/synthesis-input";
import { importGmail } from "@/lib/server/gmail";
import { connectStan, resetStanLimitForTests } from "@/lib/server/stan";
import { insiderContext } from "@/lib/server/views";
import { setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

const FIXTURE = path.join(__dirname, "fixtures", "lumen-baseline.json");

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

/** Random runtime ids (chk_/rt_ + nanoid(12)) -> stable placeholders in order of appearance. */
function normalise(value: unknown): unknown {
  const seen = new Map<string, string>();
  const json = JSON.stringify(value, (key, v: unknown) => {
    if (key === "token_mutual" || key === "token_insider" || key === "token") return v === null ? null : "<token>";
    return v;
  });
  // nanoid ends in "-" 1 time in 64 and a trailing \b does not match after "-" (that was the
  // intermittent failure), so end the match with a lookahead instead.
  const replaced = json.replace(/\b(chk|rt|ans|bi)_[A-Za-z0-9_-]{12}(?![A-Za-z0-9_-])/g, (m) => {
    if (!seen.has(m)) seen.set(m, `<${m.split("_")[0]}#${seen.size + 1}>`);
    return seen.get(m)!;
  });
  return JSON.parse(replaced) as unknown;
}

async function lumenFingerprint(db: TestEnv["db"]) {
  const now = new Date(DEMO_NOW);
  const checkId = await createCheck(db, { brand: "Lumen Skincare", goal: "paid reel deal" }, now);
  const routes = listRoutesForCheck(db, checkId);
  const ctx = insiderContext(db, SEED_IDS.lumen, now);
  const snapshot = buildSnapshot(db, checkId);
  return normalise({
    insiderScores: ctx.scores,
    familyIds: ctx.familyIds,
    routes: routes.map((r) => ({ insider: r.insider_id, path: r.path_json, score: r.score, status: r.status, deadline: r.deadline_at })),
    snapshot,
    mapNodeIds: snapshot?.graph.nodes.map((n) => n.id) ?? [],
    mapLinkIds: snapshot?.graph.links.map((l) => l.id) ?? [],
    evidenceIds: snapshot?.insiders.flatMap((i) => i.evidence.map((e) => e.id)) ?? [],
    brandRef: buildBrandRef(db, SEED_IDS.lumen),
    publicFacts: publicFactsForBrand(db, SEED_IDS.lumen),
    synthesisInput: buildSynthesisInput(db, checkId),
    introInputs: routes.map((r) => buildDraftIntroInput(db, r.id)),
    citable: [...listCitableIdsForCheck(db, checkId)].sort(),
    citableOffer: [...listCitableIdsForOfferCheck(db, checkId)].sort(),
  });
}

/** Seed rows as plain objects, keyed by table. */
function seedRows(): Record<string, Record<string, unknown>[]> {
  const d = buildSeedData() as unknown as Record<string, Record<string, unknown>[]>;
  return Object.fromEntries(Object.entries(d).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
}

describe("Lumen brand demo is unchanged by the managers feature", () => {
  it("matches the origin/main baseline", async () => {
    const fingerprint = await lumenFingerprint(env.db);
    if (process.env.WRITE_LUMEN_BASELINE === "1") {
      fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
      fs.writeFileSync(FIXTURE, JSON.stringify({ seed: seedRows(), fingerprint }, null, 2) + "\n");
    }
    const baseline = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as {
      seed: Record<string, Record<string, unknown>[]>;
      fingerprint: unknown;
    };
    expect(fingerprint).toEqual(baseline.fingerprint);

    // Every seed row that existed on main is still there, with the same values for every
    // column it had (new columns may be added). New rows are manager-world only.
    const now = seedRows();
    for (const [table, oldRows] of Object.entries(baseline.seed)) {
      const byId = new Map((now[table] ?? []).map((r) => [r.id as string, r]));
      for (const old of oldRows) {
        const cur = byId.get(old.id as string);
        expect(cur, `${table} ${String(old.id)}`).toBeDefined();
        const projected = Object.fromEntries(Object.keys(old).map((k) => [k, cur![k]]));
        expect(projected).toEqual(old);
      }
      // Order of the original rows is preserved (random ties / buyer lists depend on it).
      const oldIds = oldRows.map((r) => r.id);
      expect((now[table] ?? []).map((r) => r.id).filter((id) => oldIds.includes(id))).toEqual(oldIds);
    }
  });
});

describe("Lumen brand demo is unchanged by a Gmail import (F13)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("matches the baseline after the presenter's Gmail matched Lumen and Glow Agency", async () => {
    const headers = [
      { name: "From", value: "Dana <dana@lumenskincare.example>" },
      { name: "To", value: "talent@glowagency.example, me@inbox.test" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.endsWith("/revoke")) return new Response(null);
        if (url.includes("/messages?")) return Response.json({ messages: [{ id: "m1" }, { id: "m2" }] });
        return Response.json({ internalDate: String(Date.parse(DEMO_NOW)), payload: { headers } });
      }),
    );
    const r = await importGmail(env.db, "test-token-not-real");
    expect(r.brands.map((b) => b.brandId).sort()).toEqual([SEED_IDS.glow, SEED_IDS.lumen].sort());
    expect(env.db.prepare("SELECT COUNT(*) FROM evidence WHERE source = 'gmail'").pluck().get()).toBe(2);

    const baseline = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as { fingerprint: unknown };
    expect(await lumenFingerprint(env.db)).toEqual(baseline.fingerprint);
  });
});

describe("Lumen brand demo is unchanged by a Stan customer import (optional connector)", () => {
  it("matches the baseline after the Stan sample file was imported", async () => {
    // Restored by env.restore() (EMAIL_HASH_SALT is one of the keys the helper resets).
    process.env.EMAIL_HASH_SALT = "lumen-regression-salt-not-a-real-secret";
    resetStanLimitForTests();
    const sample = fs.readFileSync(path.resolve(__dirname, "../../../../public/samples/stan-customers-sample.csv"), "utf8");
    const r = connectStan(env.db, sample, new Date(DEMO_NOW));
    expect(r.matches.length).toBeGreaterThan(0); // the import really matched something
    const baseline = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as { fingerprint: unknown };
    expect(await lumenFingerprint(env.db)).toEqual(baseline.fingerprint);
  });
});
