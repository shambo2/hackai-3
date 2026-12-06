/**
 * QA e2e: the board's news column always glides back to the top when news lands above, even while
 * the offer form is open and its textarea has focus (no focus hold: main's useScrollGlide contract).
 * The click flake is handled elsewhere (no blur on btn-primary, OfferBox scrolls in one step).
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

/** Marks the news column (the scroller holding the offer textarea) so later jumps can find it. */
async function markColumn(board: Page) {
  await board.evaluate(() => {
    const ta = document.querySelector("#offer-text")!;
    let col: HTMLElement | null = ta.parentElement;
    while (col && !/(auto|scroll)/.test(getComputedStyle(col).overflowY)) col = col.parentElement;
    if (!col) throw new Error("no scrolling news column");
    col.setAttribute("data-qa-col", "");
  });
}

/** Puts a JUMP_PX block first in the news column. */
async function jumpAbove(board: Page) {
  await board.evaluate((h) => {
    const col = document.querySelector<HTMLElement>("[data-qa-col]")!;
    document.getElementById("qa-jump")?.remove();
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

async function expectInView(board: Page, message: string) {
  await expect.poll(async () => colState(board), { timeout: 5_000, message }).toMatchObject({ scrollTop: 0, jumpInView: true, spacer: false });
}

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
  await markColumn(board);
  return { presenter, board };
}

test("offer form open and focused: a new item at the top glides into view", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await jumpAbove(board);
  await expectInView(board, "news column stuck while the offer textarea had focus");
  await presenter.close();
});

test("after Cancel: a new item at the top glides into view", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await board.getByRole("button", { name: "Cancel" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toHaveCount(0);
  await jumpAbove(board);
  await expectInView(board, "news column stuck after Cancel");
  await presenter.close();
});

test("after 'Use the sample offer': a new item at the top glides into view", async ({ browser }) => {
  const { presenter, board } = await boardWithBrief(browser);
  await board.getByRole("button", { name: "Use the sample offer" }).click();
  await expect(board.getByLabel("Paste the offer you got")).toHaveValue(/Starpath/);
  await jumpAbove(board);
  await expectInView(board, "news column stuck after the sample offer");
  await board.locator("header").first().click({ position: { x: 5, y: 5 } });
  await jumpAbove(board);
  await expectInView(board, "news column stuck after the sample offer and a click away");
  await presenter.close();
});
