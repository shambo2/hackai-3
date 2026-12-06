/**
 * Managers feature e2e: the presenter flips the start page to Manager, checks Starpath Talent
 * Group, the client insider answers on a 375px phone with commission as the one tap, and the
 * board shows the commission and contract. The one route never stalls (the answer is sent after
 * the e2e stall timer), the brief is written from the answers with citations, and the sample
 * Starpath pitch comes back with the fee, the long exclusive contract and the cut of self-found
 * deals Contradicted. Then the find page leads with Brightline and the
 * referral path (You, Tamsin Reid, Leah Ferreira), with Starpath's red flags as a warning.
 *
 * The insider's /a link reaches a person by message in real life; here it is read from the
 * e2e SQLite file (tokens never appear in any API body).
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, type BrowserContext, type Page, test } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_TIMERS } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const DB_FILE = path.resolve(__dirname, ".data", "e2e.db");

function watchErrors(ctx: BrowserContext, label: string, sink: string[]) {
  const attach = (page: Page) => {
    page.on("console", (m) => {
      // The unknown-manager try below is a deliberate 404; the browser logs it as a failed resource.
      if (m.type() === "error" && !/Failed to load resource: .*404/.test(m.text())) sink.push(`[${label}] ${page.url()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => sink.push(`[${label}] pageerror ${page.url()}: ${e.message}`));
  };
  ctx.pages().forEach(attach);
  ctx.on("page", attach);
}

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

async function noHorizontalScroll(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `${page.url()} overflows horizontally`).toBeLessThanOrEqual(cw);
}

test("manager check: switch, Starpath, insider answers, brief with citations, offer flags", async ({ browser }) => {
  const errors: string[] = [];
  const presenter = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  watchErrors(presenter, "presenter", errors);
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);

  const board = await presenter.newPage();
  await board.goto("/");
  // Brand is the default; the brand form is unchanged.
  await expect(board.getByRole("radio", { name: "Brand" })).toBeChecked();
  await expect(board.getByLabel("Which brand do you want to reach?")).toBeVisible();
  await expect(board.getByText("No manager yet? Find one through a referral")).toHaveCount(0);

  await board.getByText("Manager", { exact: true }).click();
  await expect(board.getByRole("radio", { name: "Manager" })).toBeChecked();
  const field = board.getByLabel("Which manager reached out to you?");
  await expect(field).toHaveAttribute("placeholder", "e.g. Starpath Talent Group");
  await expect(board.getByText("No manager yet? Find one through a referral")).toBeVisible();

  // Unknown manager: the API's 404 message shows inline under the field.
  await field.fill("Nobody Talent Co");
  await board.getByRole("button", { name: "Ask their clients" }).click();
  await expect(board.getByText(/We don't know anyone who has worked with that manager yet/)).toBeVisible();

  await field.fill("Starpath Talent Group");
  await board.getByRole("button", { name: "Ask their clients" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const createdAt = Date.now();
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
  await expect(board.getByText(/Starpath Talent Group · /)).toBeVisible();
  // Contract evidence chips use the contract label.
  await expect(board.locator('[data-evidence="contract"]').first()).toBeVisible({ timeout: 20_000 });

  // The client insider answers on a phone, after the e2e stall timer: a manager check's one
  // route waits for the client instead of stalling.
  const phone = await browser.newContext(PHONE);
  watchErrors(phone, "insider", errors);
  const a = await phone.newPage();
  await a.goto(`/a/${insiderToken(checkId)}`);
  await expect(a.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  await expect(a.getByText("What cut did Starpath Talent Group take?")).toBeVisible();
  await noHorizontalScroll(a);
  const pick = (label: string | RegExp) => a.locator("label").filter({ hasText: label }).first().click();
  await pick("30% or more");
  await a.getByText("Add details (optional)").click();
  await pick("24 months or more");
  await pick("Had to pay to leave");
  const wait = createdAt + E2E_TIMERS.DEMO_STALL_AFTER_MS + 1_000 - Date.now();
  if (wait > 0) await a.waitForTimeout(wait);
  await expect(board.getByText("didn't answer in time")).toHaveCount(0);
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByText(/^Sent\. Thanks, .+!$/)).toBeVisible();
  await expect(a.getByText(/decide whether to sign with Starpath Talent Group/)).toBeVisible();
  await noHorizontalScroll(a);

  // The board shows the commission and contract.
  const feed = board.getByRole("feed");
  await expect(feed.getByText("30% or more")).toBeVisible({ timeout: 15_000 });
  await expect(feed.getByText("24 months or more")).toBeVisible();
  await expect(feed.getByText("Had to pay to leave")).toBeVisible();

  // The brief follows the answer (DEMO_BRIEF_SETTLE_MS), with a source on every line.
  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByRole("status").filter({ hasText: /^Done$/ })).toBeVisible();
  const points = board.getByRole("list", { name: "Talking points" });
  const lines = points.getByRole("listitem");
  await expect(lines.first()).toBeVisible();
  expect(await lines.count()).toBeGreaterThanOrEqual(2);
  expect(await points.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(await lines.count());
  await expect(points).toContainText(/commission/i);
  await expect(points).toContainText(/upfront fee/i);
  await expect(board.getByText("didn't answer in time")).toHaveCount(0);

  // Offer check with the sample Starpath pitch.
  await board.getByRole("button", { name: "Paste an offer" }).click();
  await board.getByRole("button", { name: "Use the sample pitch" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toHaveValue(/Starpath Talent Group/);
  await board.getByRole("button", { name: "Check this offer" }).click();
  const claims = board.getByRole("list", { name: "Claims in the offer" });
  await expect(claims.getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
  const contradicted = claims.getByRole("listitem").filter({ hasText: "Contradicted" });
  for (const claim of [/upfront fee/i, /24-month exclusive/i, /deals you find yourself/i]) {
    const row = contradicted.filter({ hasText: claim });
    await expect(row, `${claim} is not Contradicted`).toHaveCount(1);
    await expect(row.getByRole("button", { name: /^Source / }).first()).toBeVisible();
  }

  expect(errors, errors.join("\n")).toEqual([]);
  await presenter.close();
  await phone.close();
});

test("find page leads with Brightline and the referral path", async ({ browser }) => {
  const errors: string[] = [];
  for (const viewport of [
    { width: 1920, height: 1080 },
    { width: 375, height: 812 },
  ]) {
    const ctx = await browser.newContext({ viewport });
    watchErrors(ctx, `find ${viewport.width}`, errors);
    const page = await ctx.newPage();
    await page.goto("/managers");
    const pick = page.locator("section", { has: page.locator("#pick-h") });
    await expect(page.locator("#pick-h")).toHaveText("Brightline Creator Management", { timeout: 20_000 });
    await expect(pick.getByText("Would sign again")).toBeVisible();
    await expect(pick.getByText(/signed at .+ followers/)).toBeVisible();
    const chain = page.getByRole("list", { name: "Referral path" });
    await expect(chain).toContainText("You");
    await expect(chain).toContainText("Tamsin Reid");
    await expect(chain).toContainText("Leah Ferreira");
    await expect(page.getByText("Ask Tamsin Reid to introduce you to Leah Ferreira.")).toBeVisible();
    // DEMO_MODE serves the drafted referral message (cached AI step) with a copy button.
    await expect(page.getByLabel("Referral message")).toBeVisible();
    await expect(page.getByRole("button", { name: "Copy the message" })).toBeVisible();
    // Citations open their source card.
    await pick.getByRole("button", { name: /^Source 4:/ }).first().click();
    await expect(page.getByText("Contract with Brightline Creator Management").first()).toBeVisible();
    await page.keyboard.press("Escape");
    // Starpath's red flags show as a warning.
    const star = page.locator('[data-manager="br_mgr_starpath"]');
    await expect(star.getByText("Clients reported problems")).toBeVisible();
    await expect(star.getByText("Charged an upfront fee")).toBeVisible();
    await noHorizontalScroll(page);
    await ctx.close();
  }
  expect(errors, errors.join("\n")).toEqual([]);
});
