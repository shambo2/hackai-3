// Tie-break paths for the /connect lists: equal counts and equal dates fall back to the name,
// and the order does not depend on input order.
import { describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/open";
import { matchLinkedIn } from "@/lib/server/linkedin";
import { instagramDemoSummary } from "@/lib/server/instagram";

const brands = [
  { id: "b_z", name: "Zinnia" },
  { id: "b_a", name: "Aspen" },
  { id: "b_m", name: "Maple" },
  { id: "b_o", name: "Oak" },
];
type Row = { name: string; company: string; position: string; connectedOn: string | null };
const row = (company: string, connectedOn: string | null): Row => ({ name: "Sam T.", company, position: "Lead", connectedOn });

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

describe("matchLinkedIn tie-breaks", () => {
  it("equal people and equal latest date: by name", () => {
    const r = matchLinkedIn({ rows: [row("Zinnia", "2026-01-01"), row("Aspen", "2026-01-01")], truncated: false }, brands);
    expect(r.matches.map((m) => m.brandName)).toEqual(["Aspen", "Zinnia"]);
  });

  it("equal people and no dates on either: by name", () => {
    const r = matchLinkedIn({ rows: [row("Zinnia", null), row("Aspen", null)], truncated: false }, brands);
    expect(r.matches.map((m) => m.brandName)).toEqual(["Aspen", "Zinnia"]);
  });

  it("people count beats a more recent date", () => {
    const r = matchLinkedIn({ rows: [row("Zinnia", "2020-01-01"), row("Zinnia", "2020-01-02"), row("Aspen", "2026-12-01")], truncated: false }, brands);
    expect(r.matches.map((m) => m.brandName)).toEqual(["Zinnia", "Aspen"]);
  });

  it("same order for every input order", () => {
    const rows = [row("Zinnia", "2026-01-01"), row("Aspen", "2026-01-01"), row("Maple", null), row("Oak", "2026-02-01")];
    const expected = ["Oak", "Aspen", "Zinnia", "Maple"];
    for (const p of permutations(rows)) {
      expect(matchLinkedIn({ rows: p, truncated: false }, brands).matches.map((m) => m.brandName)).toEqual(expected);
    }
  });
});

type PostRow = { brandId: string; name: string; detail: string };
const fakeDb = (rows: PostRow[]) => ({ prepare: () => ({ all: () => rows }) }) as unknown as Db;
const post = (name: string, detail: string): PostRow => ({ brandId: `br_${name.toLowerCase()}`, name, detail });

describe("instagramDemoSummary tie-breaks", () => {
  it("equal posts and equal paid+gifted: by name", () => {
    const r = instagramDemoSummary(fakeDb([post("Zinnia", "Sponsored reel"), post("Aspen", "Gifted-product post")]));
    expect(r.brands.map((b) => b.name)).toEqual(["Aspen", "Zinnia"]);
  });

  it("equal posts: more paid+gifted first; posts still beat paid+gifted", () => {
    const r = instagramDemoSummary(
      fakeDb([post("Aspen", "Tagged in a story"), post("Zinnia", "Sponsored reel"), post("Oak", "Tagged"), post("Oak", "Tagged")]),
    );
    expect(r.brands.map((b) => b.name)).toEqual(["Oak", "Zinnia", "Aspen"]);
  });

  it("same order for every input order", () => {
    const rows = [post("Zinnia", "Sponsored reel"), post("Aspen", "Gifted-product post"), post("Maple", "Tagged"), post("Oak", "Gifted-product post")];
    for (const p of permutations(rows)) {
      expect(instagramDemoSummary(fakeDb(p)).brands.map((b) => b.name)).toEqual(["Aspen", "Oak", "Zinnia"]);
    }
  });
});
