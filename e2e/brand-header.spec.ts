/**
 * QA e2e (fix/brand-assets): the Bridge mark in page headers and the "bridge field" background.
 * - Every page header shows BrandLockup: an aria-hidden SVG mark + the BRAND.name text node
 *   (lowercased by CSS only, so exact-text locators on BRAND.name still match).
 * - Gradient ids from useId are unique per page and every url(#id) inside a mark resolves.
 * - No hydration warnings or console errors on any page that renders the mark.
 * - The bridge field (fixed ::before, ember glow + SVG arcs) applies to the auto-theme roots
 *   (/, /connect, /join, /f, /a) and never to the board, /brief or /managers. Arcs are off below
 *   1024px and on /connect (data-arcs="off"): glow only there.
 * - /connect's 401s from its presenter-only API calls are not part of this check (filtered).
 * - App icons: /icon.svg and /apple-icon.png are served and linked in <head>.
 */
import path from "node:path";
import Database from "better-sqlite3";
import { expect, request, test, type BrowserContext, type Page } from "@playwright/test";
import { BRAND } from "../src/config/brand";
import { E2E_ADMIN_SECRET, E2E_BASE_URL } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;
const DB_FILE = path.resolve(__dirname, ".data", "e2e.db");
const ARC_MARK = "M-120 900"; // first arc path in the bridge-field SVG

async function resetDemo() {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const res = await api.post("/api/admin/reset", { data: {}, headers: { "x-admin-secret": E2E_ADMIN_SECRET } });
  await api.dispose();
  expect(res.status(), "demo reset").toBe(200);
}

test.beforeEach(resetDemo);
test.afterEach(resetDemo);

function watchErrors(ctx: BrowserContext, sink: string[]) {
  const attach = (page: Page) => {
    page.on("console", (m) => {
      const t = m.text();
      // /connect probes presenter-only APIs; a logged-out visitor gets 401 by design.
      if (/status of 401/.test(t)) return;
      if (m.type() === "error" || /hydrat/i.test(t)) sink.push(`${m.type()} ${page.url()}: ${t}`);
    });
    page.on("pageerror", (e) => sink.push(`pageerror ${page.url()}: ${e.message}`));
  };
  ctx.pages().forEach(attach);
  ctx.on("page", attach);
}

/** The lockup: the BRAND.name span right after an aria-hidden svg mark. */
async function expectLockup(page: Page) {
  // Old specs located the header by exact BRAND.name text: that must still work.
  await expect(page.getByText(BRAND.name, { exact: true }).first(), `${page.url()} shows ${BRAND.name}`).toBeVisible({ timeout: 20_000 });
  const name = page.locator('svg[viewBox="4 24 120 76"] + span').first();
  await expect(name).toBeVisible();
  // /managers swaps its loading shell for the result, remounting the header: retry on a detached node.
  await expect.poll(() => name.evaluate((el) => el.isConnected && getComputedStyle(el).textTransform)).toBe("lowercase");
  const info = await name.evaluate((el) => {
    const mark = el.previousElementSibling;
    return {
      text: el.textContent,
      transform: getComputedStyle(el).textTransform,
      markTag: mark?.tagName.toLowerCase(),
      markHidden: mark?.getAttribute("aria-hidden"),
      markHeight: mark?.getBoundingClientRect().height ?? 0,
    };
  });
  expect(info.text, "text node is BRAND.name unchanged").toBe(BRAND.name);
  expect(info.transform).toBe("lowercase");
  expect(info.markTag).toBe("svg");
  expect(info.markHidden).toBe("true");
  expect(info.markHeight).toBeGreaterThan(8);

  const ids = await page.evaluate(() => {
    const svgs = Array.from(document.querySelectorAll('svg[viewBox="4 24 120 76"]'));
    const defined = svgs.flatMap((s) => Array.from(s.querySelectorAll("[id]")).map((n) => n.id));
    const refs = svgs.flatMap((s) =>
      Array.from(s.querySelectorAll("[fill^='url('], [stroke^='url(']")).flatMap((n) =>
        ["fill", "stroke"].map((a) => n.getAttribute(a) ?? "").filter((v) => v.startsWith("url(")),
      ),
    );
    const unresolved = refs.filter((r) => !document.getElementById(r.slice(5, -1)));
    return { marks: svgs.length, defined, unresolved };
  });
  expect(ids.marks).toBeGreaterThanOrEqual(1);
  expect(new Set(ids.defined).size, "gradient ids unique across marks").toBe(ids.defined.length);
  expect(ids.unresolved, "every url(#id) in a mark resolves").toEqual([]);
}

async function rootField(page: Page) {
  return page.locator("[data-theme-root]").first().evaluate((el) => {
    const s = getComputedStyle(el, "::before");
    return {
      theme: el.getAttribute("data-theme"),
      dataField: el.getAttribute("data-field"),
      position: s.position,
      image: s.backgroundImage,
      size: s.backgroundSize,
    };
  });
}

