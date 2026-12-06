import { afterEach, describe, expect, it, vi } from "vitest";
import { API_PATHS, CONNECT_CSV_MAX_BYTES, type BuyerMatch } from "@/lib/api/contracts";
import { ApiRequestError, requestJson } from "./api";
import {
  belowThresholdLine,
  calendarBrandLine,
  calendarHeadline,
  calendarSummaryLine,
  removedLine,
  connectErrorMessage,
  getActiveCheck,
  getGmailStatus,
  takeGmailOutcome,
  gmailBrandLine,
  gmailHeadline,
  gmailOutcome,
  gmailSummaryLine,
  matchLine,
  resultHeadline,
  readCsvFile,
  skippedLine,
  summaryLine,
  uploadBuyers,
  uploadSampleBuyers,
} from "./connect";

afterEach(() => vi.unstubAllGlobals());

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fn);
  return fn;
}
const callOf = (fn: ReturnType<typeof mockFetch>) => fn.mock.calls[0] as unknown as [string, RequestInit];

async function errorFor(status: number, body: unknown): Promise<unknown> {
  mockFetch(status, body);
  return requestJson(API_PATHS.connectCsv, { body: { csvText: "x" } }).catch((e) => e);
}

const file = (name: string, text: string, type = "text/csv", size?: number) => ({
  name,
  type,
  size: size ?? text.length,
  text: async () => text,
});

describe("upload helpers", () => {
  it("posts the CSV text as JSON to connectCsv", async () => {
    const fn = mockFetch(200, { rows: 0 });
    await uploadBuyers("Email\na@b.example");
    const [path, init] = callOf(fn);
    expect(path).toBe(API_PATHS.connectCsv);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ csvText: "Email\na@b.example" });
  });

  it("posts {} to connectSample", async () => {
    const fn = mockFetch(200, { rows: 0 });
    await uploadSampleBuyers();
    const [path, init] = callOf(fn);
    expect(path).toBe(API_PATHS.connectSample);
    expect(init.body).toBe("{}");
  });
});

describe("readCsvFile", () => {
  it("returns the text of a .csv file", async () => {
    await expect(readCsvFile(file("buyers.csv", "Email\na@b.example"))).resolves.toBe("Email\na@b.example");
  });

  it("rejects a non-CSV file before reading it", async () => {
    const e = (await readCsvFile(file("photo.png", "x", "image/png")).catch((x) => x)) as ApiRequestError;
    expect(e.code).toBe("unsupported_media_type");
    expect(connectErrorMessage(e)).toBe("Pick a .csv file.");
  });

  it("rejects a file over the size cap before reading it", async () => {
    const text = vi.fn();
    const big = { ...file("big.csv", ""), size: CONNECT_CSV_MAX_BYTES + 1, text };
    const e = (await readCsvFile(big).catch((x) => x)) as ApiRequestError;
    expect(e.code).toBe("payload_too_large");
    expect(text).not.toHaveBeenCalled();
    expect(connectErrorMessage(e)).toMatch(/too big/);
  });

  it("rejects an empty file", async () => {
    const e = (await readCsvFile(file("empty.csv", "  \n")).catch((x) => x)) as ApiRequestError;
    expect(connectErrorMessage(e)).toBe("That file is empty.");
  });
});

describe("connectErrorMessage", () => {
  it("401 -> unlock in /admin", async () => {
    expect(connectErrorMessage(await errorFor(401, { error: { code: "unauthorized", message: "x" } }))).toBe(
      "Unlock in /admin first.",
    );
  });

  it("503 -> buyer matching not set up", async () => {
    expect(connectErrorMessage(await errorFor(503, { error: { code: "unavailable", message: "x" } }))).toBe(
      "Buyer matching isn't set up on this server.",
    );
  });

  it("400 keeps the server's plain csvText message", async () => {
    const e = await errorFor(400, { error: { code: "invalid_input", message: "No email column found.", field: "csvText" } });
    expect(connectErrorMessage(e)).toBe("No email column found.");
  });

  it("400 without a field falls back to the email-column hint", async () => {
    const e = await errorFor(400, { error: { code: "invalid_input", message: "Bad body" } });
    expect(connectErrorMessage(e)).toMatch(/email column/);
  });

  it("413 -> file too big", async () => {
    expect(connectErrorMessage(await errorFor(413, "Payload Too Large"))).toMatch(/too big/);
  });

  it("415 -> reload and retry", async () => {
    expect(connectErrorMessage(await errorFor(415, "nope"))).toMatch(/Reload the page/);
  });

  it("429 -> per-process upload cap (waiting does not help)", async () => {
    expect(connectErrorMessage(await errorFor(429, "Too Many Requests"))).toBe("Too many uploads. Reset the demo in /admin to continue.");
  });

  it("a dropped connection and a stray throw stay plain", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const e = await uploadBuyers("Email").catch((x) => x);
    expect(connectErrorMessage(e)).toMatch(/Can't reach the server/);
    expect(connectErrorMessage(new Error("TypeError: boom at x"))).not.toMatch(/boom/);
  });
});

