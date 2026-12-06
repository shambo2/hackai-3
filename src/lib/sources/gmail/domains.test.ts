import { describe, expect, it } from "vitest";
import { domainsFromHeader, matchBrandDomain, normalizeDomain } from "./domains";

describe("domainsFromHeader", () => {
  it("takes the domain from a display-name address", () => {
    expect(domainsFromHeader("Dana Park <dana@LumenSkincare.example>")).toEqual(["lumenskincare.example"]);
  });

  it("handles several recipients, bare addresses, comments and a trailing dot", () => {
    expect(domainsFromHeader("a@one.example, Bob <b@two.example.>, c@one.example (Carol), d@three.test")).toEqual([
      "one.example",
      "two.example",
      "three.test",
    ]);
  });

  it("ignores @ and commas inside quoted display names", () => {
    expect(domainsFromHeader('"Doe, Jane (jane@old.example)" <jane@new.example>, "x@fake.example" <y@real.example>')).toEqual([
      "new.example",
      "real.example",
    ]);
  });

  it("reads group syntax", () => {
    expect(domainsFromHeader("Team: a@one.example, b@two.example;")).toEqual(["one.example", "two.example"]);
  });

  it("converts IDN domains to punycode", () => {
    expect(domainsFromHeader("Müller <m@Bücher.example>")).toEqual(["xn--bcher-kva.example"]);
  });

  it("drops junk: no domain, no dot, IP literals, bad labels, empty input", () => {
    expect(domainsFromHeader("")).toEqual([]);
    expect(domainsFromHeader("undisclosed-recipients:;")).toEqual([]);
    expect(domainsFromHeader("root@localhost, x@[10.0.0.1], y@10.0.0.1, z@-bad-.example, w@a..example")).toEqual([]);
  });

  it("never returns a local part or a name", () => {
    const out = domainsFromHeader('"Secret Person" <secret.person+tag@private.example>').join(" ");
    expect(out).toBe("private.example");
    expect(out).not.toMatch(/secret|person|@/i);
  });
});

describe("normalizeDomain", () => {
  it("lowercases and keeps ASCII domains", () => {
    expect(normalizeDomain("PixelPine.Example")).toBe("pixelpine.example");
  });
  it("rejects over-long domains", () => {
    expect(normalizeDomain(`${"a".repeat(250)}.example`)).toBeNull();
  });
});

describe("matchBrandDomain", () => {
  const brands = new Set(["lumenskincare.example", "glowagency.example"]);
  it("matches exact domains and subdomains", () => {
    expect(matchBrandDomain("lumenskincare.example", brands)).toBe("lumenskincare.example");
    expect(matchBrandDomain("mail.lumenskincare.example", brands)).toBe("lumenskincare.example");
  });
  it("does not match lookalikes or bare TLDs", () => {
    expect(matchBrandDomain("notlumenskincare.example", brands)).toBeNull();
    expect(matchBrandDomain("lumenskincare.example.evil.test", brands)).toBeNull();
    expect(matchBrandDomain("x.example", new Set(["example"]))).toBeNull();
  });
});