async function expectBridgeField(page: Page, arcs: boolean) {
  const f = await rootField(page);
  expect(f.theme, `${page.url()} root theme`).toBe("auto");
  expect(f.dataField).toBeNull();
  expect(f.position, `${page.url()} field is fixed to the viewport`).toBe("fixed");
  expect(f.image).toContain("radial-gradient");
  expect(f.image).toContain(ARC_MARK);
  if (!arcs) expect(f.size, `${page.url()} glow only, arcs hidden`).toMatch(/0px 0px$/);
  else expect(f.size, `${page.url()} arcs shown`).not.toMatch(/0px 0px/);
}

async function expectNoBridgeField(page: Page) {
  const f = await rootField(page);
  expect(f.theme === "board" || f.dataField !== null, `${page.url()} root is board or has data-field`).toBe(true);
  expect(f.image, `${page.url()} must not get the bridge arcs`).not.toContain(ARC_MARK);
}

function routeTokens(checkId: string) {
  const db = new Database(DB_FILE, { readonly: true, fileMustExist: true });
  try {
    const row = db
      .prepare("SELECT token_mutual, token_insider FROM routes WHERE check_id = ? ORDER BY rowid LIMIT 1")
      .get(checkId) as { token_mutual: string; token_insider: string } | undefined;
    expect(row, `no route for ${checkId}`).toBeTruthy();
    return row!;
  } finally {
    db.close();
  }
}

test("brand lockup + bridge field on start, connect, join (desktop and 375px), managers excluded", async ({ browser }) => {
  const errors: string[] = [];
  for (const [label, opts] of [
    ["desktop", { viewport: { width: 1440, height: 900 } }],
    ["phone", PHONE],
  ] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      const ctx = await browser.newContext({ ...opts, colorScheme });
      watchErrors(ctx, errors);
      const page = await ctx.newPage();
      for (const url of ["/", "/connect", "/join?slot=a"]) {
        await page.goto(url);
        await expectLockup(page);
        await expectBridgeField(page, label === "desktop" && !url.startsWith("/connect"));
      }
      await page.goto("/managers");
      await expectLockup(page);
      await expectNoBridgeField(page);
      await ctx.close();
    }
  }
  expect(errors, errors.join("\n")).toEqual([]);
});

test("brand lockup on /f, /a, board and /brief; field only on the phone pages", async ({ browser }) => {
  const errors: string[] = [];
  const presenter = await browser.newContext();
  watchErrors(presenter, errors);
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  await expectNoBridgeField(admin);

  const board = await presenter.newPage();
  await board.goto("/");
  await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
  await board.getByRole("button", { name: "Find insiders" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  await expectNoBridgeField(board);
  const checkId = new URL(board.url()).pathname.split("/").pop()!;

  const brief = await presenter.newPage();
  await brief.goto(`/brief/${checkId}`);
  await expect(brief.locator("[data-theme-root]").first()).toBeVisible();
  await expectNoBridgeField(brief);

  const { token_mutual, token_insider } = routeTokens(checkId);
  const phone = await browser.newContext({ ...PHONE, colorScheme: "dark" });
  watchErrors(phone, errors);
  const p = await phone.newPage();
  await p.goto(`/f/${token_mutual}`);
  await expectLockup(p);
  await expectBridgeField(p, false);
  await p.goto(`/a/${token_insider}`);
  await expectLockup(p);
  await expectBridgeField(p, false);

  await phone.close();
  await presenter.close();
  expect(errors, errors.join("\n")).toEqual([]);
});

test("app icons are served and linked", async ({ page }) => {
  const api = await request.newContext({ baseURL: E2E_BASE_URL });
  const svg = await api.get("/icon.svg");
  expect(svg.status()).toBe(200);
  expect(svg.headers()["content-type"]).toContain("image/svg+xml");
  const png = await api.get("/apple-icon.png");
  expect(png.status()).toBe(200);
  expect(png.headers()["content-type"]).toContain("image/png");
  for (const f of ["icon.svg", "icon-512.png", "mark-dark.svg", "mark-light.svg"]) {
    expect((await api.get(`/brand/${f}`)).status(), f).toBe(200);
  }
  await api.dispose();

  await page.goto("/");
  const links = await page.evaluate(() =>
    Array.from(document.querySelectorAll("link[rel~='icon'], link[rel='apple-touch-icon']")).map((l) => `${l.getAttribute("rel")} ${l.getAttribute("href")}`),
  );
  expect(links.some((l) => /^icon .*icon\.svg/.test(l)), links.join("\n")).toBe(true);
  expect(links.some((l) => /^apple-touch-icon .*apple-icon\.png/.test(l)), links.join("\n")).toBe(true);
});
