/**
 * QA e2e: F14 buyer upload (/connect) against the production server (see playwright.config.ts).
 *
 * Presenter unlocks /admin -> starts a Lumen check (the board is open and live) -> follows the
 * home link to /connect -> "Use sample list". /connect shows "You and Ravi Menon share 15
 * buyers"; the open board receives tie.added over SSE without a reload, shows a visible "New
 * connection" news row (Ravi Menon, 15 buyers), and the snapshot has
 * the new shared_buyers link. No email address appears anywhere on /connect or the board.
 * Then a later list sharing only 2 buyers with Ravi: /connect says "1 connection removed" (no
 * name, no list, no emails), and the board gets tie.removed live: the news row and the link go.
 * The sample is uploaded again to restore the tie.
 * Ends with a demo reset so the next spec starts from the plain seed.
 */
import { expect, request, test, type BrowserContext, type Page } from "@playwright/test";
import { buildSeedBuyerLists, SAMPLE_MATCH_CREATOR } from "../src/lib/db/seed-customers";
import { buildSeedData, SEED_IDS } from "../src/lib/db/seed-data";
import { E2E_ADMIN_SECRET, E2E_BASE_URL, E2E_TIMERS } from "./env";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const RAVI_LINE = "You and Ravi Menon share 15 buyers";

