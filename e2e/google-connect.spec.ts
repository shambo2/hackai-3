/**
 * F13 Connect Gmail and Calendar on /connect (production server; GOOGLE_* env removed in
 * playwright.config.ts, so no Google call is ever made).
 *
 * 1. Not set up: the real status says configured:false and there is no Google button.
 * 2. Back from Google with ?gmail=error (status mocked as configured): the error shows, the
 *    query is dropped from the URL, and no address is on the page.
 * The StrictMode (next dev) side of 2 is covered by takeGmailOutcome's unit test.
 */
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_SECRET } from "./env";

async function unlock(page: import("@playwright/test").Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

test("Google connect: hidden when not set up; ?gmail=error shows the error once", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await unlock(page);

  const status = await page.request.get("/api/connect/gmail");
  expect(status.status()).toBe(200);
  expect(await status.json()).toEqual({ configured: false, lastImport: null, calendarImport: null });
  await page.goto("/connect");
  await expect(page.getByRole("button", { name: "Add your buyers (CSV)" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Gmail and Calendar/ })).toHaveCount(0);

  await page.route("**/api/connect/gmail", (route) => route.fulfill({ json: { configured: true, lastImport: null, calendarImport: null } }));
  await page.goto("/connect?gmail=error");
  await expect(page.getByText("Couldn't read your Google account")).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect Gmail and Calendar" })).toHaveAttribute("href", "/api/connect/gmail/start");
  await expect(page).toHaveURL(/\/connect$/);
  expect(await page.locator("main").innerText()).not.toContain("@");
  expect(errors).toEqual([]);
});
