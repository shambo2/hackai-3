/**
 * /connect LinkedIn connections + Instagram (demo data) card. Presenter unlocks /admin, opens
 * /connect: the Instagram card shows the seeded post counts with its demo label; "Use sample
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
    await expect(ig.getByText("Shows sample posts, not a live account.")).toBeVisible();
    await expect(ig.getByText("6 posts in the network tag a brand. 2 marked as paid, 2 gifted.")).toBeVisible();
    // The demo's brand leads the list.
    await expect(ig.getByRole("listitem")).toHaveText([/^Lumen Skincare/, /^Kettle & Crumb/, /^Ironleaf Athletics/]);

    const li = page.getByTestId("linkedin-connect");
    await expect(li.getByRole("button", { name: "Upload LinkedIn connections" })).toBeVisible();
    await li.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-linkedin-empty-${vp.name}.png`), fullPage: true });

    await li.getByRole("button", { name: "Use sample file" }).click();
    const result = page.getByTestId("linkedin-result");
    await expect(result.getByText("You know 3 people at brands in the network")).toBeVisible();
    await expect(result.getByText("From the sample file: 24 connections at 17 companies.")).toBeVisible();
    await expect(result.getByText("Dana K., Brand Manager")).toBeVisible();
    // Lumen (the demo's brand) first, then its agency, then the rest.
    await expect(result.getByRole("listitem")).toHaveText([/^Lumen Skincare/, /^Glow Agency/, /^Kettle & Crumb/]);
    await expect(result.getByText("Most common title words: Manager (9), Marketing (3), Partnerships (3)")).toBeVisible();
    // Both boxes read in one frame: the result scrolls into view smoothly, so two separate reads
    // can land at different scroll positions.
    await expect(result.getByText("sample file", { exact: true })).toBeVisible();
    const [head, chip] = await result.evaluate((el) => {
      const box = (n: Element | null | undefined) => {
        const r = n?.getBoundingClientRect();
        return r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
      };
      const chipEl = [...el.querySelectorAll("*")].find((n) => n.children.length === 0 && n.textContent?.trim() === "sample file");
      return [box(el.querySelector("h2, h3, h4, [role=heading]")), box(chipEl?.closest("span, div") ?? chipEl)];
    });
    if (vp.name === "1920") {
      // Projector: the chip sits beside the headline, not under it.
      expect(head && chip && chip.x >= head.x + head.width && chip.y < head.y + head.height).toBe(true);
    } else {
      // Phone: the chip wraps under the headline so the headline keeps its width.
      expect(head && chip && chip.y >= head.y + head.height).toBe(true);
    }
    // The result carries its own next step, so it is in view with the result.
    await expect(result.getByTestId("source-next")).toBeVisible();
    await expect(page.getByTestId("next-step")).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/linkedin\.example|mail\.example|Kowalczyk|Ramsay|Solberg/);
    await result.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOTS, `connect-linkedin-sample-${vp.name}.png`), fullPage: true });

    // A real-looking upload with a very long position (one 60-char word plus a long title).
    const long =
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On\n" +
      `Pat,Quell,,,Lumen Skincare Inc.,"${"Partnerships".repeat(5)} and Senior Manager of Creator Programs for North America EMEA",01 Oct 2026\n`;
    await page.locator("#linkedin-file").setInputFiles({ name: "Connections.csv", mimeType: "text/csv", buffer: Buffer.from(long) });
    await expect(result.getByText("From LinkedIn: 1 connection at 1 company.")).toBeVisible();
    await expect(result.getByText("sample file")).toHaveCount(0);
    await result.scrollIntoViewIfNeeded();
    const card = await result.boundingBox();
    const line = await result.getByText(/^Pat Q\./).boundingBox();
    expect(card && line && line.x + line.width <= card.x + card.width).toBe(true);
    await page.screenshot({ path: path.join(SHOTS, `connect-linkedin-long-${vp.name}.png`), fullPage: true });

    // No horizontal overflow on the phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
