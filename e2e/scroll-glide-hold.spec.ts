/**
 * QA e2e: useScrollGlide's focus hold must never leave the board's news column stuck.
 *
 * While the offer textarea has focus, a jump above it is absorbed and the glide back to the top
 * waits for focus to leave the column. Whatever way focus leaves (a click outside the column, or a
 * click on a button inside it such as Cancel), the new item at the top must end up in view and the
 * temporary spacer must go.
 *
 * The "jump" is a plain block put first in the news column; the board re-renders every second
 * (useNow), which is when the hook measures. Manager check (one route, no stall) for speed.
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, type Page, test } from "@playwright/test";
import { E2E_ADMIN_SECRET } from "./env";

const DB_FILE = path.resolve(__dirname, ".data", "e2e.db");
const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const JUMP_PX = 240;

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

/** Puts a JUMP_PX block first in the news column (the scroller holding the offer textarea). */
async function jumpAbove(board: Page) {
  await board.evaluate((h) => {
    const ta = document.querySelector("#offer-text")!;
    let col: HTMLElement | null = ta.parentElement;
    while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
    if (!col) throw new Error("no scrolling news column");
    col.setAttribute("data-qa-col", "");
    const d = document.createElement("div");
    d.id = "qa-jump";
    d.style.cssText = `flex:none;height:${h}px;background:transparent`;
    col.insertBefore(d, col.firstChild);
  }, JUMP_PX);
}

const colState = (board: Page) =>
  board.evaluate(() => {
    const col = document.querySelector<HTMLElement>("[data-qa-col]")!;
    const j = document.getElementById("qa-jump")!.getBoundingClientRect();
    const c = col.getBoundingClientRect();
    return {
      scrollTop: col.scrollTop,
      jumpInView: j.bottom > c.top + 1 && j.top >= c.top - 1,
      spacer: Array.from(col.children).some((el) => el.getAttribute("aria-hidden") === "true" && (el as HTMLElement).style.pointerEvents === "none"),
    };
  });

async function boardWithBrief(browser: import("@playwright/test").Browser) {
  const presenter = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  const board = await presenter.newPage();
  await board.goto("/");
  await board.getByText("Manager", { exact: true }).click();
  await board.getByLabel("Which manager reached out to you?").fill("Starpath Talent Group");
  await board.getByRole("button", { name: "Ask their clients" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);

  const phone = await browser.newContext(PHONE);
  const a = await phone.newPage();
  await a.goto(`/a/${insiderToken(checkId)}`);
  await a.locator("label").filter({ hasText: "30% or more" }).first().click();
  await a.getByRole("button", { name: "Send" }).click();
  await expect(a.getByText(/^Sent\. Thanks, .+!$/)).toBeVisible();
  await phone.close();

  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByRole("status").filter({ hasText: /^Done$/ })).toBeVisible();
  await board.getByRole("button", { name: "Paste an offer" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toBeFocused();
  return { presenter, board };
}

/** Jump while typing: absorbed and held (the new block sits above the view, the textarea stays put). */
async function jumpWhileTyping(board: Page) {
  const before = await board.getByLabel("Paste the offer you got").boundingBox();
  await jumpAbove(board);
  await expect.poll(async () => (await colState(board)).scrollTop, { timeout: 5_000 }).toBeGreaterThanOrEqual(JUMP_PX - 2);
  await board.waitForTimeout(2_000); // held: no glide while the field has focus
  const held = await colState(board);
  expect(held.jumpInView, "glide ran while the textarea had focus").toBe(false);
  const after = await board.getByLabel("Paste the offer you got").boundingBox();
  expect(Math.abs(after!.y - before!.y), "textarea moved while held").toBeLessThanOrEqual(2);
}

test("focus hold: clicking outside the column releases the glide", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await jumpWhileTyping(board);
  await board.locator("header").first().click({ position: { x: 5, y: 5 } });
  await expect.poll(async () => colState(board), { timeout: 5_000 }).toMatchObject({ scrollTop: 0, jumpInView: true, spacer: false });
  await presenter.close();
});

test("focus hold: Cancel (a button inside the column) still brings the new item into view", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await jumpWhileTyping(board);
  await board.getByRole("button", { name: "Cancel" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toHaveCount(0);
  await expect
    .poll(async () => colState(board), { timeout: 5_000, message: "news column stuck scrolled down after Cancel" })
    .toMatchObject({ scrollTop: 0, jumpInView: true, spacer: false });
  await presenter.close();
});

test("focus hold: 'Use the sample offer' then clicking away still brings the new item into view", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await jumpWhileTyping(board);
  await board.getByRole("button", { name: "Use the sample offer" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toHaveValue(/Starpath/);
  await board.locator("header").first().click({ position: { x: 5, y: 5 } });
  await expect
    .poll(async () => colState(board), { timeout: 5_000, message: "news column stuck after sample offer + click away" })
    .toMatchObject({ scrollTop: 0, jumpInView: true, spacer: false });
  await presenter.close();
});
