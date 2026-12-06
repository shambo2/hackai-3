/**
 * /connect "Buyers from Stan" (optional store source). Presenter unlocks /admin, opens
 * /connect: the card sits after LinkedIn; "Use sample file" shows the shared-buyer result with
 * the "sample file" chip, first name + last initial only, and the next step. No email, phone
 * or full last name reaches the page; no horizontal overflow at 375. Screenshots go to
 * docs/screenshots/ (gitignored).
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
  test(`Stan sample file at ${vp.name}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await unlock(page);
    await page.goto("/connect");

    // Order in "More sources": LinkedIn, then Stan, then Instagram.
    const ids = await page.locator("[data-testid$='-connect'], [data-testid='instagram-demo']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    const li = ids.indexOf("linkedin-connect");
    expect(ids[li + 1]).toBe("stan-connect");
    expect(ids[li + 2]).toBe("instagram-demo");

    const card = page.getByTestId("stan-connect");
    await expect(card.getByRole("heading", { name: "Buyers from Stan" })).toBeVisible();
    await expect(card.getByText("Your Stan customer export. Emails are hashed.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Upload Stan export (CSV)" })).toBeVisible();
    if (vp.name === "1920") {
      // Two columns: the Stan and LinkedIn buttons line up; Instagram spans both columns.
      const liBtn = await page.getByTestId("linkedin-connect").getByRole("button", { name: "Upload LinkedIn connections" }).boundingBox();
      const stanBtn = await card.getByRole("button", { name: "Upload Stan export (CSV)" }).boundingBox();
      expect(Math.abs(liBtn!.y - stanBtn!.y)).toBeLessThanOrEqual(1);
      const ig = await page.getByTestId("instagram-demo").boundingBox();
      const liBox = await page.getByTestId("linkedin-connect").boundingBox();
      const st = await card.boundingBox();
      expect(ig && liBox && st && Math.abs(ig.x - liBox.x) <= 1 && Math.abs(ig.x + ig.width - (st.x + st.width)) <= 1).toBe(true);
    }
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-stan-empty-${vp.name}.png`), fullPage: true });

    await card.getByRole("button", { name: "Use sample file" }).click();
    const result = page.getByTestId("stan-result");
    await expect(result.getByRole("heading", { name: "You share 4 buyers with Noor H." })).toBeVisible();
    await expect(result.getByText("From the sample file: 24 buyers, 7 shared with creators in the network.")).toBeVisible();
    await expect(result.getByText("sample file", { exact: true })).toBeVisible();
    await expect(result.getByText("Tessa O.")).toBeVisible();
    await expect(result.getByText("3 buyers", { exact: true })).toBeVisible();
    await expect(result.getByTestId("source-next")).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/mail\.example|inbox\.example|416 555|Haddad|Okafor/);
    await result.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-stan-sample-${vp.name}.png`), fullPage: true });

    // A real upload says "From Stan" and has no sample chip.
    await page.locator("#stan-file").setInputFiles({ name: "customers.csv", mimeType: "text/csv", buffer: Buffer.from("Name,Email\nPat Q,pat@mail.example\n") });
    await expect(result.getByText("From Stan: 1 buyer.")).toBeVisible();
    await expect(result.getByRole("heading", { name: "Add at least 20 buyers to see who you share them with" })).toBeVisible();
    await expect(result.getByText("sample file", { exact: true })).toHaveCount(0);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
