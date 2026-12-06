// QA: extra edge cases for the offer check domain lookup (domain-age.ts). Zero real network:
// every lookup gets a mock fetch, and global fetch is stubbed to fail loudly if ever reached.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { DOMAIN_CACHE_TTL_MS, DOMAIN_ERROR_TTL_MS, lookupOfferDomains, type FetchLike } from "./domain-age";

const NOW = new Date("2026-12-06T15:00:00.000Z");
const daysBefore = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
const at = (ms: number) => new Date(NOW.getTime() + ms);

let db: Db;
let cleanup: () => void;
const globalFetch = vi.fn(() => {
  throw new Error("real network used");
});
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
  vi.stubGlobal("fetch", globalFetch);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  globalFetch.mockClear();
});

function rdapOk(dates: Record<string, string>) {
  return vi.fn<FetchLike>(async (url) => {
    const domain = url.pathname.split("/").pop()!;
    if (!dates[domain]) return new Response("", { status: 404 });
    return new Response(JSON.stringify({ events: [{ eventAction: "registration", eventDate: dates[domain] }] }), { status: 200 });
  });
}

describe("domain lookup (QA edge cases)", () => {
  it("a cached domain still shows when the other domain times out", async () => {
    await lookupOfferDomains(db, "a@fast-cached.com", { fetchImpl: rdapOk({ "fast-cached.com": daysBefore(10) }), now: NOW });
    const hang = vi.fn<FetchLike>(() => new Promise(() => {}));
    const out = await lookupOfferDomains(db, "a@fast-cached.com b@hangs-forever.com", { fetchImpl: hang, now: NOW, budgetMs: 30 });
    expect(out.map((f) => f.domain)).toEqual(["fast-cached.com"]);
    expect(hang).toHaveBeenCalledTimes(1);
  });

  it("cache TTL boundaries: found/none expire at exactly 24 h, error at exactly 10 min", async () => {
    const found = rdapOk({ "edge-found.com": daysBefore(5) });
    await lookupOfferDomains(db, "a@edge-found.com", { fetchImpl: found, now: NOW });
    await lookupOfferDomains(db, "a@edge-found.com", { fetchImpl: found, now: at(DOMAIN_CACHE_TTL_MS - 1) });
    expect(found).toHaveBeenCalledTimes(1);
    await lookupOfferDomains(db, "a@edge-found.com", { fetchImpl: found, now: at(DOMAIN_CACHE_TTL_MS) });
    expect(found).toHaveBeenCalledTimes(2);

    const down = vi.fn<FetchLike>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await lookupOfferDomains(db, "a@edge-down.com", { fetchImpl: down, now: NOW })).toEqual([]);
    await lookupOfferDomains(db, "a@edge-down.com", { fetchImpl: down, now: at(DOMAIN_ERROR_TTL_MS - 1) });
    expect(down).toHaveBeenCalledTimes(1);
    await lookupOfferDomains(db, "a@edge-down.com", { fetchImpl: down, now: at(DOMAIN_ERROR_TTL_MS) });
    expect(down).toHaveBeenCalledTimes(2);
  });

  it("a cache row from the future (clock moved back) is treated as stale, not trusted forever", async () => {
    const fn = rdapOk({ "future-row.com": daysBefore(5) });
    await lookupOfferDomains(db, "a@future-row.com", { fetchImpl: fn, now: at(3_600_000) });
    await lookupOfferDomains(db, "a@future-row.com", { fetchImpl: fn, now: NOW });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a redirect loop stops after 2 hops and shows nothing", async () => {
    const loop = vi.fn<FetchLike>(async () => new Response(null, { status: 302, headers: { location: "https://rdap.registry-loop.com/domain/x.com" } }));
    expect(await lookupOfferDomains(db, "a@loop-site.com", { fetchImpl: loop, now: NOW })).toEqual([]);
    expect(loop).toHaveBeenCalledTimes(3);
  });

  it("leaves no timer running after it returns", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await lookupOfferDomains(db, "a@no-timer.com", { fetchImpl: rdapOk({ "no-timer.com": daysBefore(5) }), now: NOW });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("DOMAIN_LOOKUP=off: no call even with a fetch injected and nothing cached", async () => {
    for (const v of ["off", "OFF", "0", "false"]) {
      vi.stubEnv("DOMAIN_LOOKUP", v);
      const fn = rdapOk({ "switched-off.com": daysBefore(5) });
      expect(await lookupOfferDomains(db, "a@switched-off.com", { fetchImpl: fn, now: NOW })).toEqual([]);
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it("default fetch path never reaches the real global fetch under vitest", async () => {
    expect(await lookupOfferDomains(db, "a@real-looking-domain.com https://another-real.org/x", { now: NOW })).toEqual([]);
    expect(globalFetch).not.toHaveBeenCalled();
  });
});