function watchErrors(ctx: BrowserContext, label: string, sink: string[]) {
  const attach = (page: Page) => {
    page.on("console", (m) => {
      if (m.type() === "error") sink.push(`[${label}] console.error ${page.url()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => sink.push(`[${label}] pageerror ${page.url()}: ${e.message}`));
  };
  ctx.pages().forEach(attach);
  ctx.on("page", attach);
}

// A failed run must not leave the uploaded tie behind for core-flow (it would reroute through Ravi).
test.afterEach(async () => {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset after connect.spec").toBe(200);
});

/** Records every SSE message the board's EventSource receives (parsed JSON). */
const SSE_RECORDER = () => {
  const w = window as unknown as { __sse: { type: string; payload: unknown }[]; EventSource: typeof EventSource };
  w.__sse = [];
  const Native = w.EventSource;
  class Recording extends Native {
    constructor(url: string | URL, init?: EventSourceInit) {
      super(url, init);
      this.addEventListener("message", (m) => {
        try {
          w.__sse.push(JSON.parse((m as MessageEvent<string>).data));
        } catch {
          // not JSON; ignore
        }
      });
    }
  }
  w.EventSource = Recording as typeof EventSource;
};

/** Times `needle` occurs in the page's visible text. */
async function countText(page: Page, needle: string): Promise<number> {
  const text = await page.evaluate(() => document.body.innerText);
  return text.split(needle).length - 1;
}

/**
 * A later export that shares exactly 2 buyers with Ravi Menon (below SHARED_BUYERS_MIN = 3), plus
 * 18 of your own buyers and none of Maya's (20 in all: the matching floor, MIN_LIST_FOR_MATCHES). Built from the deterministic seed lists, the same source
 * as public/sample-buyers.csv; .example addresses only.
 */
function lowOverlapCsv(): string {
  const lists = buildSeedBuyerLists(buildSeedData());
  const you = (lists.own.get(SEED_IDS.requester) ?? []).slice(0, 18);
  const ravi = (lists.own.get(SAMPLE_MATCH_CREATOR) ?? []).slice(0, 2);
  if (you.length !== 18 || ravi.length !== 2) throw new Error("seed buyer lists changed shape");
  return ["Email", ...you, ...ravi].join("\n") + "\n";
}

/** Email-shaped strings in visible text, attribute values, and the full HTML. */
async function emailsOnPage(page: Page): Promise<string[]> {
  const text = await page.evaluate(() => {
    const attrs: string[] = [];
    for (const el of Array.from(document.querySelectorAll("*"))) {
      for (const a of Array.from(el.attributes)) attrs.push(a.value);
    }
    const inputs = Array.from(document.querySelectorAll("input, textarea")).map((e) => (e as HTMLInputElement).value);
    return [document.body.innerText, document.title, ...attrs, ...inputs].join("\n");
  });
  const html = await page.content();
  return [...new Set([...(text.match(EMAIL_RE) ?? []), ...(html.match(EMAIL_RE) ?? [])])];
}

test("F14 connect: sample list -> Ravi Menon shares 15 buyers, live tie.added on the board, no emails shown", async ({ browser }) => {
  const errors: string[] = [];
  const presenter = await browser.newContext();
  watchErrors(presenter, "presenter", errors);

  // ---------------------------------------------------------------- unlock
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);

  // Without the presenter cookie the sample upload is refused.
  const anon = await request.newContext({ baseURL: E2E_BASE_URL });
  expect((await anon.post("/api/connect/sample", { data: {} })).status()).toBe(401);

  // ---------------------------------------------------------------- live board
  const board = await presenter.newPage();
  await board.addInitScript(SSE_RECORDER);
  await board.goto("/");
  await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
  await board.getByRole("button", { name: "Find insiders" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
  await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByText("Live", { exact: true }).first()).toBeVisible();
  // Mark the document so a reload would be detected.
  await board.evaluate(() => ((window as unknown as { __sameDoc: boolean }).__sameDoc = true));
  await expect.poll(() => board.evaluate(() => (window as unknown as { __sse: unknown[] }).__sse.length)).toBeGreaterThan(0);

  const before = await presenter.request.get(`/api/checks/${encodeURIComponent(checkId)}`);
  expect(before.ok()).toBe(true);
  const beforeLinks = ((await before.json()).graph.links as { id: string; tieType?: string }[]).map((l) => l.id);

  // ---------------------------------------------------------------- /connect via the home link
  const connect = await presenter.newPage();
  await connect.goto("/");
  await connect.getByRole("link", { name: "Where does your network come from?" }).click();
  await connect.waitForURL(/\/connect$/);
  await expect(connect.getByRole("heading", { name: "Where your network comes from" })).toBeVisible();
  expect(await emailsOnPage(connect), "emails on /connect before upload").toEqual([]);

  await connect.getByRole("button", { name: "Use sample list" }).click();
  const result = connect.getByRole("region", { name: /new connection|No new connections|No shared buyers yet/ });
  await expect(result).toBeVisible({ timeout: 30_000 });
  const matches = connect.getByRole("list", { name: "Creators you share buyers with" });
  await expect(matches.getByText(RAVI_LINE, { exact: true })).toBeVisible();
  await expect(connect.getByRole("link", { name: "See it on the board" })).toHaveAttribute("href", `/check/${encodeURIComponent(checkId)}`);
  // The plain next step is there too, as the quieter option while the board link leads.
  await expect(connect.getByTestId("next-step")).toHaveAttribute("href", "/");
  expect(await emailsOnPage(connect), "emails on /connect after upload").toEqual([]);

  // ---------------------------------------------------------------- board: tie.added arrives live
  type Ev = { type: string; payload: { label?: string; change?: string; sharedCount?: number; link?: { id: string; tieType?: string; source: string; target: string } } };
  await expect
    .poll(
      async () =>
        (await board.evaluate(() => (window as unknown as { __sse: Ev[] }).__sse)).filter((e) => e.type === "tie.added").map((e) => e.payload.label),
      { timeout: 15_000, message: "board EventSource never received tie.added for Ravi Menon" },
    )
    .toContain(RAVI_LINE);
  const ravi = (await board.evaluate(() => (window as unknown as { __sse: Ev[] }).__sse)).find((e) => e.type === "tie.added" && e.payload.label === RAVI_LINE)!;
  expect(ravi.payload.change).toBe("added");
  expect(ravi.payload.sharedCount).toBe(15);
  expect(ravi.payload.link?.tieType).toBe("shared_buyers");
  expect(beforeLinks).not.toContain(ravi.payload.link!.id);
  // Visible on the board: a "New connection" news row naming Ravi Menon and 15 buyers.
  const news = board.getByRole("feed", { name: "Answers and updates, newest first" });
  const tieRow = news.getByRole("article").filter({ hasText: "New connection" }).filter({ hasText: "Ravi Menon" });
  await expect(tieRow).toHaveCount(1);
  await expect(tieRow).toBeVisible();
  await expect(tieRow).toBeInViewport();
  await expect(tieRow).toContainText("15 buyers");

  // Let the scripted demo stall (DEMO_STALL_AFTER_MS after the check) and its reroute land before the
  // drop below. When the tie arrived first (the usual case) the reroute rides on it ("Dev Arora
  // through Ravi Menon"), so the drop removes a tie an open route uses; the console-error check at
  // the end covers that. Either order must pass: nothing below depends on which mutual it picked.
  await expect(news.getByText(/^Trying Dev Arora through .+ instead\.$/)).toBeVisible({ timeout: E2E_TIMERS.DEMO_STALL_AFTER_MS + 15_000 });
  const reroute = (await news.getByText(/^Trying Dev Arora through .+ instead\.$/).first().innerText()).trim();
  test.info().annotations.push({ type: "reroute before drop", description: reroute });
  // Same document: the tie came over the open stream, not a reload.
  expect(await board.evaluate(() => (window as unknown as { __sameDoc?: boolean }).__sameDoc)).toBe(true);
  await expect(board.getByText("Live", { exact: true }).first()).toBeVisible();

  const after = await presenter.request.get(`/api/checks/${encodeURIComponent(checkId)}`);
  const afterLinks = (await after.json()).graph.links as { id: string; tieType?: string }[];
  expect(afterLinks.find((l) => l.id === ravi.payload.link!.id)?.tieType).toBe("shared_buyers");

  expect(await emailsOnPage(board), "emails on the board").toEqual([]);
  // The API responses the pages use carry no addresses either.
  const connectApi = await presenter.request.get("/api/connect/active");
  expect(JSON.stringify(await connectApi.json()).match(EMAIL_RE)).toBeNull();
  expect(JSON.stringify(afterLinks).match(EMAIL_RE)).toBeNull();

  // ---------------------------------------------------------------- a later list shares only 2 buyers with Ravi
  const raviLinkId = ravi.payload.link!.id;
  await connect.locator("#buyers-file").setInputFiles({ name: "buyers-small.csv", mimeType: "text/csv", buffer: Buffer.from(lowOverlapCsv()) });
  // /connect: a count only. Ravi is not named, nothing is listed, no addresses.
  const removedText = connect.getByText(/^1 connection removed\b/);
  await expect(removedText).toBeVisible({ timeout: 30_000 });
  await expect(connect.getByRole("list", { name: "Creators you share buyers with" })).toHaveCount(0);
  await expect(connect.getByText("No creator shares enough of your buyers to connect yet.")).toBeVisible();
  expect(await countText(connect, "Ravi Menon"), "Ravi named on /connect after the drop").toBe(0);
  expect(await countText(connect, "Ravi"), "Ravi named on /connect after the drop").toBe(0);
  expect(await emailsOnPage(connect), "emails on /connect after the drop").toEqual([]);

  // Board: tie.removed arrives live, the news row goes, the link leaves the snapshot.
  await expect
    .poll(
      async () =>
        (await board.evaluate(() => (window as unknown as { __sse: { type: string; payload: { linkId?: string } }[] }).__sse))
          .filter((e) => e.type === "tie.removed")
          .map((e) => e.payload.linkId),
      { timeout: 15_000, message: "board EventSource never received tie.removed for the Ravi link" },
    )
    .toEqual([raviLinkId]);
  await expect(tieRow).toHaveCount(0);
  await expect(news.getByRole("article").filter({ hasText: "New connection" })).toHaveCount(0);
  expect(await board.evaluate(() => (window as unknown as { __sameDoc?: boolean }).__sameDoc)).toBe(true);
  const dropped = (await (await presenter.request.get(`/api/checks/${encodeURIComponent(checkId)}`)).json()).graph.links as { id: string }[];
  expect(dropped.map((l) => l.id)).not.toContain(raviLinkId);
  expect(dropped.map((l) => l.id).sort()).toEqual([...beforeLinks].sort());
  // The removal names no one: no shared-buyers line or "removed" notice is left on the board.
  // (Ravi can still appear legitimately: if the scripted stall fired while the tie existed, the
  // reroute goes "Dev Arora through Ravi Menon". So this checks tie lines, not every mention.)
  const boardText = await board.evaluate(() => document.body.innerText);
  expect(boardText).not.toMatch(/share \d+ buyers/i);
  expect(boardText).not.toMatch(/connection removed/i);
  expect(await emailsOnPage(board), "emails on the board after the drop").toEqual([]);

  // ---------------------------------------------------------------- restore with the sample
  await connect.getByRole("button", { name: "Use sample list" }).click();
  await expect(connect.getByRole("list", { name: "Creators you share buyers with" }).getByText(RAVI_LINE, { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(news.getByRole("article").filter({ hasText: "New connection" }).filter({ hasText: "Ravi Menon" })).toHaveCount(1, { timeout: 15_000 });

  // ---------------------------------------------------------------- reset for the next spec
  await Promise.all([board.close(), connect.close()]);
  await admin.bringToFront();
  await admin.getByRole("button", { name: "Reset demo" }).click();
  await admin.getByRole("button", { name: "Tap again: erase all checks" }).click();
  await expect(admin.getByText("Reset done. Fresh seed loaded.")).toBeVisible();
  expect((await presenter.request.get("/api/connect/active")).ok()).toBe(true);
  expect((await (await presenter.request.get("/api/connect/active")).json()).checkId).toBeNull();

  await anon.dispose();
  await presenter.close();
  expect(errors, errors.join("\n")).toEqual([]);
});
