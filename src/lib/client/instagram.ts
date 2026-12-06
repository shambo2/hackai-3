/** /connect "Instagram (demo)" card: fetch and wording. Seeded data, never a live account. */
import { INSTAGRAM_PATH, type InstagramBrand, type InstagramDemoResponse } from "@/lib/api/instagram";
import { USE_FIXTURE, requestJson } from "./api";
import { requirePresenter } from "./presenter";

const FIXTURE: InstagramDemoResponse = {
  demo: true,
  posts: 6,
  paid: 2,
  gifted: 2,
  brands: [
    { brandId: "br_lumen", name: "Lumen Skincare", posts: 2, paid: 1, gifted: 1 },
    { brandId: "br_kettle", name: "Kettle & Crumb", posts: 2, paid: 1, gifted: 0 },
    { brandId: "br_ironleaf", name: "Ironleaf Athletics", posts: 1, paid: 0, gifted: 1 },
  ],
};

export async function getInstagramDemo(signal?: AbortSignal): Promise<InstagramDemoResponse> {
  if (USE_FIXTURE) return FIXTURE;
  await requirePresenter();
  return requestJson(INSTAGRAM_PATH, { signal });
}

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "6 posts in the network tag a brand. 2 marked as paid, 2 gifted." */
export function instagramHeadline(r: Pick<InstagramDemoResponse, "posts" | "paid" | "gifted">): string {
  if (!r.posts) return "No posts in the network tag a brand yet.";
  const verb = r.posts === 1 ? "tags" : "tag";
  return `${count(r.posts, "post")} in the network ${verb} a brand. ${r.paid.toLocaleString("en-US")} marked as paid, ${r.gifted.toLocaleString("en-US")} gifted.`;
}

/** "2 posts · 1 paid · 1 gifted" */
export function instagramBrandLine(b: Pick<InstagramBrand, "posts" | "paid" | "gifted">): string {
  const parts = [count(b.posts, "post")];
  if (b.paid) parts.push(`${b.paid.toLocaleString("en-US")} paid`);
  if (b.gifted) parts.push(`${b.gifted.toLocaleString("en-US")} gifted`);
  return parts.join(" · ");
}
