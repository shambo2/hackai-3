// POST /api/connect/stan: an optional storefront connector, one of several (buyers CSV,
// Stripe, LinkedIn). Kept out of contracts.ts so parallel connect branches merge cleanly.
//
// Presenter only. Body JSON `{ csvText }`: a customer export from Stan (or any CSV with an
// Email column), up to CONNECT_CSV_MAX_BYTES (413 above). Columns are found by header in any
// order; only Email is read. Each email is hashed on arrival (HMAC-SHA256, EMAIL_HASH_SALT)
// and compared with the hashed buyer lists in the network. The uploaded hashes are not stored:
// only the result (counts and "Lucia R." style names) is kept in app_state. No tie and no
// customers row is written, so no route, score or brief input changes.
import { z } from "zod";
import { CONNECT_CSV_MAX_CHARS, SHARED_BUYERS_MIN } from "./contracts";

export const STAN_PATH = "/api/connect/stan";
export const STAN_SAMPLE_PATH = "/samples/stan-customers-sample.csv";
/** Creators listed in a result. */
export const STAN_MAX_MATCHES = 5;

export const StanRequestSchema = z.object({
  csvText: z.string().min(1, "Pick a CSV file").max(CONNECT_CSV_MAX_CHARS),
});
export type StanRequest = z.infer<typeof StanRequestSchema>;

export const StanMatchSchema = z.object({
  creatorId: z.string(),
  /** First name and last initial only ("Lucia R."). */
  name: z.string().max(48),
  /** Customers you both have (always >= SHARED_BUYERS_MIN). A count only, never who. */
  sharedCount: z.number().int().min(SHARED_BUYERS_MIN),
});
export type StanMatch = z.infer<typeof StanMatchSchema>;

export const StanResponseSchema = z.object({
  /** Data rows read (header and blank lines not counted). */
  rows: z.number().int().nonnegative(),
  /** Distinct valid emails. */
  customers: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  invalid: z.number().int().nonnegative(),
  truncated: z.boolean(),
  /** Distinct customers who also bought from a listed creator (the listed ones only). 0 under MIN_LIST_FOR_MATCHES. */
  sharedCustomers: z.number().int().nonnegative(),
  /** Creators you share at least SHARED_BUYERS_MIN customers with, most first. Empty under MIN_LIST_FOR_MATCHES customers. */
  matches: z.array(StanMatchSchema).max(STAN_MAX_MATCHES),
  /** Creators with 1..SHARED_BUYERS_MIN-1 in common: a number only, never named. */
  belowThreshold: z.number().int().nonnegative(),
});
export type StanResponse = z.infer<typeof StanResponseSchema>;

/** What app_state keeps after an import (no hashes, no emails). */
export const StanStoredSchema = z.object({
  uploadedAt: z.string(),
  customers: z.number().int().nonnegative(),
  sharedCustomers: z.number().int().nonnegative(),
  matches: z.array(StanMatchSchema),
});
export type StanStored = z.infer<typeof StanStoredSchema>;
