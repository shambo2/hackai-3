/**
 * /connect "Customers from Stan": client helpers. One optional storefront source among others.
 * The picked file goes straight into the request body; the server hashes every email and
 * returns counts plus first name + last initial of creators you share customers with.
 */
import { STAN_PATH, STAN_SAMPLE_PATH, type StanResponse } from "@/lib/api/stan";
import { ApiRequestError, USE_FIXTURE, isApiError, plainError, requestJson } from "./api";

const TIMEOUT_MS = 20_000;

/** Fixture mode (no server): what the sample file returns. */
const FIXTURE: StanResponse = {
  rows: 25,
  customers: 24,
  duplicates: 1,
  invalid: 0,
  truncated: false,
  sharedCustomers: 7,
  matches: [
    { creatorId: "cr_25", name: "Lucia R.", sharedCount: 4 },
    { creatorId: "cr_11", name: "Marcus B.", sharedCount: 3 },
  ],
  belowThreshold: 0,
};

export function uploadStan(csvText: string): Promise<StanResponse> {
  if (USE_FIXTURE) return Promise.resolve(FIXTURE);
  return requestJson(STAN_PATH, { body: { csvText }, timeoutMs: TIMEOUT_MS });
}

/** Loads the committed sample file and uploads it like a picked file. */
export async function uploadStanSample(): Promise<StanResponse> {
  if (USE_FIXTURE) return FIXTURE;
  let text: string;
  try {
    const res = await fetch(STAN_SAMPLE_PATH, { cache: "no-store" });
    if (!res.ok) throw new Error("missing");
    text = await res.text();
  } catch {
    throw new ApiRequestError("not_found", "The sample file is missing on this server.", 0);
  }
  return uploadStan(text);
}

/** Plain words for every way an upload can fail. */
export function stanErrorMessage(e: unknown): string {
  if (!isApiError(e)) return plainError(e);
  switch (e.code) {
    case "unauthorized":
      return "Unlock in /admin first.";
    case "unavailable":
      return "Customer matching isn't set up on this server.";
    case "invalid_input":
    case "field_too_long":
      return e.field === "csvText" && e.message ? e.message : "We couldn't find an email column. Add a header like “Email”.";
    case "payload_too_large":
      return e.status === 0 ? e.message : "That file is too big. Keep it under 1 MB.";
    case "unsupported_media_type":
      return e.status === 0 ? e.message : "That couldn't be sent. Reload the page and try again.";
    case "rate_limited":
      return "Too many uploads. Restart the server to continue.";
    default:
      return e.message;
  }
}

const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

/** Where a result came from: the committed sample or the presenter's own export. */
export type StanSource = "sample" | "upload";

/** "From Stan: 24 customers, 7 shared with creators in the network." */
export function stanSummary(r: Pick<StanResponse, "customers" | "sharedCustomers">, source: StanSource = "upload"): string {
  const from = source === "sample" ? "From the sample file" : "From Stan";
  return `${from}: ${plural(r.customers, "customer")}, ${n(r.sharedCustomers)} shared with creators in the network.`;
}

/** "You share 4 buyers with Lucia R." or the empty line. */
export function stanHeadline(r: Pick<StanResponse, "matches">): string {
  const top = r.matches[0];
  if (!top) return "None of your customers buy from creators in the network yet";
  return `You share ${plural(top.sharedCount, "buyer")} with ${top.name}`;
}

/** "4 shared buyers" for one listed creator. */
export function stanMatchLine(sharedCount: number): string {
  return plural(sharedCount, "shared buyer");
}
