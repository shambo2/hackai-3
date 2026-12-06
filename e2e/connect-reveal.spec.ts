/**
 * QA e2e: the /connect reveal hook (src/lib/client/reveal.ts) and the remaining primary states.
 *   - a Gmail/Calendar import already there at page load: no scrollIntoView, no in-card link
 *   - back from Google (?gmail=done) with a board open: scrolls once, "Back to the board" primary
 *   - reduced motion: scrollIntoView gets behavior "auto"; default motion gets "smooth"
 *   - an old Stripe import plus an open board: the upload stays the one primary
 *   - buyers compared AND a source result with a board open: "See it on the board" stays the one primary
 * scrollIntoView is wrapped in an init script so every call (and its options) is recorded.
 */
import { expect, request, test, type Locator, type Page } from "@playwright/test";
import type { GmailStatusResponse } from "../src/lib/api/contracts";
import type { StripeImportResponse } from "../src/lib/api/stripe";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const GMAIL_STATUS: GmailStatusResponse = {
  configured: true,
  lastImport: {
    scanned: 120,
    distinctDomains: 40,
    timedOut: false,
    importedAt: "2026-12-06T12:00:00.000Z",
    brands: [{ brandId: "br_lumen", name: "Lumen Skincare", domain: "lumenskincare.example", messages: 3, lastDate: "2026-11-28" }],
  },
  calendarImport: null,
};

const STRIPE_LAST: StripeImportResponse = {
  importedAt: "2026-12-06T12:00:00.000Z",
  scanned: 1,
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
      detail: "Invoice evidence: 1 invoice to Lumen Skincare (from Stripe)",
      invoices: 1,
      paid: 1,
      paidLate: 0,
      unpaid: 0,
      overdue: 0,
      avgDaysLate: 0,
      lateAvgDays: null,
      firstAt: "2026-10-01T12:00:00.000Z",
      lastAt: "2026-10-01T12:00:00.000Z",
    },
  ],
};

declare global {
  interface Window {
    __scrolls: Array<{ behavior: string | null; block: string | null }>;
  }
}

async function recordScrolls(page: Page) {
  await page.addInitScript(() => {
    window.__scrolls = [];
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      const o = typeof arg === "object" && arg ? arg : {};
      window.__scrolls.push({ behavior: o.behavior ?? null, block: o.block ?? null });
      return orig.call(this, arg);
    };
  });
}
const scrolls = (page: Page) => page.evaluate(() => window.__scrolls);

async function unlock(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

test.afterEach(async () => {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset after connect-reveal.spec").toBe(200);
});

const isPrimary = (l: Locator) => expect(l).toHaveClass(/(^|\s)btn-primary(\s|$)/);
async function onePrimary(page: Page, primary: Locator) {
  await isPrimary(primary);
  await expect(page.locator("main .btn-primary")).toHaveCount(1);
}

test("reveal: a Gmail import already there at page load does not scroll or add a next link", async ({ page }) => {
  await recordScrolls(page);
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_reveal" } }));
  await page.route("**/api/connect/gmail", (r) => r.fulfill({ json: GMAIL_STATUS }));
  await page.goto("/connect");
  await expect(page.locator("#gmail-result")).toBeVisible();
  // Give the effects a beat to run after the result mounted.
  await page.waitForTimeout(500);
  expect(await scrolls(page)).toEqual([]);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByTestId("source-next")).toHaveCount(0);
  await expect(page.getByTestId("board-next")).toHaveCount(0);
  await onePrimary(page, page.getByRole("button", { name: "Add your buyers (CSV)" }));
});

test("reveal: back from Google with reduced motion scrolls once with behavior auto; board is primary", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await recordScrolls(page);
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_reveal" } }));
  await page.route("**/api/connect/gmail", (r) => r.fulfill({ json: GMAIL_STATUS }));
  await page.goto("/connect?gmail=done");
  await expect(page.locator("#gmail-result")).toBeVisible();
  await expect(page.getByTestId("board-next")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await scrolls(page)).toEqual([{ behavior: "auto", block: "nearest" }]);
  const inCard = page.getByTestId("source-next");
  await expect(inCard).toHaveCount(1);
  await expect(inCard).toHaveText("Back to the board");
  await expect(inCard).toHaveAttribute("href", "/check/chk_qa_reveal");
  await onePrimary(page, page.getByTestId("board-next"));
  // ?gmail=done is dropped so a reload starts clean (and does not scroll again).
  expect(new URL(page.url()).search).toBe("");
});

test("reveal: LinkedIn sample at 375 with default motion scrolls smoothly, once", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await recordScrolls(page);
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: null } }));
  await page.goto("/connect");
  expect(await scrolls(page)).toEqual([]);
  await page.getByTestId("linkedin-connect").getByRole("button", { name: "Use sample file" }).click();
  const result = page.getByTestId("linkedin-result");
  await expect(result).toBeVisible();
  await expect(result.getByTestId("source-next")).toBeInViewport();
  expect(await scrolls(page)).toEqual([{ behavior: "smooth", block: "nearest" }]);
  await onePrimary(page, page.getByTestId("next-step"));
});

test("primary: an old Stripe import with a board open keeps the upload as the one primary", async ({ page }) => {
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_reveal" } }));
  await page.route("**/api/connect/stripe/status", (r) => r.fulfill({ json: { configured: true, last: STRIPE_LAST } }));
  await page.goto("/connect");
  await expect(page.getByRole("heading", { name: /found in your invoices/ })).toBeVisible();
  await expect(page.getByTestId("board-next")).toHaveCount(0);
  await onePrimary(page, page.getByRole("button", { name: "Add your buyers (CSV)" }));
});

test("primary: buyers compared and a source result with a board open -> 'See it on the board' stays the one primary", async ({ page }) => {
  await unlock(page);
  await page.route("**/api/connect/active", (r) => r.fulfill({ json: { checkId: "chk_qa_reveal" } }));
  await page.goto("/connect");
  await page.getByRole("button", { name: "Use sample list" }).click();
  const board = page.getByRole("link", { name: "See it on the board" });
  await expect(board).toBeVisible();
  await page.getByTestId("linkedin-connect").getByRole("button", { name: "Use sample file" }).click();
  await expect(page.getByTestId("linkedin-result")).toBeVisible();
  await expect(page.getByTestId("board-next")).toHaveCount(0);
  await onePrimary(page, board);
});
