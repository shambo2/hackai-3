/**
 * Design e2e: opening "Paste an offer" on the board must leave the form where the presenter is
 * looking. The form grows inside the brief card and pushes the Answers section down; that growth
 * is below the visible top, so the news column must not absorb it and glide back to the top
 * (which used to carry "Check this offer" off a 1080 screen, and the click with it).
 * Checked at 1920 x 1080 and 1280 x 720, at rest and with the offer check failing (503).
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { E2E_ADMIN_SECRET } from "./env";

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
