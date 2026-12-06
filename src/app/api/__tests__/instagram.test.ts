// GET /api/connect/instagram: seeded post evidence summary for the /connect demo card.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiError } from "@/lib/api/contracts";
import { InstagramDemoResponseSchema } from "@/lib/api/instagram";
import { buildSeedData } from "@/lib/db/seed-data";
import { postKind } from "@/lib/server/instagram";
import { instagramBrandLine, instagramHeadline } from "@/lib/client/instagram";
import { GET as instagram } from "../connect/instagram/route";
import { body, getReq, presenter, setupApiTest, type TestEnv } from "./helpers";

vi.mock("next/server", () => ({ connection: async () => {} }));

let env: TestEnv;
beforeEach(() => {
  env = setupApiTest();
});
afterEach(async () => {
  await env.restore();
});

function allRows(): string {
  const tables = (env.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  return tables.map((t) => `${t}:${JSON.stringify(env.db.prepare(`SELECT * FROM "${t}"`).all())}`).join("\n");
}

describe("GET /api/connect/instagram", () => {
  it("401 without a presenter session", async () => {
    const res = await instagram(getReq("/api/connect/instagram"));
    expect(res.status).toBe(401);
    expect((await body<ApiError>(res)).error.code).toBe("unauthorized");
  });

  it("counts match the seed's post evidence, computed independently", async () => {
    const seed = buildSeedData() as unknown as { evidence: { brand_id: string; type: string; detail: string }[]; brands: { id: string; name: string }[] };
    const posts = seed.evidence.filter((e) => e.type === "post");
    const paid = posts.filter((e) => /sponsored|paid/i.test(e.detail)).length;
    const gifted = posts.filter((e) => /gifted/i.test(e.detail)).length;

    const before = allRows();
    const res = await instagram(getReq("/api/connect/instagram", presenter));
    expect(res.status).toBe(200);
    const r = InstagramDemoResponseSchema.parse(await res.json());
    expect(allRows()).toBe(before); // read-only

    expect(r).toMatchObject({ demo: true, posts: posts.length, paid, gifted });
    // Pinned so a seed change is noticed: 6 posts, 2 sponsored, 2 gifted.
    expect(r).toMatchObject({ posts: 6, paid: 2, gifted: 2 });
    expect(r.brands).toEqual([
      // Tied on posts: Lumen first because it has more paid or gifted posts (the demo's brand leads).
      { brandId: "br_lumen", name: "Lumen Skincare", posts: 2, paid: 1, gifted: 1 },
      { brandId: "br_kettle", name: "Kettle & Crumb", posts: 2, paid: 1, gifted: 0 },
      { brandId: "br_ironleaf", name: "Ironleaf Athletics", posts: 1, paid: 0, gifted: 1 },
    ]);
    for (const b of r.brands) expect(b.posts).toBe(posts.filter((e) => e.brand_id === b.brandId).length);
  });

  it("classifies post details and words the card", () => {
    expect(postKind("Sponsored reel tagged #lumenpartner")).toBe("paid");
    expect(postKind("Gifted-product post tagging @lumenskincare")).toBe("gifted");
    expect(postKind("Unboxing post tagging @pixelpine")).toBe("tag");
    expect(instagramHeadline({ posts: 6, paid: 2, gifted: 2 })).toBe("6 posts in the network tag a brand. 2 marked as paid, 2 gifted.");
    expect(instagramHeadline({ posts: 0, paid: 0, gifted: 0 })).toBe("No posts in the network tag a brand yet.");
    expect(instagramBrandLine({ posts: 2, paid: 1, gifted: 1 })).toBe("2 posts · 1 paid · 1 gifted");
    expect(instagramBrandLine({ posts: 1, paid: 0, gifted: 0 })).toBe("1 post");
  });
});
