/**
 * QA e2e (fix/design-polish): the phone-page design pass at 375px, checked in a real browser.
 * - Primary button: clear glass, orange text, 1.5px orange inset edge (2px under a sticky hover), per theme
 *   (light ink #b83c0a, dark ink #ffa86b); reduced transparency swaps to the solid fill.
 * - /a answers: options sit in one grouped card (rounded, clipped), every row >= 56px tall,
 *   an inset hairline above every row but the first.
 * - Success state: the badge pops once (finite animation, no loop) right after the tap, not when the
 *   done link reopens; reduced motion: no animation.
 * - Primary has no backdrop blur of its own (the tray under it blurs).
 * - A long unbroken option label (email-like) wraps inside the grouped card at 375px, light and dark.
 * - No horizontal scroll, no console errors.
 * Each test starts and ends with a demo reset.
 */
import { expect, request, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;

const LIGHT_INK = "rgb(184, 60, 10)"; // #b83c0a
const DARK_INK = "rgb(255, 168, 107)"; // #ffa86b

async function resetDemo() {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset").toBe(200);
}

test.beforeEach(resetDemo);
test.afterEach(resetDemo);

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

async function noHorizontalScroll(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `${page.url()} overflows horizontally at 375px`).toBeLessThanOrEqual(cw);
}

async function buttonLook(btn: Locator) {
  // A tap leaves the pointer where it was; the next page's tray button can sit under it. Move it
  // off so the resting look is measured, not :hover.
  await btn.page().mouse.move(2, 2);
  return btn.evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.color, bg: s.backgroundColor, shadow: s.boxShadow, backdrop: s.backdropFilter || (s as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter || "" };
  });
}

/** Alpha of an rgb()/rgba() computed colour (1 when opaque). */
function alphaOf(c: string): number {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return 1;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  return parts.length === 4 ? Number(parts[3]) : 1;
}

/** Success badge: the aria-hidden circle before the h1 in the status card. */
const badge = (p: Page) => p.getByRole("status").filter({ hasText: /Thanks/ }).locator("span[aria-hidden]").first();

async function startCheck(browser: import("@playwright/test").Browser, errors: string[]) {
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
  return presenter;
}