describe("result wording", () => {
  it("summary is counts only", () => {
    expect(summaryLine({ rows: 58, uniqueEmails: 54 })).toBe("Read 58 rows · 54 buyers");
    expect(summaryLine({ rows: 1, uniqueEmails: 1 })).toBe("Read 1 row · 1 buyer");
    expect(summaryLine({ rows: 5000, uniqueEmails: 4321 })).toBe("Read 5,000 rows · 4,321 buyers");
  });

  it("skipped line lists repeats, invalid rows and the cap", () => {
    expect(skippedLine({ duplicates: 0, invalid: 0, truncated: false })).toBeNull();
    expect(skippedLine({ duplicates: 3, invalid: 1, truncated: true })).toBe(
      "3 repeats skipped · 1 row without an email skipped · only the first 5,000 rows were read",
    );
  });
});

describe("matches", () => {
  const m = (over: Partial<BuyerMatch>): BuyerMatch => ({
    creatorId: "cr_18",
    name: "Ravi Menon",
    sharedCount: 15,
    tie: "added",
    tieId: "tie_1",
    weight: 0.75,
    ...over,
  });

  it("a new tie reads as a new connection", () => {
    const l = matchLine(m({}));
    expect(l.sentence).toBe("You and Ravi Menon share 15 buyers");
    expect(l.status).toBe("new connection");
    expect(l.tone).toBe("success");
  });

  it("kept and unchanged ties read as already connected", () => {
    expect(matchLine(m({ tie: "kept", name: "Maya Lindqvist", sharedCount: 14 })).status).toBe("already connected");
    expect(matchLine(m({ tie: "unchanged" })).status).toBe("already connected");
    expect(matchLine(m({ tie: "updated" })).status).toBe("connection updated");
  });

  it("below-threshold creators are one anonymous line, never named", () => {
    expect(belowThresholdLine({ belowThreshold: 0 })).toBeNull();
    expect(belowThresholdLine({ belowThreshold: 1 })).toBe("1 other creator shares a few buyers");
    expect(belowThresholdLine({ belowThreshold: 3 })).toBe("3 other creators share a few buyers");
  });

  it("removed connections are one quiet count, never named", () => {
    expect(removedLine({})).toBeNull();
    expect(removedLine({ removedTies: 0 })).toBeNull();
    expect(removedLine({ removedTies: 1 })).toBe("1 connection removed: you no longer share enough buyers.");
    expect(removedLine({ removedTies: 2 })).toBe("2 connections removed: you no longer share enough buyers.");
  });

  it("headline counts new connections", () => {
    expect(resultHeadline({ newTies: 1, matches: [m({})] })).toBe("1 new connection");
    expect(resultHeadline({ newTies: 0, matches: [m({ tie: "kept" })] })).toBe("No new connections");
    expect(resultHeadline({ newTies: 0, matches: [] })).toBe("No shared buyers yet");
    expect(resultHeadline({ newTies: 0, matches: [], uniqueEmails: 20 })).toBe("No shared buyers yet");
    expect(resultHeadline({ newTies: 0, matches: [], uniqueEmails: 19 })).toBe("Add at least 20 buyers to see who you share them with");
  });
});

describe("getActiveCheck", () => {
  it("GETs connectActive and returns the check id", async () => {
    const fn = mockFetch(200, { checkId: "chk_1" });
    await expect(getActiveCheck()).resolves.toBe("chk_1");
    // The presenter check (GET /api/admin/session) may go first; the route call is the last one.
    const [path, init] = fn.mock.calls.at(-1) as unknown as [string, RequestInit];
    expect(path).toBe(API_PATHS.connectActive);
    expect(init.method).toBe("GET");
  });

  it("returns null when there is no active check", async () => {
    mockFetch(200, { checkId: null });
    await expect(getActiveCheck()).resolves.toBeNull();
  });

  it("throws unauthorized before /admin is unlocked", async () => {
    mockFetch(401, { error: { code: "unauthorized", message: "x" } });
    const e = await getActiveCheck().catch((x) => x);
    expect(connectErrorMessage(e)).toBe("Unlock in /admin first.");
  });
});

