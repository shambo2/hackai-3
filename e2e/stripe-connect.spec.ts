/**
 * QA e2e: Stripe invoices on /connect. Stripe is never called: the server has no test key in
 * e2e (section hidden), and the "set up" states are mocked at the browser's network layer.
 * Set E2E_SCREENSHOTS=1 to save /connect at 1920 and 375 into docs/screenshots/ (gitignored).
 */
import { expect, request, test, type Page } from "@playwright/test";
import type { StripeImportResponse } from "../src/lib/api/stripe";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const SHOTS = process.env.E2E_SCREENSHOTS === "1";
const BUTTON = "Connect Stripe (test mode)";

const MOCK: StripeImportResponse = {
  importedAt: "2026-12-06T12:00:00.000Z",
  scanned: 8,
  capped: false,
  skipped: 0,
  unmatchedInvoices: 1,
  brands: [
    {
      id: "stripe_inv_br_lumen",
      type: "invoice",
      source: "stripe",
      brandId: "br_lumen",
      brandName: "Lumen Skincare",
      matchedBy: "domain",
      detail: "Invoice evidence: 3 invoices to Lumen Skincare, paid on average 41 days after due (from Stripe)",
      invoices: 3,
      paid: 3,
      paidLate: 3,
      unpaid: 0,
      overdue: 0,
      avgDaysLate: 41,
      lateAvgDays: 41,
      firstAt: "2026-08-28T12:00:00.000Z",
      lastAt: "2026-11-11T12:00:00.000Z",
    },
    {
      id: "stripe_inv_br_kettle",
      type: "invoice",
      source: "stripe",
      brandId: "br_kettle",
      brandName: "Kettle & Crumb",
      matchedBy: "domain",
      detail: "Invoice evidence: 2 invoices to Kettle & Crumb, 1 of 2 paid late, 3 days after due (from Stripe)",
      invoices: 2,
      paid: 2,
      paidLate: 1,
      unpaid: 0,
      overdue: 0,
      avgDaysLate: 2,
      lateAvgDays: 3,
      firstAt: "2026-08-28T12:00:00.000Z",
      lastAt: "2026-10-01T12:00:00.000Z",
    },
    {
      id: "stripe_inv_br_pixelpine",
      type: "invoice",
      source: "stripe",
      brandId: "br_pixelpine",
      brandName: "Pixelpine Audio",
      matchedBy: "domain",
      detail: "Invoice evidence: 1 invoice to Pixelpine Audio, none paid yet, 1 past due (from Stripe)",
      invoices: 1,
      paid: 0,
      paidLate: 0,
      unpaid: 1,
      overdue: 1,
      avgDaysLate: null,
      lateAvgDays: null,
      firstAt: "2026-08-28T12:00:00.000Z",
      lastAt: "2026-08-28T12:00:00.000Z",
    },
  ],
};

async function unlock(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

async function shoot(page: Page, name: string) {
  if (!SHOTS) return;
  for (const [w, h] of [
    [1920, 1080],
    [375, 812],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `docs/screenshots/stripe-connect-${name}-${w}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("Stripe section: hidden without a test key; mocked result and error read plainly", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await unlock(page);

  // 1. Real server: no STRIPE_SECRET_KEY in e2e -> configured false -> no section.
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const status = await api.get("/api/connect/stripe/status", { headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  expect(status.status()).toBe(200);
  const configured = ((await status.json()) as { configured: boolean }).configured;
  const unauth = await api.post("/api/connect/stripe/import", { data: {} });
  expect(unauth.status()).toBe(401);
  await api.dispose();

  const statusSeen = page.waitForResponse((r) => r.url().endsWith("/api/connect/stripe/status"));
  await page.goto("/connect");
  await statusSeen;
  await expect(page.getByRole("button", { name: "Add your buyers (CSV)" })).toBeVisible();
  if (!configured) {
    await expect(page.getByRole("button", { name: BUTTON })).toHaveCount(0);
    await shoot(page, "no-key");
  }

  // 2. Mocked: set up, then an import with three brands.
  await page.route("**/api/connect/stripe/status", (r) => r.fulfill({ json: { configured: true, last: null } }));
  await page.route("**/api/connect/stripe/import", (r) => r.fulfill({ json: MOCK }));
  await page.goto("/connect");
  const button = page.getByRole("button", { name: BUTTON });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText("3 invoices to Lumen Skincare, paid 41 days late on average.")).toBeVisible();
  await expect(page.getByText("2 invoices to Kettle & Crumb, 1 of 2 paid late, 3 days late.")).toBeVisible();
  await expect(page.getByText("1 invoice to Pixelpine Audio, 1 unpaid.")).toBeVisible();
  await expect(page.getByText("41 days late", { exact: true })).toBeVisible();
  await expect(page.getByText("1 past due")).toBeVisible();
  await expect(page.getByText("From Stripe:")).toHaveCount(0);
  const again = page.getByRole("button", { name: "Read invoices again" });
  await expect(again).toBeVisible();
  await expect(page.getByRole("heading", { name: "3 brands found in your invoices" })).toBeVisible();
  await expect(page.getByText("Read 8 invoices · 1 to other customers", { exact: true })).toBeVisible();
  expect(await page.locator("main").innerText()).not.toMatch(/@|—/);
  await shoot(page, "result");

  // 3. Mocked failure: plain words, the button stays usable.
  await page.unroute("**/api/connect/stripe/import");
  await page.route("**/api/connect/stripe/import", (r) => r.fulfill({ status: 503, json: { error: { code: "unavailable", message: "Stripe did not answer." } } }));
  await again.click();
  await expect(page.getByText("Stripe didn't answer. Check the test key and try again.")).toBeVisible();
  await expect(again).toBeEnabled();
  await shoot(page, "error");

  expect(errors).toEqual([]);
});