test("phone design: /f light (glass primary, pop once) and /a dark (grouped list, solid fallback, reduced motion)", async ({ browser }) => {
  const errors: string[] = [];
  const presenter = await startCheck(browser, errors);

  // ---------------------------------------------------------------- Judge A, light: /join then /f
  const judgeA = await browser.newContext({ ...PHONE, colorScheme: "light" });
  watchErrors(judgeA, "judgeA", errors);
  const a = await judgeA.newPage();
  await a.goto("/join?slot=a");
  const imIn = a.getByRole("button", { name: "I'm in" });
  await expect(imIn).toBeEnabled();
  {
    const look = await buttonLook(imIn);
    expect(look.color, "/join primary ink (light)").toBe(LIGHT_INK);
    expect(alphaOf(look.bg), "/join primary is clear glass, not a solid fill").toBeLessThanOrEqual(0.6);
    expect(look.shadow, "/join primary has the 1.5px orange edge").toMatch(/rgb\(184, 60, 10\)[^,]*inset|inset[^,]*rgb\(184, 60, 10\)/);
  }
  await noHorizontalScroll(a);
  await imIn.click();
  await a.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  const forward = a.getByRole("button", { name: /^Forward to / });
  await expect(forward).toBeVisible({ timeout: 20_000 });
  await expect(a.getByText(/^Why .+/).first()).toBeVisible();
  {
    const look = await buttonLook(forward);
    expect(look.color, "/f primary ink (light)").toBe(LIGHT_INK);
    expect(alphaOf(look.bg)).toBeLessThanOrEqual(0.6);
    // No blur of its own: the glass tray under it already blurs (one blur layer, less paint).
    expect(look.backdrop, "/f primary has no second blur layer").not.toContain("blur");
    const box = await forward.boundingBox();
    expect(box!.height, "/f primary is a 56px tap target").toBeGreaterThanOrEqual(56);
  }
  await noHorizontalScroll(a);
  await forward.click();
  await expect(a.getByText(/^Sent to .+\. Thanks!$/)).toBeVisible();
  // The success badge pops once: finite animations only, all finished within ~1.5s.
  const aBadge = badge(a);
  await expect(aBadge).toHaveClass(/motion-pop/);
  expect(await aBadge.evaluate((el) => getComputedStyle(el).animationName)).toContain("w-pop");
  await expect
    .poll(
      () =>
        aBadge.evaluate((el) =>
          el.getAnimations().map((x) => ({ iter: x.effect?.getComputedTiming().iterations ?? 1, state: x.playState })),
        ),
      { timeout: 3_000, message: "success badge animation never finished" },
    )
    .toEqual(expect.not.arrayContaining([expect.objectContaining({ state: "running" })]));
  const iters = await aBadge.evaluate((el) => el.getAnimations().map((x) => x.effect?.getComputedTiming().iterations ?? 1));
  for (const n of iters) expect(n, "success badge must not loop").not.toBe(Infinity);
  await noHorizontalScroll(a);
  // Reopening the done link shows the same success, still: the pop is only for the tap.
  await a.reload();
  await expect(a.getByText(/^Sent to .+\. Thanks!$/)).toBeVisible({ timeout: 20_000 });
  await expect(badge(a)).not.toHaveClass(/motion-pop/);

  // ---------------------------------------------------------------- Judge B, dark + reduced motion: /a
  const judgeB = await browser.newContext({ ...PHONE, colorScheme: "dark", reducedMotion: "reduce" });
  watchErrors(judgeB, "judgeB", errors);
  const b = await judgeB.newPage();
  await b.goto("/join?slot=b");
  await b.getByRole("button", { name: "I'm in" }).click();
  await b.waitForURL(/\/a\/[A-Za-z0-9_-]{22,64}$/);
  const send = b.getByRole("button", { name: "Send" });
  await expect(send).toBeVisible({ timeout: 20_000 });
  await noHorizontalScroll(b);
  {
    const look = await buttonLook(send);
    expect(look.color, "/a primary ink (dark)").toBe(DARK_INK);
    expect(alphaOf(look.bg), "/a primary is smoked glass").toBeLessThanOrEqual(0.6);
    // Resting edge (#ffa86b, 1.5px) or, when the tap that opened /a left the pointer here (sticky hover on touch), the hover edge (#ffb27f, 2px).
    expect(look.shadow).toMatch(/rgb\(255, 168, 107\) 0px 0px 0px 1\.5px inset|rgb\(255, 178, 127\) 0px 0px 0px 2px inset/);
    // Dark edge: inset only, no outer glow.
    const parts = look.shadow.split(/,(?![^(]*\))/).map((s) => s.trim());
    for (const p of parts) expect(p, `dark primary shadow part without inset: ${p}`).toContain("inset");
  }

  // Grouped iOS-style list: the first question's options share one rounded, clipped card.
  const firstGroup = b.locator("fieldset").first();
  const card = firstGroup.locator("div.plate-strong").first();
  await expect(card).toBeVisible();
  const cardStyle = await card.evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: parseFloat(s.borderTopLeftRadius), overflow: s.overflow };
  });
  expect(cardStyle.radius, "grouped card is rounded").toBeGreaterThan(8);
  expect(cardStyle.overflow, "grouped card clips row highlights").toBe("hidden");
  const rows = card.locator(":scope > label");
  const n = await rows.count();
  expect(n, "first question has 2+ options").toBeGreaterThanOrEqual(2);
  for (let i = 0; i < n; i++) {
    const r = rows.nth(i);
    expect((await r.boundingBox())!.height, `option ${i} is a 56px row`).toBeGreaterThanOrEqual(56);
    const hair = await r.evaluate((el) => {
      const s = getComputedStyle(el, "::before");
      return { content: s.content, h: s.height, left: s.left };
    });
    if (i === 0) expect(hair.content, "no hairline above the first row").toBe("none");
    else {
      expect(hair.content, `hairline above row ${i}`).not.toBe("none");
      expect(hair.h).toBe("1px");
      expect(parseFloat(hair.left), "hairline is inset from the left").toBeGreaterThan(0);
    }
  }

  // Reduced transparency: the primary switches to the solid fill, no backdrop blur.
  const cdp = await judgeB.newCDPSession(b);
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }, { name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "reduce" }] });
  // Opaque: the solid #1c1f26 at rest, or its 8% ink mix under a sticky hover. Never translucent.
  await expect
    .poll(async () => (await buttonLook(send)).bg, { message: "reduced transparency never swapped to the solid fill" })
    .toMatch(/^(rgb\(28, 31, 38\)|oklab\([^/]+\))$/);
  expect((await buttonLook(send)).backdrop).not.toContain("blur");
  expect(await send.evaluate((el) => getComputedStyle(el).color)).toBe(DARK_INK);

  // Answer (the required rate tap) and send; reduced motion: the badge does not animate.
  await b.locator("label").filter({ hasText: "$1,500-$2,000" }).first().click();
  const picked = b.locator("label").filter({ hasText: "$1,500-$2,000" }).first();
  expect(alphaOf(await picked.evaluate((el) => getComputedStyle(el).backgroundColor)), "picked row takes the ember wash").toBeGreaterThan(0);
  await send.click();
  await expect(b.getByText(/^Sent\. Thanks, .+!$/)).toBeVisible();
  const bBadge = badge(b);
  await expect(bBadge).toHaveClass(/motion-pop/);
  expect(await bBadge.evaluate((el) => getComputedStyle(el).animationName), "reduced motion: no pop").toBe("none");
  await noHorizontalScroll(b);

  expect(errors, errors.join("\n")).toEqual([]);
  await judgeA.close();
  await judgeB.close();
  await presenter.close();
});

