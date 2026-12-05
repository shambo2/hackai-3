// In-process limits (defence in depth behind the presenter session): offer checks per check
// and checks per process. Counters live on globalThis (one per server process).
import { MAX_CHECKS_PER_PROCESS, OFFER_CHECKS_PER_CHECK } from "@/lib/api/contracts";
import { ApiFailure } from "./errors";

interface Counters {
  checks: number;
  offers: Map<string, number>;
  /** Offer-check attempts per check, successful or not; never given back. */
  attempts?: Map<string, number>;
  /** Buyer uploads (F14) in this process. */
  uploads?: number;
}
const g = globalThis as unknown as { __appLimits?: Counters };
const counters = (): Counters => (g.__appLimits ??= { checks: 0, offers: new Map() });

/** Count one check creation; 429 once the process cap is reached. */
export function takeCheckSlot(): void {
  const c = counters();
  if (c.checks >= MAX_CHECKS_PER_PROCESS) throw new ApiFailure("rate_limited", "Too many checks on this server. Restart it to continue.");
  c.checks += 1;
}

/** Attempts allowed per check, failures included (a failed check returns its slot, not this). */
export const OFFER_ATTEMPTS_PER_CHECK = 10;

/** Count one offer-check attempt for `checkId`; 429 above OFFER_ATTEMPTS_PER_CHECK. Never released. */
export function takeOfferAttempt(checkId: string): void {
  const c = counters();
  const attempts = (c.attempts ??= new Map());
  const n = attempts.get(checkId) ?? 0;
  if (n >= OFFER_ATTEMPTS_PER_CHECK) throw new ApiFailure("rate_limited", "Too many offer checks for this brief. Reset the demo to start over.");
  attempts.set(checkId, n + 1);
}

/** Count one offer check for `checkId`; 429 above OFFER_CHECKS_PER_CHECK. */
export function takeOfferSlot(checkId: string): void {
  const c = counters();
  const n = c.offers.get(checkId) ?? 0;
  if (n >= OFFER_CHECKS_PER_CHECK) throw new ApiFailure("rate_limited", "That's enough offer checks for this brief.");
  c.offers.set(checkId, n + 1);
}

/** Give back a slot taken by takeOfferSlot (the offer check failed). */
export function releaseOfferSlot(checkId: string): void {
  const c = counters();
  const n = c.offers.get(checkId) ?? 0;
  if (n <= 1) c.offers.delete(checkId);
  else c.offers.set(checkId, n - 1);
}

/** Admin reset: per-check offer counts and the buyer-upload count restart (the per-process check cap does not). */
export function resetOfferLimits(): void {
  counters().offers.clear();
  counters().uploads = 0; // buyer uploads (F14): rehearsals restart without a server restart
  counters().attempts?.clear();
}

/** Buyer uploads (CSV or sample) one server process accepts (defence in depth; 429 above). */
export const BUYER_UPLOADS_PER_PROCESS = 10;

/** Count one buyer upload; 429 once the process cap is reached. */
export function takeUploadSlot(): void {
  const c = counters();
  const n = c.uploads ?? 0;
  if (n >= BUYER_UPLOADS_PER_PROCESS) throw new ApiFailure("rate_limited", "Too many uploads on this server. Restart it to continue.");
  c.uploads = n + 1;
}

/** Tests only. */
export function resetAllLimitsForTests(): void {
  g.__appLimits = undefined;
}
