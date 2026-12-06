/**
 * QA e2e (PR #33): /connect skips presenter-only calls while locked, so the console stays clean,
 * and the cards still load once the presenter session is unlocked.
 * - locked: 0 console errors, 0 responses >= 400, none of the presenter-only routes requested
 * - unlocked (full reload): active check, Gmail status, Instagram, Stripe status all answer 200
 * - unlocked in the same page session (client nav /connect -> /admin -> back): cards load,
 *   i.e. the cached "locked" answer is not reused after unlocking
 */
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET } from "./env";

const PRESENTER_ONLY = ["/api/connect/active", "/api/connect/gmail", "/api/connect/instagram", "/api/connect/stripe/status"];
const isPresenterOnly = (url: string) => PRESENTER_ONLY.some((p) => new URL(url).pathname === p);

function watch(page: Page) {
  const errors: string[] = [];
  const bad: string[] = [];
  const presenter: { url: string; status: number }[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("response", (r) => {
    if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
    if (isPresenterOnly(r.url())) presenter.push({ url: new URL(r.url()).pathname, status: r.status() });
  });
  return { errors, bad, presenter };
}

async function unlock(page: Page) {
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

test("locked /connect: no console errors, no failed or presenter-only requests", async ({ page }) => {
  const w = watch(page);
  await page.goto("/connect");
  await expect(page.getByTestId("instagram-demo").getByRole("link", { name: "Unlock in /admin" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(w.errors).toEqual([]);
  expect(w.bad).toEqual([]);
  expect(w.presenter).toEqual([]);
});

test("after unlocking (reload), Gmail/Instagram/Stripe/active calls go out and answer 200", async ({ page }) => {
  await page.goto("/admin");
  await unlock(page);
  const w = watch(page);
  await page.goto("/connect");
  await expect(page.getByTestId("instagram-result")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const paths = w.presenter.map((p) => p.url).sort();
  expect(paths).toEqual([...PRESENTER_ONLY].sort());
  expect(w.presenter.every((p) => p.status === 200)).toBe(true);
  expect(w.errors).toEqual([]);
  expect(w.bad).toEqual([]);
});

test("unlocking in the same page session: back on /connect the cards load (cache not stuck on locked)", async ({ page }) => {
  await page.goto("/connect");
  const link = page.getByTestId("instagram-demo").getByRole("link", { name: "Unlock in /admin" });
  await expect(link).toBeVisible();
  // Client-side navigation keeps the JS module state (the presenter cache) alive.
  await page.evaluate(() => ((window as unknown as { __qaMarker: number }).__qaMarker = 1));
  await link.click();
  await expect(page).toHaveURL(/\/admin$/);
  await unlock(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/connect$/);
  // Same document: proves this was not a full reload.
  expect(await page.evaluate(() => (window as unknown as { __qaMarker?: number }).__qaMarker)).toBe(1);
  await expect(page.getByTestId("instagram-result")).toBeVisible();
});
