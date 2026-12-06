/**
 * QA e2e: judges who type their own names at /join (not "Judge A"/"Judge B") still get the
 * whole demo, with their names restored in every LLM output (src/lib/llm/aliases.ts masks
 * names before the cache key/fixture and restores them after) and kept live on the board
 * (person.renamed). Runs in DEMO_MODE, so this is the fixture path: draftIntro and
 * synthesizeBrief templates filled with the masked tokens.
 *
 * Two orders, same expectations:
 *  - runbook: judges join first (B as "Marcus Lee", A as "Priya Shah"), then the check starts;
 *  - late join: the check starts first, then the judges join (re-scan after a tunnel restart).
 * /f greets "Hi Priya," and asks to forward to Marcus; Marcus answers; the brief arrives on the
 * board and /brief/[id]; no "Judge A"/"Judge B" token on the board, /brief or /api/brief.
 * Each test starts and ends with a demo reset.
 */
import { expect, request, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL, E2E_TIMERS } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const A_NAME = "Priya Shah";
const B_NAME = "Marcus Lee";
/** Alias tokens and bare first words that must never reach the screen once names are set. */
const TOKEN_RE = /\bJudge(?: [AB])?\b/;

function watchErrors(ctx: BrowserContext, label: string, sink: string[]) {
  const attach = (page: Page) => {
    page.on("console", (m) => {
      if (m.type() === "error") sink.push(`[${label}] console.error ${page.url()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => sink.push(`[${label}] pageerror ${page.url()}: ${e.message}`));
  };
  ctx.pages().forEach(attach);
  ctx.on("page", attach);
}

async function resetDemo() {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset").toBe(200);
}

test.beforeEach(resetDemo);
test.afterEach(resetDemo);

type Order = "judges-first" | "check-first";

async function namedJudgesFlow(browser: Browser, order: Order) {
  const errors: string[] = [];

  // ---------------------------------------------------------------- presenter: unlock
  const presenter = await browser.newContext();
  watchErrors(presenter, "presenter", errors);
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);

  const board = await presenter.newPage();
  let checkId = "";
  const startCheck = async () => {
    await board.goto("/");
    await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
    await board.getByRole("button", { name: "Find insiders" }).click();
    await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
    checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
    await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  };

  if (order === "check-first") {
    await startCheck();
    // Before anyone joins, the board uses the default seat names.
    await expect(board.getByText(/\bJudge A\b/).first()).toBeAttached();
  }

  // ---------------------------------------------------------------- judges join: Marcus Lee as B, Priya Shah as A
  const judgeB = await browser.newContext(PHONE);
  watchErrors(judgeB, "judgeB", errors);
  const b = await judgeB.newPage();
  await b.goto("/join?slot=b");
  await b.getByLabel("Your first name (optional)").fill(B_NAME);
  await b.getByRole("button", { name: "I'm in" }).click();
  await b.waitForURL(/\/a\/[A-Za-z0-9_-]{22,64}$/);

  const judgeA = await browser.newContext(PHONE);
  watchErrors(judgeA, "judgeA", errors);
  const a = await judgeA.newPage();
  await a.goto("/join?slot=a");
  await a.getByLabel("Your first name (optional)").fill(A_NAME);
  await a.getByRole("button", { name: "I'm in" }).click();
  await a.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);

  if (order === "judges-first") await startCheck();

  // Live rename on the open board (check-first): the default seat names go without a reload.
  await expect.poll(() => board.evaluate(() => document.body.innerText), { timeout: 15_000, message: "board still shows a Judge token" }).not.toMatch(TOKEN_RE);

  // ---------------------------------------------------------------- /f: intro greets Priya, forward to Marcus
  const forward = a.getByRole("button", { name: `Forward to ${B_NAME}` });
  await expect(forward).toBeVisible({ timeout: 30_000 });
  await a.getByText("See the message they get").click();
  const fToken = new URL(a.url()).pathname.split("/").pop()!;
  const fJson = (await (await a.request.get(`/api/f/${fToken}`)).json()) as { intro: { subject: string; body: string } };
  const intro = fJson.intro;
  expect(intro.body, "intro greeting").toMatch(/^Hi Priya,/);
  expect(intro.body, "intro names the insider").toContain("Marcus");
  expect(intro.body, "intro asks Priya to forward to Priya").not.toMatch(/forward this to Priya/);
  expect(`${intro.subject}\n${intro.body}`, "alias token left in the intro").not.toMatch(TOKEN_RE);
  await expect(a.getByText(/^Hi Priya,.*forward this to Marcus/)).toBeVisible();
  expect(await a.evaluate(() => document.body.innerText), "alias token on /f").not.toMatch(TOKEN_RE);

  await forward.click();
  await expect(a.getByText(`Sent to ${B_NAME}. Thanks!`)).toBeVisible();

  // ---------------------------------------------------------------- Marcus answers on /a
  await b.reload();
  await expect(b.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  expect(await b.evaluate(() => document.body.innerText), "alias token on /a").not.toMatch(TOKEN_RE);
  const pick = (label: string | RegExp) => b.locator("label").filter({ hasText: label }).first().click();
  await pick("$1,500-$2,000");
  await b.getByText("Add details (optional)").click();
  await pick("Dana, brand partnerships");
  await pick("46-75 days (net-60)");
  await pick(/^Yes$/);
  await pick("None");
  await b.getByRole("button", { name: "Send" }).click();
  await expect(b.getByText(/^Sent\. Thanks, Marcus( Lee)?!$/)).toBeVisible();

  // ---------------------------------------------------------------- the brief arrives, names restored
  const news = board.getByRole("feed", { name: "Answers and updates, newest first" });
  const marcusRow = news.getByRole("article").filter({ hasText: B_NAME }).filter({ hasText: `answered via ${A_NAME}` });
  await expect(marcusRow.first()).toBeVisible({ timeout: 20_000 });
  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible({
    timeout: E2E_TIMERS.DEMO_LATE_ANSWER_AFTER_MS + 30_000,
  });
  const points = board.getByRole("list", { name: "Talking points" });
  await expect(points.getByRole("listitem").first()).toBeVisible();
  expect(await points.getByRole("listitem").count()).toBeGreaterThanOrEqual(2);
  expect(await points.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(2);
  // Marcus's answer is in the brief (his rate and invoice).
  await expect(points).toContainText("$1,800");
  await expect(board.getByText(`Intro request through ${A_NAME}`).first()).toBeAttached();

  // Soft checks: report every place a token survives, not just the first.
  expect.soft(await board.evaluate(() => document.body.innerText), "alias token on the board").not.toMatch(TOKEN_RE);

  const share = await presenter.newPage();
  await share.goto(`/brief/${encodeURIComponent(checkId)}`);
  const sharePoints = share.getByRole("list", { name: "Talking points" });
  await expect(sharePoints.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
  await expect.soft(share.getByRole("heading", { name: `Intro request through ${A_NAME}` })).toBeVisible();
  await expect.soft(share.getByText(`To reach ${B_NAME}.`)).toBeVisible();
  expect.soft(await share.evaluate(() => document.body.innerText), "alias token on /brief").not.toMatch(TOKEN_RE);

  const res = await presenter.request.get(`/api/brief/${encodeURIComponent(checkId)}`);
  expect(res.status()).toBe(200);
  const brief = (await res.json()) as { intro: { mutualName: string; insiderName: string; subject: string; body: string } | null };
  expect.soft(brief.intro?.mutualName, "/api/brief intro.mutualName").toBe(A_NAME);
  expect.soft(brief.intro?.insiderName, "/api/brief intro.insiderName").toBe(B_NAME);
  expect.soft(brief.intro?.body ?? "", "/api/brief intro greeting").toMatch(/^Hi Priya,/);
  expect.soft(JSON.stringify(brief), "alias token in /api/brief").not.toMatch(TOKEN_RE);

  await Promise.all([judgeA.close(), judgeB.close()]);
  await presenter.close();
  expect(errors, errors.join("\n")).toEqual([]);
}

test("named judges, runbook order (join, then check): Hi Priya, Marcus answers, no Judge tokens", async ({ browser }) => {
  await namedJudgesFlow(browser, "judges-first");
});

test("named judges, late join (check, then join): names go live, Hi Priya, no Judge tokens", async ({ browser }) => {
  await namedJudgesFlow(browser, "check-first");
});

/**
 * A fast judge on a slow tunnel types the name into the server-rendered input before React
 * hydrates. The JS chunks are held back until the name is typed, so this is deterministic:
 * the name must survive hydration and reach the board (it used to fall back to "Judge A").
 */
test("name typed before hydration is kept: board shows Priya Shah, not Judge A", async ({ browser }) => {
  const errors: string[] = [];
  const judgeA = await browser.newContext(PHONE);
  watchErrors(judgeA, "judgeA", errors);
  const a = await judgeA.newPage();

  let release!: () => void;
  const jsGate = new Promise<void>((r) => (release = r));
  // Hold only the JS: React waits for stylesheets before it reveals the streamed form.
  await a.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, async (route) => {
    await jsGate;
    await route.continue();
  });

  // No waiting for load or hydration: type as soon as the field is in the HTML.
  await a.goto("/join?slot=a", { waitUntil: "commit" });
  const field = a.getByLabel("Your first name (optional)");
  // Type only once a person could: React streams the form into a hidden div and reveals it a
  // frame (up to ~300 ms) later. pressSequentially doesn't wait for visibility, so typing
  // into the hidden copy sent the keys to <body> and the name was blank (the old flake).
  await expect(field).toBeVisible();
  await expect(field).toBeEditable();
  await field.pressSequentially(A_NAME);
  // The text is in the server-rendered field before any JS has run.
  await expect(field).toHaveValue(A_NAME);
  // Still server HTML: the join button can't submit yet (a native submit would drop ?slot).
  // It shows the loading look at full strength, not a dimmed dead button.
  const loadingBtn = a.getByRole("button", { name: "Loading…" });
  await expect(loadingBtn).toBeDisabled();
  await expect(loadingBtn).toHaveAttribute("aria-busy", "true");
  expect(Number(await loadingBtn.evaluate((el) => getComputedStyle(el).opacity)), "pre-hydration button opacity").toBeGreaterThanOrEqual(0.7);
  await expect(a.getByRole("button", { name: "I'm in" })).toHaveCount(0);

  release();
  // Clicking waits for the button to turn on, i.e. for hydration.
  await a.getByRole("button", { name: "I'm in" }).click();
  await a.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  const saved = await a.evaluate(() => JSON.parse(localStorage.getItem("join:A") ?? "{}") as { name?: string });
  expect(saved.name, "name the server stored for seat A").toBe(A_NAME);

  // Judge B tries the same name: the clash shows under the field, which gets focus back.
  // (No error watcher here: the browser logs the expected 400.)
  const judgeB = await browser.newContext(PHONE);
  const b = await judgeB.newPage();
  await b.goto("/join?slot=b");
  const bField = b.getByLabel("Your first name (optional)");
  await bField.fill(A_NAME);
  await b.getByRole("button", { name: "I'm in" }).click();
  await expect(b.getByText("That name is taken. Try another, or leave it blank.")).toBeVisible();
  await expect(bField).toHaveAttribute("aria-invalid", "true");
  await expect(bField).toBeFocused();
  await expect(b.getByText("Couldn't join")).toHaveCount(0);
  await expect(b).toHaveURL(/\/join\?slot=b$/);
  await judgeB.close();

  const presenter = await browser.newContext();
  watchErrors(presenter, "presenter", errors);
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  const board = await presenter.newPage();
  await board.goto("/");
  await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
  await board.getByRole("button", { name: "Find insiders" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByText(A_NAME).first()).toBeAttached({ timeout: 15_000 });
  await expect.poll(() => board.evaluate(() => document.body.innerText), { timeout: 15_000 }).not.toMatch(/\bJudge A\b/);

  await Promise.all([judgeA.close(), presenter.close()]);
  expect(errors, errors.join("\n")).toEqual([]);
});
