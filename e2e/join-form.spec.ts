/**
 * QA e2e: /join form behaviour after the uncontrolled-name fix (fix/join-name-race).
 * Blank name keeps the seat name, a taken name shows the server's 400 message and the form
 * recovers, Enter submits, a double tap posts once, and the busy state is announced.
 * Each test starts and ends with a demo reset.
 */
import { expect, request, test, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;

async function resetDemo() {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset").toBe(200);
}

test.beforeEach(resetDemo);
test.afterEach(resetDemo);

const savedName = (p: Page, slot: "A" | "B") =>
  p.evaluate((s) => (JSON.parse(localStorage.getItem(`join:${s}`) ?? "{}") as { name?: string }).name, slot);

test("blank name keeps the seat name Judge A", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const p = await ctx.newPage();
  await p.goto("/join?slot=a");
  const btn = p.getByRole("button", { name: "I'm in" });
  await expect(btn).toBeEnabled();
  await btn.click();
  await p.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  expect(await savedName(p, "A")).toBe("Judge A");
  await ctx.close();
});

test("someone else's name: 400 message shown, typed text kept, button back on, retry works", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const p = await ctx.newPage();
  await p.goto("/join?slot=a");
  const field = p.getByLabel("Your first name (optional)");
  const btn = p.getByRole("button", { name: "I'm in" });
  await expect(btn).toBeEnabled();
  await field.fill("Judge B");
  const res = p.waitForResponse((r) => r.url().endsWith("/api/join") && r.request().method() === "POST");
  await btn.click();
  expect((await res).status()).toBe(400);
  // 327b548 shows the server message in the inline ErrorState; the follow-up moves a name
  // clash under the field. Either way the judge sees why and stays on /join.
  await expect(p.getByText(/Please use a different name\.|That name is taken\. Try another, or leave it blank\./).first()).toBeVisible();
  await expect(btn).toBeEnabled();
  await expect(btn).not.toHaveAttribute("aria-busy", "true");
  await expect(field).toBeEnabled();
  await expect(field).toHaveValue("Judge B");
  expect(new URL(p.url()).pathname).toBe("/join");

  await field.fill("Priya");
  await btn.click();
  await p.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  expect(await savedName(p, "A")).toBe("Priya");
  await ctx.close();
});

test("Enter in the name field submits (slot B, name kept)", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const p = await ctx.newPage();
  await p.goto("/join?slot=b");
  await expect(p.getByRole("button", { name: "I'm in" })).toBeEnabled();
  const field = p.getByLabel("Your first name (optional)");
  await field.fill("  Marcus  ");
  await field.press("Enter");
  await p.waitForURL(/\/a\/[A-Za-z0-9_-]{22,64}$/);
  expect(await savedName(p, "B")).toBe("Marcus");
  await ctx.close();
});

test("double tap posts once; busy state is announced and locks the field", async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const p = await ctx.newPage();
  let posts = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await p.route("**/api/join", async (route) => {
    if (route.request().method() === "POST") {
      posts += 1;
      await gate;
    }
    await route.continue();
  });
  await p.goto("/join?slot=a");
  const field = p.getByLabel("Your first name (optional)");
  const btn = p.getByRole("button", { name: "I'm in" });
  await expect(btn).toBeEnabled();
  await field.fill("Priya");
  await btn.tap();
  // Busy: label swaps, aria-busy set, button and field off.
  const busy = p.getByRole("button", { name: "Joining…" });
  await expect(busy).toBeVisible();
  await expect(busy).toHaveAttribute("aria-busy", "true");
  await expect(busy).toBeDisabled();
  await expect(field).toBeDisabled();
  await busy.tap({ force: true });
  await busy.tap({ force: true });
  release();
  await p.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  expect(posts, "POST /api/join count").toBe(1);
  expect(await savedName(p, "A")).toBe("Priya");
  await ctx.close();
});
