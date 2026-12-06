/**
 * Managers UI copy and layout (ui-reviewer fixes): a manager check reads "client", not
 * "insider", on the board, /f and /brief; the start page line follows the switch; /managers
 * fits 1920x1080 with no scrollbar and stacks its stats on a 375px phone. Saves the review
 * screenshots to docs/screenshots/uifix-*.png.
 *
 * The /f link reaches a person by message in real life; here it is read from the e2e SQLite file.
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, type Page, test } from "@playwright/test";
import { BRAND } from "../src/config/brand";
import { E2E_ADMIN_SECRET } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const DB_FILE = path.resolve(__dirname, ".data", "e2e.db");
const SHOTS = path.resolve(__dirname, "..", "docs", "screenshots");

function mutualToken(checkId: string): string {
  const db = new Database(DB_FILE, { readonly: true, fileMustExist: true });
  try {
    const row = db.prepare("SELECT token_mutual FROM routes WHERE check_id = ? ORDER BY rowid LIMIT 1").get(checkId) as { token_mutual: string } | undefined;
    expect(row, `no route for ${checkId}`).toBeTruthy();
    return row!.token_mutual;
  } finally {
    db.close();
  }
}

async function noScroll(page: Page, axis: "x" | "both") {
  const m = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
    sh: document.documentElement.scrollHeight,
    ch: document.documentElement.clientHeight,
  }));
  expect(m.sw, `${page.url()} overflows horizontally`).toBeLessThanOrEqual(m.cw);
  if (axis === "both") expect(m.sh, `${page.url()} overflows vertically by ${m.sh - m.ch}px`).toBeLessThanOrEqual(m.ch);
}

test("start page: the line under the card follows the switch; brand line unchanged", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(BRAND.description)).toBeVisible();
  await page.getByText("Manager", { exact: true }).click();
  await expect(page.getByText(/Find creators who've worked with a manager/)).toBeVisible();
  await expect(page.getByText(BRAND.description)).toHaveCount(0);
  await page.getByText("Brand", { exact: true }).click();
  await expect(page.getByText(BRAND.description)).toBeVisible();
  // The /managers empty state links here: it opens on Manager.
  await page.goto("/?kind=manager");
  await expect(page.getByRole("radio", { name: "Manager" })).toBeChecked();
  await expect(page.getByLabel("Which manager reached out to you?")).toBeVisible();
});

test("manager check reads 'client' on the board, /f and /brief", async ({ browser }) => {
  const presenter = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  // Starting a check needs the presenter unlock (same as managers.spec).
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  const board = await presenter.newPage();
  await board.goto("/?kind=manager");
  await expect(board.getByRole("radio", { name: "Manager" })).toBeChecked();
  await board.getByLabel("Which manager reached out to you?").fill("Starpath Talent Group");
  await board.getByRole("button", { name: "Ask their clients" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
  await expect(board.getByText(/\d+ clients?, \d+ warm paths?/).first()).toBeVisible({ timeout: 20_000 });
  await expect(board.getByText(/\d+ insiders?, \d+ warm path/)).toHaveCount(0);

  const phone = await browser.newContext(PHONE);
  const f = await phone.newPage();
  await f.goto(`/f/${mutualToken(checkId)}`);
  await expect(f.getByText(/is deciding whether to sign with Starpath Talent Group and wants to hear from a client\./)).toBeVisible({ timeout: 20_000 });
  await expect(f.getByText("Client", { exact: true })).toBeVisible();
  await expect(f.getByText("Insider", { exact: true })).toHaveCount(0);
  await expect(f.getByText(/weighing a/)).toHaveCount(0);
  await noScroll(f, "x");
  await f.screenshot({ path: path.join(SHOTS, "uifix-f-manager-375.png"), fullPage: true });

  const brief = await presenter.newPage();
  await brief.goto(`/brief/${encodeURIComponent(checkId)}`);
  await expect(brief.getByRole("heading", { level: 1 })).toHaveText("What to know before you sign with Starpath Talent Group", { timeout: 20_000 });
  await presenter.close();
  await phone.close();
});

test("/managers fits 1920x1080 and stacks stats at 375", async ({ browser }) => {
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 375, height: 812 },
  ]) {
    const ctx = await browser.newContext(viewport.width < 768 ? PHONE : { viewport });
    const page = await ctx.newPage();
    await page.goto("/managers");
    await expect(page.locator("#pick-h")).toHaveText("Brightline Creator Management", { timeout: 20_000 });
    await expect(page.getByLabel("Referral message")).toBeVisible();
    // One source row under the stats when all three cite the same answers.
    await expect(page.getByText(/From \d+ client answers?/)).toBeVisible();
    const labels = ["Average cut", "Would sign again", "Got paid deals"];
    const boxes = await Promise.all(labels.map((l) => page.getByText(l, { exact: true }).first().boundingBox()));
    if (viewport.width < 640) {
      // One column: each stat sits below the one before.
      expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y);
      expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y);
      await noScroll(page, "x");
    } else {
      expect(Math.abs(boxes[1]!.y - boxes[0]!.y)).toBeLessThan(2);
      await noScroll(page, "both");
      // Headroom: the content ends at least 40px above the fold, so a longer AI message still fits.
      const bottom = await page.locator("main").evaluate((el) => el.getBoundingClientRect().bottom);
      console.log(`/managers 1920 main bottom: ${Math.round(bottom)}px`);
      expect(bottom, "less than 40px headroom at 1080").toBeLessThanOrEqual(1080 - 40);
    }
    await page.screenshot({ path: path.join(SHOTS, `uifix-managers-${viewport.width}.png`), fullPage: true });
    await ctx.close();
  }
});
