// POST /api/connect/linkedin (PRD P2 source: "LinkedIn connections CSV, manual export").
// Kept out of contracts.ts so parallel connect branches (Gmail, Stripe) merge without conflicts.
//
// Presenter only (same gate as /api/connect/csv). Body JSON `{ csvText }`, the text of
// LinkedIn's own Connections.csv export, up to CONNECT_CSV_MAX_BYTES (413 above).
// Matches each row's Company against brand names in the network. Only matched people are
// stored, as first name + last initial and their position; URLs, emails and full last names
// are never read past the parser, stored or returned. Unmatched rows leave as counts only.
import { z } from "zod";
import { CONNECT_CSV_MAX_CHARS } from "./contracts";

export const LINKEDIN_PATH = "/api/connect/linkedin";
export const LINKEDIN_SAMPLE_PATH = "/samples/linkedin-connections-sample.csv";
/** Data rows read from one export; the rest is ignored (`truncated: true`). */
export const LINKEDIN_MAX_ROWS = 10_000;
/** Matched brands returned and stored. */
export const LINKEDIN_MAX_MATCHES = 20;
/** People and positions kept per matched brand. */
export const LINKEDIN_MAX_PEOPLE_PER_BRAND = 10;

export const LinkedInRequestSchema = z.object({
  csvText: z.string().min(1, "Pick a CSV file").max(CONNECT_CSV_MAX_CHARS),
});
export type LinkedInRequest = z.infer<typeof LinkedInRequestSchema>;

export const LinkedInPersonSchema = z.object({
  /** "Dana K.": first name and last initial only. */
  name: z.string().max(48),
  /** Job title as exported, or "" when blank. */
  position: z.string().max(80),
});
export type LinkedInPerson = z.infer<typeof LinkedInPersonSchema>;

export const LinkedInBrandMatchSchema = z.object({
  brandId: z.string(),
  brandName: z.string(),
  /** People you know there (all matched rows, not just the ones listed). */
  count: z.number().int().positive(),
  /** Distinct titles, first seen first (max LINKEDIN_MAX_PEOPLE_PER_BRAND). */
  positions: z.array(z.string()).max(LINKEDIN_MAX_PEOPLE_PER_BRAND),
  /** Latest "Connected On" as YYYY-MM-DD, or null when no row had a readable date. */
  latestConnectedOn: z.string().nullable(),
  people: z.array(LinkedInPersonSchema).max(LINKEDIN_MAX_PEOPLE_PER_BRAND),
});
export type LinkedInBrandMatch = z.infer<typeof LinkedInBrandMatchSchema>;

export const LinkedInTitleWordSchema = z.object({ word: z.string(), count: z.number().int().positive() });

export const LinkedInResponseSchema = z.object({
  /** Connection rows read (header, notes and blank lines not counted). */
  connections: z.number().int().nonnegative(),
  /** Distinct non-blank companies (after normalizing). */
  companies: z.number().int().nonnegative(),
  /** Most common job-title words across all rows (max 3). Words only, never a name. */
  topTitleWords: z.array(LinkedInTitleWordSchema).max(3),
  /** People at brands in the network, all brands summed. */
  peopleAtBrands: z.number().int().nonnegative(),
  /** Brands with at least one person you know, most people first, then most recent connection. */
  matches: z.array(LinkedInBrandMatchSchema).max(LINKEDIN_MAX_MATCHES),
  /** True when the export had more than LINKEDIN_MAX_ROWS rows. */
  truncated: z.boolean(),
});
export type LinkedInResponse = z.infer<typeof LinkedInResponseSchema>;

/** What app_state keeps after an upload (matches only, nothing about unmatched rows). */
export const LinkedInStoredSchema = z.object({
  uploadedAt: z.string(),
  matches: z.array(LinkedInBrandMatchSchema),
});
export type LinkedInStored = z.infer<typeof LinkedInStoredSchema>;