test("/a at 375: a long unbroken option label wraps inside the card (light and dark)", async ({ browser }) => {
  const errors: string[] = [];
  const presenter = await startCheck(browser, errors);
  const LONG = "partnerships.longteamname@brightline-example.test";

  const join = await browser.newContext({ ...PHONE, colorScheme: "light" });
  watchErrors(join, "judge", errors);
  const j = await join.newPage();
  await j.goto("/join?slot=b");
  await j.getByRole("button", { name: "I'm in" }).click();
  await j.waitForURL(/\/a\/[A-Za-z0-9_-]{22,64}$/);
  const aUrl = new URL(j.url()).pathname;

  for (const colorScheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ ...PHONE, colorScheme });
    watchErrors(ctx, `long-${colorScheme}`, errors);
    // Same page data, with one email-like option added to the first question (display only; not sent).
    await ctx.route("**/api/a/*", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      const body = await res.json();
      if (Array.isArray(body.questions) && body.questions[0]) body.questions[0].options = [...body.questions[0].options, LONG];
      await route.fulfill({ response: res, json: body });
    });
    const p = await ctx.newPage();
    await p.goto(aUrl);
    const row = p.locator("label").filter({ hasText: LONG }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    const vw = p.viewportSize()!.width;
    const card = p.locator("fieldset").first().locator("div.plate-strong").first();
    const cardBox = (await card.boundingBox())!;
    expect(cardBox.x + cardBox.width, `${colorScheme}: grouped card stays inside 375px`).toBeLessThanOrEqual(vw);
    const radio = row.locator(":scope > span[aria-hidden]");
    const radioBox = (await radio.boundingBox())!;
    expect(radioBox.x + radioBox.width, `${colorScheme}: the radio is not clipped`).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    expect((await row.boundingBox())!.height, `${colorScheme}: the long label wraps to more lines`).toBeGreaterThan(56);
    // Picked check: filled in the primary ink (light #b83c0a, dark #ffa86b), not the light accent.
    await expect.poll(() => radio.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(colorScheme === "light" ? LIGHT_INK : DARK_INK);
    await noHorizontalScroll(p);
    if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/a-375-long-option-${colorScheme}.png`, fullPage: false });
    await ctx.close();
  }

  expect(errors, errors.join("\n")).toEqual([]);
  await join.close();
  await presenter.close();
});
