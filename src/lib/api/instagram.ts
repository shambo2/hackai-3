// GET /api/connect/instagram: the /connect "Instagram (demo)" card. Presenter only.
// Read-only summary of the post evidence already in the seed (brand tags, gifted and paid
// posts). It is demo data, not a live Instagram connection; the UI says so.
import { z } from "zod";

export const INSTAGRAM_PATH = "/api/connect/instagram";
export const INSTAGRAM_TOP_BRANDS = 3;

export const InstagramBrandSchema = z.object({
  brandId: z.string(),
  name: z.string(),
  posts: z.number().int().positive(),
  paid: z.number().int().nonnegative(),
  gifted: z.number().int().nonnegative(),
});
export type InstagramBrand = z.infer<typeof InstagramBrandSchema>;

export const InstagramDemoResponseSchema = z.object({
  /** Always true: this card is seeded data, never a live account. */
  demo: z.literal(true),
  /** Post evidence rows in the network (each tags a brand). */
  posts: z.number().int().nonnegative(),
  /** Posts whose detail says sponsored or paid. */
  paid: z.number().int().nonnegative(),
  /** Posts whose detail says gifted. */
  gifted: z.number().int().nonnegative(),
  /** Brands tagged, most posts first, then most paid or gifted (max INSTAGRAM_TOP_BRANDS). */
  brands: z.array(InstagramBrandSchema).max(INSTAGRAM_TOP_BRANDS),
});
export type InstagramDemoResponse = z.infer<typeof InstagramDemoResponseSchema>;
