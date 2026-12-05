/**
 * QA e2e: F14 buyer upload (/connect) against the production server (see playwright.config.ts).
 *
 * Presenter unlocks /admin -> starts a Lumen check (the board is open and live) -> follows the
 * home link to /connect -> "Use sample list". /connect shows "You and Ravi Menon share 15
 * buyers"; the open board receives tie.added over SSE without a reload, shows a visible "New
 * connection" news row (Ravi Menon, 15 buyers), and the snapshot has
 * the new shared_buyers link. No email address appears anywhere on /connect or the board.
 * Ends with a demo reset so the next spec starts from the plain seed.
 */
import { expect, request, test, type BrowserContext, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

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
