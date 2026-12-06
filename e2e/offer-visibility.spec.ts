/**
 * Design e2e: opening "Paste an offer" on the board must leave the form where the presenter is
 * looking. The form grows inside the brief card and pushes the Answers section down; that growth
 * is below the visible top, so the news column must not absorb it and glide back to the top
 * (which used to carry "Check this offer" off a 1080 screen, and the click with it).
 * Checked at 1920 x 1080 and 1280 x 720, at rest and with the offer check failing (503), on the
 * manager board and on the brand board (Lumen Skincare), where the column is still scrolled while
 * the check runs and the layout swap back after the failure used to glide the error off screen.
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, request, type Locator, type Page, test } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";
import { DEMO_OFFER_TEXT } from "../src/lib/llm/demo-ids";

const DB_FILE = path.resolve(__dirname, ".data", "e2e.db");
const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;

function insiderToken(checkId: string): string {
  const db = new Database(DB_FILE, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT token_insider FROM routes WHERE check_id = ? ORDER BY rowid LIMIT 1").get(checkId) as
      | { token_insider: string }
      | undefined;
    expect(row, `no route for ${checkId}`).toBeTruthy();
    return row!.token_insider;
  } finally {
    db.close();
  }
}

async function boardWithBrief(browser: import("@playwright/test").Browser, viewport: { width: number; height: number }) {
  const presenter = await browser.newContext({ viewport });
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  const board = await presenter.newPage();
  await board.goto("/");
  await board.getByText("Manager", { exact: true }).click();
  await board.getByLabel("Which manager reached out to you?").fill("Starpath Talent Group");
  await board.getByRole("button", { name: "Ask their clients" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);

  const phone = await browser.newContext(PHONE);
  const a = await phone.newPage();
  await a.goto(`/a/${insiderToken(checkId)}`);
  await a.locator("label").filter({ hasText: "30% or more" }).first().click();
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByText(/^Sent\. Thanks, .+!$/)).toBeVisible();
  await phone.close();

  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByRole("status").filter({ hasText: /^Done$/ })).toBeVisible();
  return { presenter, board };
}

/** The element's box sits fully inside the visible box of its scrolling column and the viewport. */
async function fullyInColumn(page: Page, el: Locator, what: string) {
  const r = await el.evaluate((node) => {
    let col: HTMLElement | null = node.parentElement;
    while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
    const b = node.getBoundingClientRect();
    const c = col ? col.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    return { top: b.top, bottom: b.bottom, colTop: c.top, colBottom: c.bottom, vh: window.innerHeight, scrollTop: col?.scrollTop ?? -1 };
  });
  expect(r.top, `${what} above the column's visible top (${JSON.stringify(r)})`).toBeGreaterThanOrEqual(r.colTop - 1);
  expect(r.bottom, `${what} below the column's visible bottom (${JSON.stringify(r)})`).toBeLessThanOrEqual(r.colBottom + 1);
  expect(r.bottom, `${what} off screen (${JSON.stringify(r)})`).toBeLessThanOrEqual(r.vh);
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
]) {
  test(`offer form stays in view after opening at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const { presenter, board } = await boardWithBrief(browser, viewport);
    await board.getByRole("button", { name: "Paste an offer" }).click();
    const check = board.getByRole("button", { name: "Check this offer" });
    await expect(check).toBeVisible();
    await board.waitForTimeout(1_500);
    await fullyInColumn(board, check, "Check this offer");
    await presenter.close();
  });

  test(`offer check error (503) stays in view at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const { presenter, board } = await boardWithBrief(browser, viewport);
    await board.route("**/api/checks/*/offer", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The checker is busy. Try again in a minute." } } })
        : route.continue(),
    );
    await board.getByRole("button", { name: "Paste an offer" }).click();
    await board.getByRole("button", { name: "Use the sample offer" }).click();
    await board.getByRole("button", { name: "Check this offer" }).click();
    const err = board.getByText("Couldn't check the offer");
    await expect(err).toBeVisible({ timeout: 10_000 });
    await board.waitForTimeout(1_500);
    await fullyInColumn(board, err, "the offer error");
    await fullyInColumn(board, board.getByRole("button", { name: "Check this offer" }), "Check this offer after the error");
    await presenter.close();
  });
}

