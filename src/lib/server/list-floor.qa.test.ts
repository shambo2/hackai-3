// QA gaps for the MIN_LIST_FOR_MATCHES floor (buyers CSV + Stan): seeded ties are never removed
// by a small upload, duplicates do not count toward the floor, a small list after the sample
// restores the original Lumen board, and the Stan sample leaves the Lumen ranking untouched.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIN_LIST_FOR_MATCHES } from "@/lib/api/contracts";
import type { Db } from "@/lib/db/open";
import { countCustomers } from "@/lib/db/customers";
import { resetAndSeed } from "@/lib/db/seed";
import { buildSeedBuyerLists, SAMPLE_MATCH_CREATOR } from "@/lib/db/seed-customers";
import { buildSeedData, DEMO_NOW, SEED_IDS } from "@/lib/db/seed-data";
import { openTempDb } from "@/lib/db/test-utils";
import { connectBuyers } from "./buyers";
import { rankForTarget } from "./checks";
import { resetAllLimitsForTests } from "./limits";
import { connectStan, getStanCustomers, resetStanLimitForTests } from "./stan";

const SALT = "list-floor-qa-salt-not-a-real-secret";
const ROOT = path.resolve(__dirname, "../../..");
const BUYERS_SAMPLE = fs.readFileSync(path.join(ROOT, "public/sample-buyers.csv"), "utf8");
const STAN_SAMPLE = fs.readFileSync(path.join(ROOT, "public/samples/stan-customers-sample.csv"), "utf8");
const NOW = new Date(DEMO_NOW);
const csv = (emails: string[]) => `email\n${emails.join("\n")}\n`;

let db: Db;
let cleanup: () => void;
const saved = process.env.EMAIL_HASH_SALT;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  process.env.EMAIL_HASH_SALT = SALT;
  resetAllLimitsForTests();
  resetStanLimitForTests();
  resetAndSeed(db);
});
afterEach(() => {
  cleanup();
  if (saved === undefined) delete process.env.EMAIL_HASH_SALT;
  else process.env.EMAIL_HASH_SALT = saved;
});

const ties = () => JSON.stringify(db.prepare("SELECT * FROM ties ORDER BY id").all());
const lumen = () => {
  const r = rankForTarget(db, SEED_IDS.requester, SEED_IDS.lumen, NOW);
  return { selected: r.selected.map((x) => x.path.nodes.join(">")), queue: r.queue.map((x) => x.path.nodes.join(">")) };
};
const lists = buildSeedBuyerLists(buildSeedData());

describe("buyers CSV under MIN_LIST_FOR_MATCHES", () => {
  it("on a fresh seed removes no tie at all (seeded shared_buyers ties stay), but still replaces the stored list", () => {
    const before = ties();
    const maya = lists.own.get("cr_30")!.slice(0, MIN_LIST_FOR_MATCHES - 1);
    const r = connectBuyers(db, csv(maya), NOW);
    expect(r).toMatchObject({ uniqueEmails: MIN_LIST_FOR_MATCHES - 1, matches: [], newTies: 0, updatedTies: 0, removedTies: 0, belowThreshold: 0 });
    expect(ties()).toBe(before);
    expect(countCustomers(db, SEED_IDS.requester)).toBe(MIN_LIST_FOR_MATCHES - 1);
  });

  it("after the 54-buyer sample, a small list removes only the upload-made Ravi tie and the original Lumen board returns", () => {
    const seededTies = ties();
    const baseline = lumen();
    const s = connectBuyers(db, BUYERS_SAMPLE, NOW);
    expect(s).toMatchObject({ uniqueEmails: 54, newTies: 1 });
    expect(s.matches.map((m) => m.creatorId)).toContain(SAMPLE_MATCH_CREATOR);
    expect(lumen()).not.toEqual(baseline); // the sample adds the Ravi route

    const r = connectBuyers(db, csv(["one@mail.example", "two@mail.example"]), NOW);
    expect(r).toMatchObject({ matches: [], removedTies: 1, newTies: 0 });
    expect(ties()).toBe(seededTies);
    expect(lumen()).toEqual(baseline);
  });

  it("duplicates do not count toward the floor (distinct emails only)", () => {
    const ravi = lists.own.get(SAMPLE_MATCH_CREATOR)!.slice(0, MIN_LIST_FOR_MATCHES - 1);
    const r = connectBuyers(db, csv([...ravi, ...ravi, ravi[0]!.toUpperCase()]), NOW);
    expect(r.uniqueEmails).toBe(MIN_LIST_FOR_MATCHES - 1);
    expect(r).toMatchObject({ matches: [], newTies: 0 });
  });
});

describe("Stan under MIN_LIST_FOR_MATCHES and the Lumen baseline", () => {
  it("duplicates do not lift a 19-customer file over the floor", () => {
    const noor = lists.own.get("cr_01")!.slice(0, MIN_LIST_FOR_MATCHES - 1);
    const r = connectStan(db, `Email\n${[...noor, ...noor].join("\n")}\n`, NOW);
    expect(r).toMatchObject({ customers: MIN_LIST_FOR_MATCHES - 1, sharedCustomers: 0, matches: [], belowThreshold: 0 });
  });

  it("the Stan sample (Noor 4, Tessa 3) leaves every tie and the Lumen ranking exactly as seeded", () => {
    const beforeTies = ties();
    const baseline = lumen();
    const r = connectStan(db, STAN_SAMPLE, NOW);
    expect(r.matches.map((m) => [m.creatorId, m.sharedCount])).toEqual([["cr_01", 4], ["cr_02", 3]]);
    expect(r.sharedCustomers).toBe(7);
    expect(ties()).toBe(beforeTies);
    expect(lumen()).toEqual(baseline);
  });

  it("a file with no email column after a good import keeps the stored result", () => {
    connectStan(db, STAN_SAMPLE, NOW);
    const stored = getStanCustomers(db);
    expect(() => connectStan(db, "Name,Phone\nA,1\n", NOW)).toThrow(expect.objectContaining({ code: "invalid_input" }));
    expect(getStanCustomers(db)).toEqual(stored);
  });
});
