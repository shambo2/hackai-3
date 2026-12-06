import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { findPaths } from "@/lib/graph";
import type { Db } from "@/lib/db/open";
import { countCustomers, countSharedBuyers, hashEmail, normalizeEmail } from "@/lib/db/customers";
import { loadTieInputs } from "@/lib/db/graph-input";
import { resetAndSeed } from "@/lib/db/seed";
import { buildSeedBuyerLists, emailAt, SAMPLE_MATCH_CREATOR } from "@/lib/db/seed-customers";
import { MIN_LIST_FOR_MATCHES } from "@/lib/api/contracts";

/** `emails` plus fresh addresses in nobody's list, up to MIN_LIST_FOR_MATCHES (smaller lists are not matched). */
const padded = (emails: string[]) => [...emails, ...Array.from({ length: Math.max(0, MIN_LIST_FOR_MATCHES - emails.length) }, (_, k) => emailAt(9000 + k))];
import { buildSeedData, DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { connectBuyers, parseBuyerCsv, sharedBuyersWeight, upsertSharedBuyersTie } from "./buyers";
import { rankForTarget } from "./checks";
import { resetAllLimitsForTests } from "./limits";

const SALT = "unit-test-salt-not-a-real-secret-1";
const h = (e: string) => hashEmail(SALT, e);
const parse = (csv: string, max?: number) => parseBuyerCsv(csv, h, max);
const SAMPLE = fs.readFileSync(path.resolve(__dirname, "../../../public/sample-buyers.csv"), "utf8");

describe("parseBuyerCsv", () => {
  it("finds the email column by header and counts rows, duplicates and invalid lines", () => {
    const r = parse("Name,Customer Email,Total\nA,a@x.example,5\nB, B@X.example ,6\nC,A@x.example,7\nD,nope,1\n\nE,,2\n")!;
    expect(r).toMatchObject({ rows: 5, duplicates: 1, invalid: 2, truncated: false });
    expect(r.hashes).toEqual([h("a@x.example"), h("b@x.example")]);
  });

  it("prefers an exact Email header over a looser one", () => {
    const r = parse("Referrer email,Email\nref@x.example,buyer@x.example\n")!;
    expect(r.hashes).toEqual([h("buyer@x.example")]);
  });

  it("handles quotes, escaped quotes, commas and newlines inside quotes, CRLF and a BOM", () => {
    const csv = '﻿Name,Email\r\n"Arkwell, Talia",t@x.example\r\n"Say ""hi""\r\nsecond line",q@x.example\r\n';
    const r = parse(csv)!;
    expect(r).toMatchObject({ rows: 2, invalid: 0, duplicates: 0 });
    expect(r.hashes).toEqual([h("t@x.example"), h("q@x.example")]);
  });

  it("accepts semicolon and tab separated exports", () => {
    expect(parse("name;email\nA;a@x.example\n")!.hashes).toEqual([h("a@x.example")]);
    expect(parse("name\temail\nA\ta@x.example\n")!.hashes).toEqual([h("a@x.example")]);
  });

  it("accepts a headerless file whose first row holds an email", () => {
    const r = parse("a@x.example,A\nb@x.example,B\n")!;
    expect(r).toMatchObject({ rows: 2, invalid: 0 });
    expect(r.hashes).toHaveLength(2);
  });

  it("returns null without an email column", () => {
    expect(parse("Name,Total\nA,5\n")).toBeNull();
    expect(parse("\n\n")).toBeNull();
    expect(parse("")).toBeNull();
  });

  it("caps rows and reports truncation", () => {
    const lines = Array.from({ length: 12 }, (_, i) => `b${i}@x.example`);
    const r = parse(`email\n${lines.join("\n")}\n`, 10)!;
    expect(r).toMatchObject({ rows: 10, truncated: true });
    expect(r.hashes).toHaveLength(10);
    const exact = parse(`email\n${lines.slice(0, 10).join("\n")}\n`, 10)!;
    expect(exact.truncated).toBe(false);
  });

  it("never hands a raw address back: only hashes leave the parser", () => {
    const r = parse("email\nsecret.person@x.example\n")!;
    expect(JSON.stringify(r)).not.toContain("secret.person");
  });

  it("parses the committed sample as documented", () => {
    const r = parse(SAMPLE)!;
    expect(r).toMatchObject({ rows: 58, duplicates: 2, invalid: 2, truncated: false });
    expect(r.hashes).toHaveLength(54);
  });
});

describe("sharedBuyersWeight", () => {
  it("follows min(0.9, 0.3 + 0.03n) from 3 shared buyers", () => {
    expect(sharedBuyersWeight(0)).toBeNull();
    expect(sharedBuyersWeight(2)).toBeNull();
    expect(sharedBuyersWeight(3)).toBe(0.39);
    expect(sharedBuyersWeight(14)).toBe(0.72); // = the seeded you <-> Maya tie
    expect(sharedBuyersWeight(18)).toBe(0.84);
    expect(sharedBuyersWeight(20)).toBe(0.9);
    expect(sharedBuyersWeight(500)).toBe(0.9);
  });
});

describe("connectBuyers (service)", () => {
  let db: Db;
  let cleanup: () => void;
  const saved = process.env.EMAIL_HASH_SALT;
  beforeEach(() => {
    ({ db, cleanup } = openTempDb());
    process.env.EMAIL_HASH_SALT = SALT;
    resetAllLimitsForTests();
    resetAndSeed(db);
  });
  afterEach(() => {
    cleanup();
    if (saved === undefined) delete process.env.EMAIL_HASH_SALT;
    else process.env.EMAIL_HASH_SALT = saved;
  });

  const tie = (a: string, b: string) => db.prepare("SELECT * FROM ties WHERE a_id = ? AND b_id = ?").get(...(a < b ? [a, b] : [b, a]));

  it("upserts shared_buyers ties idempotently and keeps other tie types", () => {
    const you = SEED_IDS.requester;
    const first = upsertSharedBuyersTie(db, you, "cr_18", 18, 0.84);
    expect(first.change).toBe("added");
    expect(upsertSharedBuyersTie(db, you, "cr_18", 18, 0.84).change).toBe("unchanged");
    expect(upsertSharedBuyersTie(db, you, "cr_18", 20, 0.9)).toMatchObject({ change: "updated", tie: { id: first.tie.id, weight: 0.9, detail: "20 shared buyers" } });
    // Judge A <-> you is a hand-placed "met" tie: one tie per pair, left alone.
    expect(upsertSharedBuyersTie(db, you, SEED_IDS.judgeA, 30, 0.9)).toMatchObject({ change: "kept", tie: { type: "met", weight: 0.92 } });
    // The seeded "Share 14 buyers" tie with Maya is already right.
    expect(upsertSharedBuyersTie(db, you, "cr_05", 14, 0.72).change).toBe("unchanged");
    const n = (db.prepare("SELECT COUNT(*) n FROM ties WHERE a_id = ? OR b_id = ?").get(you, you) as { n: number }).n;
    expect(n).toBe(11); // 8 hand-placed + cr_18 + 2 manager-world ties (cr_m10, cr_m11)
  });

  it("the sample adds you <-> Ravi (15 shared) and leaves Maya's tie as is; a second upload changes nothing", () => {
    const before = (db.prepare("SELECT COUNT(*) n FROM ties").get() as { n: number }).n;
    const r = connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    expect(r).toMatchObject({ rows: 58, uniqueEmails: 54, duplicates: 2, invalid: 2, truncated: false, newTies: 1, updatedTies: 0, belowThreshold: 0 });
    expect(r.matches).toEqual([
      { creatorId: SAMPLE_MATCH_CREATOR, name: "Ravi Menon", sharedCount: 15, tie: "added", tieId: "tie_sb_cr_18_cr_you", weight: 0.75 },
      { creatorId: "cr_05", name: "Maya Lindqvist", sharedCount: 14, tie: "unchanged", tieId: "tie_002", weight: 0.72 },
    ]);
    expect(tie(SEED_IDS.requester, SAMPLE_MATCH_CREATOR)).toMatchObject({ type: "shared_buyers", weight: 0.75, detail: "15 shared buyers" });
    expect((db.prepare("SELECT COUNT(*) n FROM ties").get() as { n: number }).n).toBe(before + 1);

    const again = connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    expect(again).toMatchObject({ newTies: 0, updatedTies: 0, belowThreshold: 0 });
    expect(again.matches.map((m) => [m.creatorId, m.sharedCount])).toEqual(r.matches.map((m) => [m.creatorId, m.sharedCount]));
    expect(again.matches.map((m) => m.tie)).toEqual(["unchanged", "unchanged"]);
    expect((db.prepare("SELECT COUNT(*) n FROM ties").get() as { n: number }).n).toBe(before + 1);
    expect(countSharedBuyers(db, SEED_IDS.requester)[0]).toEqual({ creatorId: SAMPLE_MATCH_CREATOR, name: "Ravi Menon", shared: 15 });
  });

  it("small overlaps are only an anonymous belowThreshold count: no name, no exact count, no tie", () => {
    // Two of Maren's (cr_30) seeded buyers: below SHARED_BUYERS_MIN.
    const marenEmails = buildSeedBuyerLists(buildSeedData()).own.get("cr_30")!.slice(0, 2);
    const stored = (db.prepare("SELECT email_hash FROM customers WHERE creator_id = 'cr_30'").all() as { email_hash: string }[]).map((x) => x.email_hash);
    expect(stored).toEqual(expect.arrayContaining(marenEmails.map((e) => hashEmail(SALT, normalizeEmail(e)!))));
    const r = connectBuyers(db, `email\n${padded(marenEmails).join("\n")}\n`, new Date(DEMO_NOW));
    expect(r.matches).toEqual([]); // the upload replaced your list, so Maya's 14 are gone too
    expect(r.belowThreshold).toBe(1);
    expect(JSON.stringify(r)).not.toContain("cr_30");
    expect(JSON.stringify(r)).not.toContain("Maren");
    expect(r.newTies).toBe(0);
    expect(tie(SEED_IDS.requester, "cr_30")).toBeUndefined();
  });

  it("each upload replaces your list instead of accumulating (no difference attacks across uploads)", () => {
    connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    const raviOnly = buildSeedBuyerLists(buildSeedData()).own.get(SAMPLE_MATCH_CREATOR)!.slice(0, 4);
    const r = connectBuyers(db, `email\n${padded(raviOnly).join("\n")}\n`, new Date(DEMO_NOW));
    expect(countCustomers(db, SEED_IDS.requester)).toBe(MIN_LIST_FOR_MATCHES);
    expect(r.matches).toEqual([{ creatorId: SAMPLE_MATCH_CREATOR, name: "Ravi Menon", sharedCount: 4, tie: "updated", tieId: "tie_sb_cr_18_cr_you", weight: 0.42 }]);
    // Uploading the full sample again restores the same result.
    const back = connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    expect(back.matches.map((m) => [m.creatorId, m.sharedCount, m.weight])).toEqual([
      [SAMPLE_MATCH_CREATOR, 15, 0.75],
      ["cr_05", 14, 0.72],
    ]);
    expect(countCustomers(db, SEED_IDS.requester)).toBe(54);
  });

  it("an upload-made tie whose overlap drops below 3 is removed; seeded shared_buyers ties are never touched", () => {
    const seededTies = () => db.prepare("SELECT * FROM ties WHERE substr(id, 1, 7) <> 'tie_sb_' ORDER BY id").all();
    const seeded = seededTies();
    connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    expect(tie(SEED_IDS.requester, SAMPLE_MATCH_CREATOR)).toMatchObject({ id: "tie_sb_cr_18_cr_you", weight: 0.75 });

    const oneOfRavis = buildSeedBuyerLists(buildSeedData()).own.get(SAMPLE_MATCH_CREATOR)!.slice(0, 1);
    const r = connectBuyers(db, `email\n${padded(oneOfRavis).join("\n")}\n`, new Date(DEMO_NOW));
    expect(r).toMatchObject({ matches: [], newTies: 0, updatedTies: 0, removedTies: 1, belowThreshold: 1 });
    expect(tie(SEED_IDS.requester, SAMPLE_MATCH_CREATOR)).toBeUndefined();
    // Maya's seeded "Share 14 buyers" (tie_002) stays although this list shares none with her.
    expect(seededTies()).toEqual(seeded);
    expect(tie(SEED_IDS.requester, "cr_05")).toMatchObject({ id: "tie_002", weight: 0.72 });

    // An empty overlap removes nothing more; the sample brings the tie back.
    expect(connectBuyers(db, "email\nnobody@mail.example\n", new Date(DEMO_NOW)).removedTies).toBe(0);
    expect(connectBuyers(db, SAMPLE, new Date(DEMO_NOW))).toMatchObject({ newTies: 1, removedTies: 0 });
  });

  it("a list under MIN_LIST_FOR_MATCHES emails gets counts only: no match, no below-threshold count, no new tie (security MEDIUM)", () => {
    connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
    const ravi = buildSeedBuyerLists(buildSeedData()).own.get(SAMPLE_MATCH_CREATOR)!;
    const small = ravi.slice(0, MIN_LIST_FOR_MATCHES - 1);
    const r = connectBuyers(db, `email\n${small.join("\n")}\n`, new Date(DEMO_NOW));
    expect(r).toMatchObject({ uniqueEmails: MIN_LIST_FOR_MATCHES - 1, matches: [], belowThreshold: 0, newTies: 0, updatedTies: 0, removedTies: 1 });
    expect(tie(SEED_IDS.requester, SAMPLE_MATCH_CREATOR)).toBeUndefined();
    // At the floor the same buyers are matched again.
    const full = connectBuyers(db, `email\n${ravi.slice(0, MIN_LIST_FOR_MATCHES).join("\n")}\n`, new Date(DEMO_NOW));
    expect(full.matches.map((m) => [m.creatorId, m.sharedCount])).toEqual([[SAMPLE_MATCH_CREATOR, MIN_LIST_FOR_MATCHES]]);
  });

  it("caps uploads per process at 10", () => {
    for (let i = 0; i < 10; i++) connectBuyers(db, "email\na@mail.example\n", new Date(DEMO_NOW));
    expect(() => connectBuyers(db, "email\na@mail.example\n")).toThrow(expect.objectContaining({ code: "rate_limited" }));
  });

  it("rejects when EMAIL_HASH_SALT is unset", () => {
    delete process.env.EMAIL_HASH_SALT;
    expect(() => connectBuyers(db, SAMPLE)).toThrow(expect.objectContaining({ code: "unavailable" }));
    expect((db.prepare("SELECT COUNT(*) n FROM customers WHERE creator_id = ?").get(SEED_IDS.requester) as { n: number }).n).toBe(44); // seeded 30 own + 14 shared with Maya: nothing from the rejected upload
  });

  it("never logs an address", () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      connectBuyers(db, SAMPLE, new Date(DEMO_NOW));
      try {
        connectBuyers(db, "Name\nno column here\n");
      } catch {
        /* expected: no email column */
      }
      const logged = spies.flatMap((s) => s.mock.calls).map((c) => JSON.stringify(c)).join("\n");
      expect(logged).not.toMatch(/@\w+\.example/);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});

describe("findPaths uses the new shared-buyers tie (demo story)", () => {
  let db: Db;
  let cleanup: () => void;
  const saved = process.env.EMAIL_HASH_SALT;
  beforeEach(() => {
    ({ db, cleanup } = openTempDb());
    process.env.EMAIL_HASH_SALT = SALT;
    resetAllLimitsForTests();
    resetAndSeed(db);
  });
  afterEach(() => {
    cleanup();
    if (saved === undefined) delete process.env.EMAIL_HASH_SALT;
    else process.env.EMAIL_HASH_SALT = saved;
  });

  const summary = () => {
    const r = rankForTarget(db, SEED_IDS.requester, SEED_IDS.lumen, new Date(DEMO_NOW));
    return {
      selected: r.selected.map((x) => x.path.nodes.join(">")),
      queue: r.queue.map((x) => x.path.nodes.join(">")),
    };
  };

  it("without an upload the original story holds; with the sample, Dev gets a new, stronger path via Ravi", () => {
    const original = summary();
    expect(original).toEqual({
      selected: ["cr_you>cr_judge_a>cr_judge_b", "cr_you>cr_05>cr_01", "cr_you>cr_06>cr_02"],
      queue: ["cr_you>cr_judge_a>cr_37>cr_03", "cr_you>cr_08>cr_04"],
    });
    const devBefore = findPaths(loadTieInputs(db), SEED_IDS.requester).get("cr_04")!;

    connectBuyers(db, SAMPLE, new Date(DEMO_NOW));

    const devAfter = findPaths(loadTieInputs(db), SEED_IDS.requester).get("cr_04")!;
    expect(devAfter.nodes).toEqual(["cr_you", SAMPLE_MATCH_CREATOR, "cr_04"]);
    expect(devAfter.hops[0]).toMatchObject({ tieId: "tie_sb_cr_18_cr_you", type: "shared_buyers", weight: 0.75 });
    expect(devAfter.effectiveStrength).toBeGreaterThan(devBefore.effectiveStrength);

    // The three asked insiders, their mutuals and the queue order stay the same; only Dev's
    // route (the reroute replacement) now runs through the new tie.
    expect(summary()).toEqual({
      selected: original.selected,
      queue: ["cr_you>cr_judge_a>cr_37>cr_03", "cr_you>cr_18>cr_04"],
    });
  });
});