async function admin(pathname: string, data: Record<string, unknown>) {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post(pathname, { data, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  const status = res.status();
  await api.dispose();
  expect(status, `${pathname} ${JSON.stringify(data)}`).toBe(200);
}

/** Lumen Skincare brand check with both scripted answers and the brief built (admin fallbacks). */
async function brandBoardWithBrief(browser: import("@playwright/test").Browser, viewport: { width: number; height: number }) {
  await admin("/api/admin/reset", {});
  const presenter = await browser.newContext({ viewport });
  const unlock = await presenter.newPage();
  await unlock.goto("/admin");
  await unlock.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await unlock.getByRole("button", { name: "Unlock" }).click();
  await expect(unlock.getByLabel("Admin secret")).toHaveCount(0);
  const board = await presenter.newPage();
  await board.goto("/");
  await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
  await board.getByRole("button", { name: "Find insiders" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
  await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  await admin("/api/admin/trigger-answer", { checkId, who: "judge_b" });
  await admin("/api/admin/trigger-answer", { checkId, who: "late" });
  await admin("/api/admin/build-brief", { checkId });
  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByRole("button", { name: "Paste an offer" })).toBeVisible({ timeout: 15_000 });
  return { presenter, board };
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
]) {
  test(`brand board: a failed offer check (503) keeps the error in view at ${viewport.width}x${viewport.height}`, async ({ browser }) => {
    const { presenter, board } = await brandBoardWithBrief(browser, viewport);
    await board.getByRole("button", { name: "Paste an offer" }).click();
    const field = board.getByLabel("Paste the offer you got");
    // Not a recorded demo offer: DEMO_MODE has no fixture for it, so the check answers 503.
    await field.fill("Hi! We would love to work with you. We pay $150 per reel, net-90, and keep usage rights forever. Reply to join.");
    const check = board.getByRole("button", { name: "Check this offer" });
    // The column is scrolled when the presenter clicks (as on a real board).
    const scrolled = await check.evaluate((node) => {
      let col: HTMLElement | null = node.parentElement;
      while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
      return col ? col.scrollTop : -1;
    });
    expect(scrolled, "news column should be scrolled down to show the form").toBeGreaterThan(0);
    await check.click();
    const err = board.getByText("Couldn't check the offer");
    await expect(err).toBeVisible({ timeout: 15_000 });
    await board.waitForTimeout(1_500);
    await fullyInColumn(board, err, "the offer error");
    await fullyInColumn(board, check, "Check this offer after the error");
    await presenter.close();
    await admin("/api/admin/reset", {});
  });
}

/** The board's news column (the scroller around the offer form or the brief). */
const colTop = (page: Page) =>
  page.evaluate(() => {
    const ta = document.querySelector("#offer-text") ?? document.querySelector("#brief-panel") ?? document.querySelector("[data-close-frame]");
    let col: HTMLElement | null = ta?.parentElement ?? null;
    while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
    return col ? col.scrollTop : -1;
  });

const NON_FIXTURE = "Hi! We would love to work with you. We pay $150 per reel, net-90, and keep usage rights forever. Reply to join.";

for (const kind of ["manager", "brand"] as const)
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 1280, height: 720 },
  ]) {
    test(`${kind} board ${viewport.width}x${viewport.height}: a failed check moves the column by the error only; the flags frame the close`, async ({ browser }) => {
      const { presenter, board } = kind === "brand" ? await brandBoardWithBrief(browser, viewport) : await boardWithBrief(browser, viewport);
      if (kind === "manager")
        await board.route("**/api/checks/*/offer", (route) =>
          route.request().method() === "POST"
            ? route.fulfill({ status: 503, json: { error: { code: "unavailable", message: "The checker is busy. Try again in a minute." } } })
            : route.continue(),
        );
      await board.getByRole("button", { name: "Paste an offer" }).click();
      await board.getByLabel("Paste the offer you got").fill(NON_FIXTURE);
      const check = board.getByRole("button", { name: "Check this offer" });
      await board.waitForTimeout(500);
      const before = await colTop(board);

      // 1) A failed check: the column ends where it was, give or take the error's height.
      await check.click();
      const err = board.getByText("Couldn't check the offer");
      await expect(err).toBeVisible({ timeout: 15_000 });
      await board.waitForTimeout(1_500);
      const after = await colTop(board);
      expect(Math.abs(after - before), `column moved ${before} -> ${after} on a failed check`).toBeLessThanOrEqual(150);
      await fullyInColumn(board, err, "the offer error");
      await fullyInColumn(board, check, "Check this offer after the error");

      // 2) The real offer: when the flags arrive, the compact brief and the first Contradicted row are both in view.
      if (kind === "manager") {
        await board.unroute("**/api/checks/*/offer");
        await board.getByLabel("Paste the offer you got").fill("");
        await board.getByRole("button", { name: "Use the sample offer" }).click();
      } else {
        await board.getByLabel("Paste the offer you got").fill(DEMO_OFFER_TEXT);
      }
      await check.click();
      const claims = board.getByRole("list", { name: "Claims in the offer" });
      await expect(claims.getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
      await board.waitForTimeout(1_500);
      const firstRow = claims.getByRole("listitem").filter({ hasText: "Contradicted" }).first();
      await fullyInColumn(board, firstRow, "the first Contradicted row");
      // The compact brief leads the frame whenever it fits with the first claim; on a long brief at 720
      // (manager, 6 lines) the claim wins and the column scrolls only as far as it needs.
      const fits = await firstRow.evaluate((row) => {
        let col: HTMLElement | null = row.parentElement;
        while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
        const brief = col!.querySelector("[data-close-frame]")!;
        const cs = getComputedStyle(col!);
        const span = row.getBoundingClientRect().bottom - brief.getBoundingClientRect().top;
        return span <= col!.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 32;
      });
      if (fits) await fullyInColumn(board, board.getByRole("heading", { name: "Your brief", exact: true }), "the compact Your brief heading");
      else expect(viewport.height, "brief and first claim only fail to fit together at 720").toBe(720);
      await presenter.close();
      if (kind === "brand") await admin("/api/admin/reset", {});
    });
  }
