/**
 * /connect LinkedIn connections + Instagram (demo data) card. Presenter unlocks /admin, opens
 * /connect: the Instagram card shows the seeded post counts with its demo label; "Try a sample
 * file" lists the 3 people at network brands with first name + last initial only. No URL,
 * email or full last name appears. Saves screenshots to docs/screenshots/ (gitignored).
 */
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET } from "./env";

const SHOTS = path.resolve(__dirname, "..", "docs", "screenshots");

async function unlock(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByLabel("Admin secret")).toHaveCount(0);
}

for (const vp of [
  { name: "1920", width: 1920, height: 1080 },
  { name: "375", width: 375, height: 812 },
]) {
  test(`LinkedIn sample and Instagram demo card at ${vp.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await unlock(page);
    await page.goto("/connect");

    const ig = page.getByTestId("instagram-demo");
    await expect(ig.getByText("demo data")).toBeVisible();
    await expect(ig.getByText("Live Instagram connect is coming next.")).toBeVisible();
    await expect(ig.getByText("6 posts in the network tag a brand. 2 marked as paid, 2 gifted.")).toBeVisible();

    const li = page.getByTestId("linkedin-connect");
    await expect(li.getByRole("button", { name: "Upload LinkedIn connections" })).toBeVisible();
    await li.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-linkedin-empty-${vp.name}.png`), fullPage: true });

    await li.getByRole("button", { name: "Try a sample file" }).click();
    const result = page.getByTestId("linkedin-result");
    await expect(result.getByText("You know 3 people at brands in the network")).toBeVisible();
    await expect(result.getByText("From LinkedIn: 24 connections at 17 companies.")).toBeVisible();
    await expect(result.getByText("Dana K., Brand Manager")).toBeVisible();
    await expect(result.getByText("Most common title words: Manager (9), Marketing (3), Partnerships (3)")).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/linkedin\.example|mail\.example|Kowalczyk|Ramsay|Okafor/);
    await result.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-linkedin-sample-${vp.name}.png`), fullPage: true });

    // No horizontal overflow on the phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
