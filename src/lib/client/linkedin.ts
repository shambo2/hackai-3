/**
 * /connect "LinkedIn connections": client helpers. The picked file goes straight into the
 * request body; the server keeps first name + last initial for people at brands in the
 * network and returns counts for everything else.
 */
import { LINKEDIN_PATH, LINKEDIN_SAMPLE_PATH, type LinkedInBrandMatch, type LinkedInResponse } from "@/lib/api/linkedin";
import { ApiRequestError, USE_FIXTURE, isApiError, plainError, requestJson } from "./api";

const TIMEOUT_MS = 20_000;

/** Fixture mode (no server): what the sample file returns. */
const FIXTURE: LinkedInResponse = {
  connections: 24,
  companies: 17,
  topTitleWords: [
    { word: "Manager", count: 9 },
    { word: "Marketing", count: 3 },
    { word: "Partnerships", count: 3 },
  ],
  peopleAtBrands: 3,
  matches: [
    { brandId: "br_glow", brandName: "Glow Agency", count: 1, positions: ["Talent Partnerships Lead"], latestConnectedOn: "2026-06-03", people: [{ name: "Theo R.", position: "Talent Partnerships Lead" }] },
    { brandId: "br_kettle", brandName: "Kettle & Crumb", count: 1, positions: ["Marketing Coordinator, Social"], latestConnectedOn: "2025-02-21", people: [{ name: "Mina O.", position: "Marketing Coordinator, Social" }] },
    { brandId: "br_lumen", brandName: "Lumen Skincare", count: 1, positions: ["Brand Manager"], latestConnectedOn: "2026-09-12", people: [{ name: "Dana K.", position: "Brand Manager" }] },
  ],
  truncated: false,
};

export function uploadLinkedIn(csvText: string): Promise<LinkedInResponse> {
  if (USE_FIXTURE) return Promise.resolve(FIXTURE);
  return requestJson(LINKEDIN_PATH, { body: { csvText }, timeoutMs: TIMEOUT_MS });
}

/** Loads the committed sample file and uploads it like a picked file. */
export async function uploadLinkedInSample(): Promise<LinkedInResponse> {
  if (USE_FIXTURE) return FIXTURE;
  let text: string;
  try {
    const res = await fetch(LINKEDIN_SAMPLE_PATH, { cache: "no-store" });
    if (!res.ok) throw new Error("missing");
    text = await res.text();
  } catch {
    throw new ApiRequestError("not_found", "The sample file is missing on this server.", 0);
  }
  return uploadLinkedIn(text);
}

/** Plain words for every way an upload can fail. */
export function linkedInErrorMessage(e: unknown): string {
  if (!isApiError(e)) return plainError(e);
  switch (e.code) {
    case "unauthorized":
      return "Unlock in /admin first.";
    case "invalid_input":
    case "field_too_long":
      return e.field === "csvText" && e.message ? e.message : "This doesn't look like LinkedIn's Connections.csv.";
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
export type LinkedInSource = "sample" | "upload";

/** "From LinkedIn: 412 connections at 230 companies." ("From the sample file: ..." for the sample). */
export function linkedInSummary(r: Pick<LinkedInResponse, "connections" | "companies">, source: LinkedInSource = "upload"): string {
  const from = source === "sample" ? "From the sample file" : "From LinkedIn";
  return `${from}: ${plural(r.connections, "connection")} at ${plural(r.companies, "company", "companies")}.`;
}

/** "You know 2 people at brands in the network" or the empty line. */
export function linkedInHeadline(r: Pick<LinkedInResponse, "peopleAtBrands">): string {
  if (!r.peopleAtBrands) return "No one you know works at a brand in the network yet";
  return `You know ${plural(r.peopleAtBrands, "person", "people")} at brands in the network`;
}

/** "Most common title words: Manager (40), Founder (22), Marketing (18)", or null. */
export function titleWordsLine(r: Pick<LinkedInResponse, "topTitleWords">): string | null {
  if (!r.topTitleWords.length) return null;
  return `Most common title words: ${r.topTitleWords.map((w) => `${w.word} (${n(w.count)})`).join(", ")}`;
}

/** "Dana K., Brand Manager · Theo R." plus "and 3 more" when the list was cut. */
export function peopleLine(m: Pick<LinkedInBrandMatch, "people" | "count">): string {
  const shown = m.people.map((p) => (p.position ? `${p.name}, ${p.position}` : p.name)).join(" · ");
  const more = m.count - m.people.length;
  return more > 0 ? `${shown} and ${n(more)} more` : shown;
}

/** "Connected Sep 2026" from YYYY-MM-DD, or null. */
export function connectedLine(iso: string | null): string | null {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return null;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return month ? `Latest connection ${month} ${m[1]}` : null;
}
