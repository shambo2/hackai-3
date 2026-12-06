// Offer check domain registration lookup (domain-age.ts). Zero real network: every lookup
// gets a mock fetch, and the default fetch is disabled under vitest (asserted below).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/open";
import { openTempDb } from "@/lib/db/test-utils";
import { resetAndSeed } from "@/lib/db/seed";
import { buildSeedData } from "@/lib/db/seed-data";
import { DEMO_MANAGER_OFFER_TEXT, DEMO_OFFER_TEXT } from "@/lib/llm/demo-ids";
import {
  ageWords,
  domainAgeFact,
  domainFactId,
  domainFlagWords,
  eligibleDomains,
  extractDomains,
  lookupOfferDomains,
  normalizeDomain,
  rdapUrl,
  RDAP_USER_AGENT,
  registrationDate,
  type FetchLike,
} from "./domain-age";

const NOW = new Date("2026-12-06T15:00:00.000Z");
const daysBefore = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

let db: Db;
let cleanup: () => void;
beforeEach(() => {
  ({ db, cleanup } = openTempDb());
  resetAndSeed(db);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const rdapBody = (registeredAt: string) =>
  JSON.stringify({ objectClassName: "domain", events: [{ eventAction: "last changed", eventDate: daysBefore(1) }, { eventAction: "registration", eventDate: registeredAt }] });

/** A mock fetch that answers every RDAP request with the given registration date. */
function rdapFetch(registeredAt: string | Record<string, string>) {
  const calls: URL[] = [];
  const fn = vi.fn<FetchLike>(async (url) => {
    calls.push(new URL(url.toString()));
    const domain = url.pathname.split("/").pop()!;
    const date = typeof registeredAt === "string" ? registeredAt : registeredAt[domain];
    if (!date) return new Response("not found", { status: 404 });
    return new Response(rdapBody(date), { status: 200, headers: { "content-type": "application/rdap+json" } });
  });
  return { fn, calls };
}

describe("extractDomains", () => {
  it("finds email domains, http(s) links and www. links, in order, de-duplicated", () => {
    const text = "Hi! Email deals@Brandname-Collabs.com or visit https://shop.brandname-collabs.com/apply?x=1, " +
      "see www.other-site.co.uk. Also http://third.io:8080/path and again deals@brandname-collabs.com.";
    expect(extractDomains(text)).toEqual([
      { domain: "brandname-collabs.com", via: "email" },
      { domain: "other-site.co.uk", via: "url" },
      { domain: "third.io", via: "url" },
    ]);
  });

  it("ignores text with no address or link, and bare words with dots", () => {
    expect(extractDomains("Paid net-15, e.g. $2,500. Lumen.Skincare rocks.")).toEqual([]);
  });

  it("punycodes international domains and strips trailing punctuation", () => {
    expect(extractDomains("write to hi@bücher.de.")).toEqual([{ domain: "xn--bcher-kva.de", via: "email" }]);
  });

  it("drops IPs, single labels, ports-only hosts and user-info tricks", () => {
    expect(extractDomains("http://192.168.0.1/ https://127.0.0.1:3000 http://localhost:3186 a@[10.0.0.1] http://[::1]/")).toEqual([]);
    // user@host in a URL: the host after @ is the domain, never the user part.
    expect(extractDomains("https://rdap.org@evil-host.com/x")).toEqual([{ domain: "evil-host.com", via: "url" }]);
  });
});

describe("normalizeDomain", () => {
  it("lowercases and reduces to the registrable domain", () => {
    expect(normalizeDomain("Mail.Example-Brand.COM.")).toBe("example-brand.com");
    expect(normalizeDomain("a.b.shop.co.uk")).toBe("shop.co.uk");
  });
  it.each(["", "com", "-bad.com", "bad-.com", "1.2.3.4", "foo.123", "a b.com", "foo.com/x", "foo.com:80", "x".repeat(64) + ".com", "a@b.com", "%2e.com"])(
    "rejects %j",
    (raw) => expect(normalizeDomain(raw)).toBeNull(),
  );
});

describe("skip rules (no network call)", () => {
  it("skips reserved/test TLDs", () => {
    const text = ["a@x.example", "b@y.test", "https://z.invalid", "http://dev.localhost", "c@printer.local"].join(" ");
    expect(eligibleDomains(db, text)).toEqual([]);
  });

  it("skips every seed brand domain and every domain written in a seed evidence row", () => {
    const seed = buildSeedData();
    const evidenceDomains = seed.evidence.flatMap((e) => extractDomains(e.detail).map((d) => d.domain));
    const all = [...seed.brands.map((b) => b.domain), ...evidenceDomains];
    expect(all.length).toBeGreaterThan(8);
    for (const d of all) {
      expect(eligibleDomains(db, `Reply to someone@${d} or https://${d}/apply`)).toEqual([]);
    }
  });

  it("skips a brand domain on a real TLD (and its subdomains), and a domain named in evidence", () => {
    db.prepare("INSERT INTO brands (id, name, domain, kind, parent_brand_id) VALUES ('br_t', 'T', 'tbrand.com', 'brand', NULL)").run();
    db.prepare("UPDATE evidence SET detail = 'Email thread with sam@evidence-only.net' WHERE id = 'ev_03'").run();
    expect(eligibleDomains(db, "a@tbrand.com b@mail.tbrand.com https://evidence-only.net c@fresh-one.com")).toEqual([{ domain: "fresh-one.com", via: "email" }]);
  });

  it("looks up at most 2 domains", () => {
    expect(eligibleDomains(db, "a@one.com b@two.com c@three.com").map((d) => d.domain)).toEqual(["one.com", "two.com"]);
  });

  it("the Lumen and manager sample offers make zero RDAP calls", async () => {
    const { fn } = rdapFetch(daysBefore(10));
    const global = vi.fn();
    vi.stubGlobal("fetch", global);
    expect(await lookupOfferDomains(db, DEMO_OFFER_TEXT, { fetchImpl: fn, now: NOW })).toEqual([]);
    expect(await lookupOfferDomains(db, DEMO_MANAGER_OFFER_TEXT, { fetchImpl: fn, now: NOW })).toEqual([]);
    expect(fn).not.toHaveBeenCalled();
    expect(global).not.toHaveBeenCalled();
    expect(db.prepare("SELECT COUNT(*) FROM domain_lookups").pluck().get()).toBe(0);
  });

  it("DOMAIN_LOOKUP=off skips everything", async () => {
    vi.stubEnv("DOMAIN_LOOKUP", "off");
    const { fn } = rdapFetch(daysBefore(10));
    expect(await lookupOfferDomains(db, "a@real-brand.com", { fetchImpl: fn, now: NOW })).toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });

  it("under vitest the default fetch is never used (zero real network)", async () => {
    const global = vi.fn();
    vi.stubGlobal("fetch", global);
    expect(await lookupOfferDomains(db, "a@real-brand.com", { now: NOW })).toEqual([]);
    expect(global).not.toHaveBeenCalled();
  });
});

describe("SSRF: the host is always rdap.org", () => {
  it.each([
    "evil.com/../../x", "evil.com@169.254.169.254", "evil.com#@other", "evil.com?x=y", "%65vil.com", "evil.com%2f..",
    "http://evil.com", "evil.com\\@x", "..", "evil.com:443",
  ])("rdapUrl refuses %j", (raw) => expect(() => rdapUrl(raw)).toThrow());

  it("rdapUrl builds https://rdap.org/domain/<domain>", () => {
    expect(rdapUrl("brandname-collabs.com").toString()).toBe("https://rdap.org/domain/brandname-collabs.com");
  });

  it("weird offer text never changes the requested host or path shape", async () => {
    const { fn, calls } = rdapFetch(daysBefore(10));
    const text = "x@evil.com/../../admin https://evil2.com@169.254.169.254/latest a@xn--bcher-kva.de?q=1 http://evil3.com%2f..";
    await lookupOfferDomains(db, text, { fetchImpl: fn, now: NOW });
    expect(calls.length).toBeGreaterThan(0);
    for (const u of calls) {
      expect(u.origin).toBe("https://rdap.org");
      expect(u.pathname).toMatch(/^\/domain\/[a-z0-9-]+(\.[a-z0-9-]+)+$/);
      expect(u.search).toBe("");
    }
  });

  it("follows an https redirect to the registry, but never to an IP, localhost, http or a port", async () => {
    const mk = (location: string) => {
      const seen: string[] = [];
      const fn = vi.fn<FetchLike>(async (url) => {
        seen.push(url.toString());
        if (url.host === "rdap.org") return new Response(null, { status: 302, headers: { location } });
        return new Response(rdapBody(daysBefore(400)), { status: 200 });
      });
      return { fn, seen };
    };
    const ok = mk("https://rdap.registry-example.net/domain/good-brand.com");
    expect(await lookupOfferDomains(db, "a@good-brand.com", { fetchImpl: ok.fn, now: NOW })).toHaveLength(1);
    expect(ok.seen).toEqual(["https://rdap.org/domain/good-brand.com", "https://rdap.registry-example.net/domain/good-brand.com"]);

    for (const [i, bad] of ["http://rdap.other.net/x", "https://169.254.169.254/x", "https://localhost/x", "https://[::1]/x", "https://rdap.other.net:8443/x", "https://user:pw@rdap.other.net/x"].entries()) {
      const b = mk(bad);
      expect(await lookupOfferDomains(db, `a@bad-redirect-${i}.com`, { fetchImpl: b.fn, now: NOW })).toEqual([]);
      expect(b.seen).toHaveLength(1);
    }
  });
});

describe("lookup, timeout and cache", () => {
  it("reads the registration event and builds a young-domain fact", async () => {
    const { fn } = rdapFetch(daysBefore(16));
    const [f] = await lookupOfferDomains(db, "Reply to kara@brandname-collabs.com", { fetchImpl: fn, now: NOW });
    expect(f).toMatchObject({ domain: "brandname-collabs.com", via: "email", ageDays: 16, young: true });
    expect(f.fact).toEqual({
      id: domainFactId("brandname-collabs.com"),
      fact: "brandname-collabs.com was registered on 2026-11-20 (16 days before this offer).",
      source: "domain registration record",
    });
  });

  it("sends a User-Agent and the RDAP accept header (rdap.org answers 403 without a User-Agent)", async () => {
    const { fn } = rdapFetch(daysBefore(16));
    await lookupOfferDomains(db, "a@ua-check.com", { fetchImpl: fn, now: NOW });
    const headers = fn.mock.calls[0][1].headers as Record<string, string>;
    expect(headers["user-agent"]).toBe(RDAP_USER_AGENT);
    expect(headers.accept).toMatch(/application\/rdap\+json/);
    expect(fn.mock.calls[0][1].redirect).toBe("manual");
  });

  it("a timeout skips quietly within the budget and is not retried", async () => {
    const fn = vi.fn<FetchLike>((_url, init) => new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(new Error("aborted")))));
    const t0 = Date.now();
    expect(await lookupOfferDomains(db, "a@slow-one.com b@slow-two.com", { fetchImpl: fn, now: NOW, budgetMs: 50 })).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a fetch that never settles, even ignoring abort, still returns by the deadline", async () => {
    const fn = vi.fn<FetchLike>(() => new Promise(() => {}));
    expect(await lookupOfferDomains(db, "a@hang.com", { fetchImpl: fn, now: NOW, budgetMs: 30 })).toEqual([]);
  });

  it.each([
    ["network error", async () => { throw new TypeError("fetch failed"); }],
    ["500", async () => new Response("x", { status: 500 })],
    ["404", async () => new Response("x", { status: 404 })],
    ["not json", async () => new Response("<html>", { status: 200 })],
    ["no registration event", async () => new Response(JSON.stringify({ events: [{ eventAction: "expiration", eventDate: "2030-01-01T00:00:00Z" }] }), { status: 200 })],
  ] as const)("%s -> skipped, no throw", async (_name, impl) => {
    expect(await lookupOfferDomains(db, "a@flaky.com", { fetchImpl: vi.fn<FetchLike>(impl), now: NOW })).toEqual([]);
  });

  it("caches per domain for 24 h: the second check makes no call; after 24 h it asks again", async () => {
    const { fn } = rdapFetch(daysBefore(16));
    await lookupOfferDomains(db, "a@cached.com", { fetchImpl: fn, now: NOW });
    const again = await lookupOfferDomains(db, "b@cached.com", { fetchImpl: fn, now: new Date(NOW.getTime() + 23 * 3600_000) });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(again[0]).toMatchObject({ domain: "cached.com", young: true });
    await lookupOfferDomains(db, "a@cached.com", { fetchImpl: fn, now: new Date(NOW.getTime() + 25 * 3600_000) });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("caches a miss (404) for 24 h and an error for 10 min only", async () => {
    const miss = vi.fn<FetchLike>(async () => new Response("x", { status: 404 }));
    await lookupOfferDomains(db, "a@missing.com", { fetchImpl: miss, now: NOW });
    await lookupOfferDomains(db, "a@missing.com", { fetchImpl: miss, now: new Date(NOW.getTime() + 3600_000) });
    expect(miss).toHaveBeenCalledTimes(1);

    const err = vi.fn<FetchLike>(async () => new Response("x", { status: 503 }));
    await lookupOfferDomains(db, "a@down.com", { fetchImpl: err, now: NOW });
    await lookupOfferDomains(db, "a@down.com", { fetchImpl: err, now: new Date(NOW.getTime() + 5 * 60_000) });
    expect(err).toHaveBeenCalledTimes(1);
    await lookupOfferDomains(db, "a@down.com", { fetchImpl: err, now: new Date(NOW.getTime() + 11 * 60_000) });
    expect(err).toHaveBeenCalledTimes(2);
  });

  it("the cache survives a reset (like the LLM cache)", async () => {
    const { fn } = rdapFetch(daysBefore(16));
    await lookupOfferDomains(db, "a@kept.com", { fetchImpl: fn, now: NOW });
    resetAndSeed(db);
    await lookupOfferDomains(db, "a@kept.com", { fetchImpl: fn, now: NOW });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("wording", () => {
  it("registrationDate reads only the registration event", () => {
    expect(registrationDate({ events: [{ eventAction: "registration", eventDate: "1997-09-15T04:00:00Z" }] })).toBe("1997-09-15T04:00:00.000Z");
    expect(registrationDate({ events: [{ eventAction: "registration", eventDate: "not a date" }] })).toBeNull();
    expect(registrationDate(null)).toBeNull();
  });

  it("ageWords", () => {
    expect([ageWords(1), ageWords(16), ageWords(59), ageWords(90), ageWords(729), ageWords(10_675)]).toEqual(["1 day", "16 days", "59 days", "2 months", "23 months", "29 years"]);
  });

  it("young domain (< 90 days): red flag line", () => {
    const f = domainAgeFact({ domain: "brandname-collabs.com", via: "email" }, daysBefore(16), NOW);
    expect(f.young).toBe(true);
    expect(domainFlagWords(f)).toEqual({
      claim: "Offer gives an email at brandname-collabs.com",
      reason: "brandname-collabs.com was registered 16 days ago, on 2026-11-20. A domain this new is a common sign of a fake offer.",
    });
  });

  it("89 days is young, 90 days is not", () => {
    expect(domainAgeFact({ domain: "a.com", via: "url" }, daysBefore(89), NOW).young).toBe(true);
    expect(domainAgeFact({ domain: "a.com", via: "url" }, daysBefore(90), NOW).young).toBe(false);
  });

  it("old domain: neutral fact", () => {
    const f = domainAgeFact({ domain: "old-brand.com", via: "url" }, "1997-09-15T04:00:00.000Z", NOW);
    expect(f.young).toBe(false);
    expect(f.fact.fact).toBe("old-brand.com was registered on 1997-09-15 (29 years before this offer).");
    expect(domainFlagWords(f)).toEqual({
      claim: "Offer links to the domain old-brand.com",
      reason: "old-brand.com was registered on 1997-09-15, 29 years ago. Its age alone doesn't prove who sent the offer.",
    });
  });

  it("registered today", () => {
    const f = domainAgeFact({ domain: "new.com", via: "email" }, daysBefore(0), NOW);
    expect(f.fact.fact).toBe("new.com was registered on 2026-12-06 (the same day as this offer).");
    expect(domainFlagWords(f).reason).toMatch(/^new\.com was registered today, on 2026-12-06\./);
  });

  it("no em dashes in any shown text", () => {
    const f = domainAgeFact({ domain: "x.com", via: "email" }, daysBefore(5), NOW);
    const g = domainAgeFact({ domain: "y.com", via: "url" }, daysBefore(5000), NOW);
    for (const s of [f.fact.fact, g.fact.fact, ...Object.values(domainFlagWords(f)), ...Object.values(domainFlagWords(g))]) expect(s).not.toMatch(/[–—]/);
  });
});
