/**
 * QA e2e: /connect shows exactly one primary action per state.
 *   - nothing done yet                     -> "Add your buyers (CSV)"
 *   - a Stripe import that existed at load -> still "Add your buyers (CSV)" (not a result of this visit)
 *   - a source finished in this visit      -> "Next: pick a brand"
 *   - buyers compared, no active check     -> "Next: pick a brand"
 *   - buyers compared, active check        -> "See it on the board" ("Next: pick a brand" steps back)
 *   - a source finished, active check      -> "Back to the board" ("Next: pick a brand" steps back)
 * A source result from this visit scrolls into view and ends with a small link to the same place
 * as the primary; one that was there at page load does neither.
 * Stripe and the active check are mocked at the browser's network layer; the sample buyers and
 * LinkedIn sample run against the real e2e server.
 */
import { expect, request, test, type Locator, type Page } from "@playwright/test";
import type { StripeImportResponse } from "../src/lib/api/stripe";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const STRIPE_LAST: StripeImportResponse = {
  importedAt: "2026-12-06T12:00:00.000Z",
  scanned: 2,
  capped: false,
  skipped: 0,
  unmatchedInvoices: 0,
  brands: [
    {
      id: "stripe_inv_br_lumen",
      type: "invoice",
      source: "stripe",
      brandId: "br_lumen",
      brandName: "Lumen Skincare",
      matchedBy: "domain",
      detail: "Invoice evidence: 2 invoices to Lumen Skincare (from Stripe)",
      invoices: 2,
      paid: 2,
      paidLate: 0,
      unpaid: 0,
      overdue: 0,
      avgDaysLate: 0,
      lateAvgDays: null,
      firstAt: "2026-08-28T12:00:00.000Z",
      lastAt: "2026-10-01T12:00:00.000Z",
    },
  ],
};

async function unlock(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

// The sample upload leaves a buyer tie behind; later specs (connect, core-flow) need a clean seed.
test.afterEach(async () => {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset after connect-primary.spec").toBe(200);
});

const isPrimary =(l: Locator) => expect(l).toHaveClass(/(^|\s)btn-primary(\s|$)/);
const notPrimary = (l: Locator) => expect(l).not.toHaveClass(/(^|\s)btn-primary(\s|$)/);

async function onePrimary(page: Page, primary: Locator) {
  await isPrimary(primary);
  await expect(page.locator("main .btn-primary")).toHaveCount(1);
}

test("connect: Stripe import loaded with the page is not a result; one fresh import makes 'pick a brand' primary", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: null } }));
  await page.route("**/api/connect/stripe/status", (r) => r.fulfill({ json: { configured: true, last: STRIPE_LAST } }));
  await page.route("**/api/connect/stripe/import", (r) => r.fulfill({ json: STRIPE_LAST }));
  await page.goto("/connect");

  const buyers = page.getByRole("button", { name: "Add your buyers (CSV)" });
  const next = page.getByTestId("next-step");
  await expect(page.getByRole("heading", { name: /found in your invoices/ })).toBeVisible();
  await expect(next).toHaveAttribute("href", "/");
  // Loaded with the page: no scroll, no in-card next step.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByTestId("source-next")).toHaveCount(0);
  // The old import shows, but it does not move the next step.
  await onePrimary(page, buyers);
  await notPrimary(next);
  await expect(page.getByRole("link", { name: "Back to start" })).toHaveCount(0);

  await page.getByRole("button", { name: "Read invoices again" }).click();
  await onePrimary(page, next);
  await expect(page.getByTestId("stripe-connect").getByTestId("source-next")).toHaveText("Next: pick a brand");
  await expect(page.getByTestId("stripe-connect").getByTestId("source-next")).toHaveAttribute("href", "/");
  await notPrimary(buyers);
  expect(errors).toEqual([]);
});

test("connect: LinkedIn sample in this visit makes 'pick a brand' primary", async ({ page }) => {
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: null } }));
  await page.goto("/connect");
  const buyers = page.getByRole("button", { name: "Add your buyers (CSV)" });
  const next = page.getByTestId("next-step");
  await onePrimary(page, buyers);
  await page.getByTestId("linkedin-connect").getByRole("button", { name: "Use sample file" }).click();
  await expect(page.getByTestId("linkedin-result")).toBeVisible();
  await onePrimary(page, next);
  await notPrimary(buyers);
});

test("connect: buyers compared with no active check -> 'pick a brand' primary, no board link", async ({ page }) => {
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: null } }));
  await page.goto("/connect");
  await page.getByRole("button", { name: "Use sample list" }).click();
  await expect(page.getByRole("list", { name: "Creators you share buyers with" })).toBeVisible();
  await expect(page.getByText("Pick a brand next to see it on the board.")).toBeVisible();
  await expect(page.getByRole("link", { name: "See it on the board" })).toHaveCount(0);
  await onePrimary(page, page.getByTestId("next-step"));
  await notPrimary(page.getByRole("button", { name: "Add your buyers (CSV)" }));
});

test("connect: buyers compared with an active check -> board link primary, 'pick a brand' secondary", async ({ page }) => {
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_primary" } }));
  await page.goto("/connect");
  const buyers = page.getByRole("button", { name: "Add your buyers (CSV)" });
  // An active check alone, before any result, does not change the primary.
  await onePrimary(page, buyers);
  await page.getByRole("button", { name: "Use sample list" }).click();
  const board = page.getByRole("link", { name: "See it on the board" });
  await expect(board).toHaveAttribute("href", "/check/chk_qa_primary");
  await onePrimary(page, board);
  const next = page.getByTestId("next-step");
  await expect(next).toHaveClass(/plate-strong/);
  await notPrimary(buyers);
});

test("connect: LinkedIn sample with a board open at 1920 -> 'Back to the board' primary, result scrolled into view", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_primary" } }));
  await page.goto("/connect");
  const buyers = page.getByRole("button", { name: "Add your buyers (CSV)" });
  await onePrimary(page, buyers);
  await expect(page.getByTestId("board-next")).toHaveCount(0);

  await page.getByTestId("linkedin-connect").getByRole("button", { name: "Use sample file" }).click();
  const result = page.getByTestId("linkedin-result");
  await expect(result).toBeVisible();
  // The whole result comes into view, ending with its own link back to the board.
  await expect(result).toBeInViewport({ ratio: 0.95 });
  const inCard = result.getByTestId("source-next");
  await expect(inCard).toHaveText("Back to the board");
  await expect(inCard).toHaveAttribute("href", "/check/chk_qa_primary");
  await notPrimary(inCard);

  const board = page.getByTestId("board-next");
  await expect(board).toHaveText("Back to the board");
  await expect(board).toHaveAttribute("href", "/check/chk_qa_primary");
  await onePrimary(page, board);
  await expect(page.getByTestId("next-step")).toHaveClass(/plate-strong/);
  await notPrimary(buyers);
});