describe("Gmail (F13) wording", () => {
  const brand = { brandId: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example", messages: 3, lastDate: "2026-12-06" };

  it("headline counts brands, with an empty case", () => {
    expect(gmailHeadline({ brands: [brand, { ...brand, brandId: "br_pixelpine" }] })).toBe("From your Gmail: you've emailed with 2 brands in the network.");
    expect(gmailHeadline({ brands: [brand] })).toBe("From your Gmail: you've emailed with 1 brand in the network.");
    expect(gmailHeadline({ brands: [] })).toBe("From your Gmail: no brands in the network yet.");
  });

  it("summary is counts only", () => {
    expect(gmailSummaryLine({ scanned: 500, distinctDomains: 1, timedOut: false })).toBe("Read 500 emails · 1 email domain seen");
    expect(gmailSummaryLine({ scanned: 212, distinctDomains: 40, timedOut: true })).toBe("Read 212 emails · 40 email domains seen · stopped early to save time");
  });

  it("brand line: name, count and a UTC date", () => {
    expect(gmailBrandLine(brand)).toEqual({ key: "br_lumen", name: "Lumen Skincare", detail: "3 emails · last Dec 6, 2026" });
    expect(gmailBrandLine({ ...brand, messages: 1 }).detail).toBe("1 email · last Dec 6, 2026");
  });

  it("takeGmailOutcome reads the query once and survives a StrictMode effect re-run", () => {
    const memo: { current: "done" | "error" | null | undefined } = { current: undefined };
    const loc = { search: "?gmail=error", pathname: "/connect" };
    const replace = vi.fn((p: string) => {
      loc.search = "";
      loc.pathname = p;
    });
    // First effect run: reads "error", then cleans the URL.
    expect(takeGmailOutcome(memo, loc, replace)).toBe("error");
    expect(replace).toHaveBeenCalledWith("/connect");
    // StrictMode unmounts and runs the effect again: the query is gone but the outcome stays.
    expect(takeGmailOutcome(memo, loc, replace)).toBe("error");
    expect(replace).toHaveBeenCalledTimes(1);
    // No query: nothing to clean.
    const none: typeof memo = { current: undefined };
    const r2 = vi.fn();
    expect(takeGmailOutcome(none, { search: "", pathname: "/connect" }, r2)).toBeNull();
    expect(r2).not.toHaveBeenCalled();
  });

  it("reads ?gmail=done|error only", () => {
    expect(gmailOutcome("?gmail=done")).toBe("done");
    expect(gmailOutcome("?x=1&gmail=error")).toBe("error");
    expect(gmailOutcome("?gmail=<script>")).toBeNull();
    expect(gmailOutcome("")).toBeNull();
  });

  it("getGmailStatus calls the status route", async () => {
    const fetchMock = vi.fn(async () => Response.json({ configured: false, lastImport: null, calendarImport: null }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getGmailStatus()).resolves.toEqual({ configured: false, lastImport: null, calendarImport: null });
    expect(String((fetchMock.mock.calls.at(-1) as unknown[])[0])).toContain(API_PATHS.connectGmail);
  });
});

describe("Calendar (F13) wording", () => {
  const lumen = { brandId: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example", meetings: 2, lastDate: "2026-11-28" };
  it("one brand gets the full sentence; several get a count; none gets the empty line", () => {
    expect(calendarHeadline({ brands: [lumen] })).toBe("From your Calendar: 2 meetings with Lumen Skincare, last on Nov 28, 2026.");
    expect(calendarHeadline({ brands: [{ ...lumen, meetings: 1 }] })).toBe("From your Calendar: 1 meeting with Lumen Skincare, last on Nov 28, 2026.");
    expect(calendarHeadline({ brands: [lumen, { ...lumen, brandId: "br_glow" }] })).toBe("From your Calendar: meetings with 2 brands in the network.");
    expect(calendarHeadline({ brands: [] })).toBe("From your Calendar: no meetings with brands in the network yet.");
  });
  it("summary and rows are counts, names and dates only", () => {
    expect(calendarSummaryLine({ scanned: 340, distinctDomains: 85, timedOut: false, capped: false })).toBe("Read 340 events from the last 12 months · 85 email domains seen");
    expect(calendarSummaryLine({ scanned: 2500, distinctDomains: 85, timedOut: false, capped: true })).toBe(
      "Read 2,500 events from the last 12 months · 85 email domains seen · the newest weren't read",
    );
    expect(calendarSummaryLine({ scanned: 90, distinctDomains: 5, timedOut: true, capped: false })).toContain("stopped early to save time");
    expect(calendarBrandLine(lumen)).toEqual({ key: "br_lumen", name: "Lumen Skincare", detail: "2 meetings · last Nov 28, 2026" });
  });
});
