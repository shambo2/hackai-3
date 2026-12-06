/**
 * /connect "Buyers from Stan": client helpers. One optional storefront source among others.
 * The picked file goes straight into the request body; the server hashes every email and
 * returns counts plus first name + last initial of creators you share buyers with.
 */
import { MIN_LIST_FOR_MATCHES } from "@/lib/api/contracts";
import { STAN_PATH, STAN_SAMPLE_PATH, type StanResponse } from "@/lib/api/stan";
import { ApiRequestError, USE_FIXTURE, isApiError, plainError, requestJson } from "./api";
import { tooFewLine } from "./connect";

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
    { creatorId: "cr_01", name: "Noor H.", sharedCount: 4 },
    { creatorId: "cr_02", name: "Tessa O.", sharedCount: 3 },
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

/** Title and description for an error: what went wrong, then what to do. */
export function stanError(e: unknown): { title: string; message: string } {
  const read = (message: string) => ({ title: "Couldn't read the file", message });
  if (!isApiError(e)) return read(plainError(e));
  switch (e.code) {
    case "unauthorized":
      return { title: "Unlock in /admin first.", message: "" };
    case "unavailable":
      return { title: "Matching isn't set up", message: "Add EMAIL_HASH_SALT to the server's settings." };
    case "rate_limited":
      return { title: "Too many uploads", message: "Restart the server to continue." };
    case "invalid_input":
    case "field_too_long":
      return read(e.field === "csvText" && e.message ? e.message : "We couldn't find an email column. Add a header like “Email”.");
    case "payload_too_large":
      return read(e.status === 0 ? e.message : "That file is too big. Keep it under 1 MB.");
    case "unsupported_media_type":
      return read(e.status === 0 ? e.message : "That couldn't be sent. Reload the page and try again.");
    default:
      return read(e.message);
  }
}

const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

/** Where a result came from: the committed sample or the presenter's own export. */
export type StanSource = "sample" | "upload";

/**
 * "From Stan: 24 buyers, 7 shared with creators in the network." With no listed creator the
 * shared part is left out, so the empty state says it once (in the headline).
 */
export function stanSummary(r: Pick<StanResponse, "customers" | "sharedCustomers" | "matches">, source: StanSource = "upload"): string {
  const from = source === "sample" ? "From the sample file" : "From Stan";
  if (!r.matches.length) return `${from}: ${plural(r.customers, "buyer")}.`;
  return `${from}: ${plural(r.customers, "buyer")}, ${n(r.sharedCustomers)} shared with creators in the network.`;
}

/** "You share 4 buyers with Noor H.", the too-small line, or the no-match line. */
export function stanHeadline(r: Pick<StanResponse, "matches" | "customers">): string {
  const top = r.matches[0];
  if (top) return `You share ${plural(top.sharedCount, "buyer")} with ${top.name}`;
  if (r.customers < MIN_LIST_FOR_MATCHES) return tooFewLine();
  return "No creator in the network shares 3 or more of your buyers";
}

/** "4 buyers" for one listed creator. */
export function stanMatchLine(sharedCount: number): string {
  return plural(sharedCount, "buyer");
}
