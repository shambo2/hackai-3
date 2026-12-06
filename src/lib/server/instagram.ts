// /connect "Instagram (demo)": counts the seeded post evidence. Read-only; never writes a row,
// so seed rows, evidence text, AI cache keys and the Lumen baseline are untouched.
import { INSTAGRAM_TOP_BRANDS, type InstagramBrand, type InstagramDemoResponse } from "@/lib/api/instagram";
import type { Db } from "@/lib/db/open";

/** "Sponsored reel ..." / "... paid ..." -> paid; "Gifted-product post ..." -> gifted; else a plain tag. */
export function postKind(detail: string): "paid" | "gifted" | "tag" {
  if (/\b(sponsored|paid)\b/i.test(detail)) return "paid";
  if (/\bgifted\b/i.test(detail)) return "gifted";
  return "tag";
}

export function instagramDemoSummary(db: Db): InstagramDemoResponse {
  const rows = db
    .prepare("SELECT e.brand_id AS brandId, b.name AS name, e.detail AS detail FROM evidence e JOIN brands b ON b.id = e.brand_id WHERE e.type = 'post' ORDER BY e.id")
    .all() as { brandId: string; name: string; detail: string }[];
  const byBrand = new Map<string, InstagramBrand>();
  let paid = 0;
  let gifted = 0;
  for (const r of rows) {
    const kind = postKind(r.detail);
    const b = byBrand.get(r.brandId) ?? { brandId: r.brandId, name: r.name, posts: 0, paid: 0, gifted: 0 };
    b.posts++;
    if (kind === "paid") {
      b.paid++;
      paid++;
    } else if (kind === "gifted") {
      b.gifted++;
      gifted++;
    }
    byBrand.set(r.brandId, b);
  }
  // Most posts first; on a tie the brand with more paid or gifted posts, then the name. In the
  // seed this lists Lumen Skincare (a paid reel and a gifted post) before Kettle & Crumb.
  const marked = (b: InstagramBrand) => b.paid + b.gifted;
  const brands = [...byBrand.values()]
    .sort((a, b) => b.posts - a.posts || marked(b) - marked(a) || a.name.localeCompare(b.name))
    .slice(0, INSTAGRAM_TOP_BRANDS);
  return { demo: true, posts: rows.length, paid, gifted, brands };
}
