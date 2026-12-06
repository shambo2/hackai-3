/**
 * QA e2e: the live demo, end to end, against a production server (see playwright.config.ts:
 * fresh seed, DEMO_MODE=true, short DEMO_* timers, test ADMIN_SECRET).
 *
 * Presenter unlocks /admin -> creates a Lumen check from / -> board. Judge A joins at
 * /join?slot=a on a 375px phone and forwards. Judge B joins at /join?slot=b and answers.
 * The board shows the stall + reroute, then the late answer (97 days), then the brief with
 * citations (also on /brief/[id]). The offer box flags the rehearsed scam-ish offer.
 * No console errors on any page.
 */
import { expect, request, test, type BrowserContext, type Page } from "@playwright/test";
import { E2E_ADMIN_SECRET, E2E_BASE_URL, E2E_TIMERS } from "./env";

const PHONE = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;

/** Rehearsed offer: matches the checkOffer fixture (needs "starter" and "lumen"). */
const OFFER =
  "Hi! I'm with Lumen Skincare's official partner team, writing from lumen-skincare-partners.example. " +
  "Dana on the Lumen team approved you personally. We pay $2,500 for one reel, paid net-15. " +
  "A $149 starter-kit fee is required upfront to ship your products.";

/** Collects console errors and uncaught page errors for every page in a context. */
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

/**
 * Board timeline recorder: first time each milestone is visible on the board, in ms since the
 * page loaded. Polls the DOM, so order is what the presenter actually saw.
 */
const BOARD_MARKS_SCRIPT = () => {
  const w = window as unknown as { __marks: Record<string, number> };
  w.__marks = {};
  const mark = (k: string, cond: () => boolean) => {
    if (w.__marks[k] === undefined && cond()) w.__marks[k] = performance.now();
  };
  setInterval(() => {
    const text = document.body?.innerText ?? "";
    mark("stalled", () => /didn't answer in time/.test(text));
    mark("looking", () => /Looking for another path/.test(text));
    mark("rerouted", () => /Trying .+ through .+ instead\./.test(text));
    mark("lateAnswer", () => document.getElementById("ans_seed_late") !== null);
    mark("briefReady", () => /Your brief is ready/.test(text));
  }, 50);
};

/** Judge B's seeded Lumen invoice: amount and terms stay private until Judge B answers. */
const JUDGE_B_INVOICE_ID = "ev_lumen_invoice_1";
/** Text that would leak that invoice (amount, terms, raw detail). */
const JUDGE_B_PRIVATE = ["1,800", "1800", "1 reel + 3 stories", "net-60"] as const;

interface ChipJson { id: string; detail: string; amountUsd: number | null; daysToPay: number | null; redacted: boolean }
interface SnapshotJson { insiders: { id: string; name: string; evidence: ChipJson[] }[] }

/** Judge B's invoice chip, and Judge B's name, from the board snapshot (presenter cookie). */
async function judgeBInvoice(page: Page, checkId: string): Promise<{ name: string; chip: ChipJson; all: ChipJson[] }> {
  const res = await page.request.get(`/api/checks/${encodeURIComponent(checkId)}`);
  expect(res.status()).toBe(200);
  const snap = (await res.json()) as SnapshotJson;
  const insider = snap.insiders.find((i) => i.evidence.some((e) => e.id === JUDGE_B_INVOICE_ID));
  expect(insider, `no insider carries ${JUDGE_B_INVOICE_ID}`).toBeTruthy();
  return { name: insider!.name, chip: insider!.evidence.find((e) => e.id === JUDGE_B_INVOICE_ID)!, all: insider!.evidence };
}

async function expectNoPrivateText(page: Page, where: string) {
  const text = await page.evaluate(() => document.body.innerText);
  for (const s of JUDGE_B_PRIVATE) expect(text, `${where} shows "${s}" before Judge B answered`).not.toContain(s);
}

async function noHorizontalScroll(page: Page) {
  const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  expect(sw, `${page.url()} overflows horizontally at 375px`).toBeLessThanOrEqual(cw);
}

test("core demo: unlock, check, forward, answer, stall+reroute, late answer, brief, offer flags", async ({ browser }) => {
  const errors: string[] = [];

  // ---------------------------------------------------------------- presenter: unlock /admin
  const presenter = await browser.newContext();
  watchErrors(presenter, "presenter", errors);
  const admin = await presenter.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("Admin secret").fill(E2E_ADMIN_SECRET);
  await admin.getByRole("button", { name: "Unlock" }).click();
  await expect(admin.getByLabel("Admin secret")).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "Unlock" })).toHaveCount(0);
  // The secret never lands in a URL.
  expect(admin.url()).not.toContain(E2E_ADMIN_SECRET);
  // Unlock set the httpOnly presenter cookie.
  const cookies = await presenter.cookies(E2E_BASE_URL);
  const session = cookies.find((c) => c.name === "presenter_session");
  expect(session, "presenter cookie after unlock").toBeTruthy();
  expect(session?.httpOnly).toBe(true);
  expect(session?.sameSite).toBe("Strict");

  // Without the cookie, creating a check is refused (security gate).
  const anon = await request.newContext({ baseURL: E2E_BASE_URL });
  const denied = await anon.post("/api/checks", { data: { brand: "Lumen Skincare", goal: "paid reel deal" } });
  expect(denied.status()).toBe(401);

  // ---------------------------------------------------------------- presenter: create the Lumen check
  const board = await presenter.newPage();
  await board.addInitScript(BOARD_MARKS_SCRIPT);
  await board.goto("/");
  await board.getByLabel("Which brand do you want to reach?").fill("Lumen Skincare");
  await expect(board.getByLabel("Your goal")).toHaveValue("paid reel deal");
  await board.getByRole("button", { name: "Find insiders" }).click();
  await board.waitForURL(/\/check\/[^/]+$/, { timeout: 30_000 });
  const checkId = decodeURIComponent(new URL(board.url()).pathname.split("/").pop()!);
  await expect(board.getByRole("list", { name: "Warm paths, best first" })).toBeVisible({ timeout: 30_000 });
  await expect(board.getByText("Live", { exact: true }).first()).toBeVisible();

  // AI strip ("AI:", or "AI (demo):" when every step is a demo template) is on the board from the start, with at least one step.
  const aiStrip = board.getByRole("region", { name: /^AI( \(demo\))?:? what it did$/ });
  await expect(aiStrip).toBeVisible();
  await expect(aiStrip.getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
  await expect(aiStrip.getByText("Read the brand")).toBeVisible();
  // Source words live in each step's tooltip/card, not in the headline row.
  await expect(aiStrip).not.toContainText("(code)");
  await expect(aiStrip).not.toContainText(/all cached/i);

  // Privacy: before Judge B answers, her evidence is redacted in the API and on the board.
  {
    const { name, chip, all } = await judgeBInvoice(board, checkId);
    for (const c of all) {
      expect(c.redacted, `${c.id} not redacted before answer`).toBe(true);
      expect(c.amountUsd).toBeNull();
      expect(c.daysToPay).toBeNull();
    }
    expect(chip.detail).toBe("Invoice to Lumen Skincare");
    // The "why" chips on the board show only the generic line.
    const why = board.getByRole("group", { name: `Why ${name}` }).or(board.locator(`[aria-label="Why ${name}"]`)).first();
    await expect(why).toContainText("Invoice to Lumen Skincare");
    await expectNoPrivateText(board, "board");
  }

  // ---------------------------------------------------------------- Judge A (375px): join + forward
  const judgeA = await browser.newContext(PHONE);
  watchErrors(judgeA, "judgeA", errors);
  const a = await judgeA.newPage();
  await a.goto("/join?slot=a");
  await a.getByRole("button", { name: "I'm in" }).click();
  await a.waitForURL(/\/f\/[A-Za-z0-9_-]{22,64}$/);
  const forward = a.getByRole("button", { name: /^Forward to / });
  await expect(forward).toBeVisible({ timeout: 20_000 });
  await noHorizontalScroll(a);
  // Privacy on /f: the page (with the intro opened) and its API never carry Judge B's invoice terms.
  await a.getByText("See the message they get").click();
  await expectNoPrivateText(a, "/f");
  const fToken = new URL(a.url()).pathname.split("/").pop()!;
  const fJson = await (await a.request.get(`/api/f/${fToken}`)).text();
  for (const s of JUDGE_B_PRIVATE) expect(fJson, `/api/f leaks "${s}"`).not.toContain(s);
  await forward.click();
  await expect(a.getByText(/^Sent to .+\. Thanks!$/)).toBeVisible();
  await noHorizontalScroll(a);

  // Re-join of a taken slot from another browser: 409, no token (security gate).
  const rejoin = await anon.post("/api/join", { data: { slot: "A", name: "Someone else" } });
  expect(rejoin.status()).toBe(409);
  expect(await rejoin.text()).not.toMatch(/"token"/);

  // Board shows the forward.
  await expect(board.getByText(/passed it on\. Waiting for/)).toBeVisible();

  // ---------------------------------------------------------------- Judge B (375px): join + answer
  const judgeB = await browser.newContext(PHONE);
  watchErrors(judgeB, "judgeB", errors);
  const b = await judgeB.newPage();
  await b.goto("/join?slot=b");
  await b.getByRole("button", { name: "I'm in" }).click();
  await b.waitForURL(/\/a\/[A-Za-z0-9_-]{22,64}$/);
  await expect(b.getByRole("button", { name: "Send" })).toBeVisible({ timeout: 20_000 });
  await noHorizontalScroll(b);
  const pick = (label: string | RegExp) => b.locator("label").filter({ hasText: label }).first().click();
  // The required tap (rate) comes first; contact and the rest fold under "Add details (optional)".
  await pick("$1,500-$2,000");
  await b.getByText("Add details (optional)").click();
  await pick("Dana, brand partnerships");
  await pick("46-75 days (net-60)");
  await pick(/^Yes$/);
  await pick("None");
  await b.getByRole("button", { name: "Send" }).click();
  await expect(b.getByText(/^Sent\. Thanks, .+!$/)).toBeVisible();
  await noHorizontalScroll(b);

  // Judge B's live answer lands on the board, via Judge A.
  await expect(board.getByText(/answered via /).first()).toBeVisible();

  // Reveal: once Judge B has answered, her invoice chip carries the real amount and detail.
  await expect
    .poll(async () => (await judgeBInvoice(board, checkId)).chip, { timeout: 15_000, message: "Judge B's invoice never revealed" })
    .toMatchObject({ redacted: false, amountUsd: 1800, daysToPay: 58, detail: expect.stringContaining("1 reel + 3 stories") });

  // ---------------------------------------------------------------- board: stall -> reroute -> late answer -> brief
  const waitMs = E2E_TIMERS.DEMO_LATE_ANSWER_AFTER_MS + 30_000;
  await expect.poll(() => board.evaluate(() => (window as unknown as { __marks: Record<string, number> }).__marks.briefReady ?? null), {
    timeout: waitMs,
    message: "brief never became ready on the board",
  }).not.toBeNull();
  const marks = await board.evaluate(() => (window as unknown as { __marks: Record<string, number> }).__marks);
  expect(marks.stalled, "board never showed the stall").toBeDefined();
  expect(marks.looking, "board never showed 'Looking for another path…' during the reroute gap").toBeDefined();
  expect(marks.rerouted, "board never showed the reroute").toBeDefined();
  expect(marks.lateAnswer, "board never showed the late answer").toBeDefined();
  // stall -> visible gap -> reroute -> late answer -> brief
  expect(marks.stalled).toBeLessThanOrEqual(marks.looking);
  expect(marks.looking).toBeLessThan(marks.rerouted);
  expect(marks.rerouted).toBeLessThan(marks.lateAnswer);
  expect(marks.lateAnswer).toBeLessThan(marks.briefReady);

  // One news column: the stall names the replacement path; the late answer says 97 days.
  const news = board.getByRole("feed", { name: "Answers and updates, newest first" });
  await expect(news.getByText("didn't answer in time")).toBeVisible();
  await expect(news.getByText("Trying Dev Arora through Owen Takahashi instead.")).toBeVisible();
  await expect(news.getByText("Looking for another path…")).toHaveCount(0);
  await expect(board.locator("#ans_seed_late")).toContainText("97");
  // Done state: no LIVE, "Done" + primary "Share brief".
  await expect(board.getByRole("status").filter({ hasText: /^Done$/ })).toBeVisible();
  await expect(board.getByRole("link", { name: "Share brief" })).toBeVisible();

  // Brief with citations, on the board.
  await expect(board.getByRole("heading", { name: "Your brief", exact: true })).toBeVisible();
  const points = board.getByRole("list", { name: "Talking points" });
  await expect(points.getByRole("listitem").first()).toBeVisible();
  expect(await points.getByRole("listitem").count()).toBeGreaterThanOrEqual(2);
  expect(await points.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(2);
  // Revealed on the board: the brief now quotes Judge B's invoice amount.
  await expect(points).toContainText("$1,800");

  // The one unsourced line planted by the DEMO_MODE fixture is not in the brief: the AI strip's
  // "Dropped 1 line with no source" step shows it struck through, labelled as removed.
  await expect(board.getByRole("list", { name: "Lines removed because they had no source" })).toHaveCount(0);

  // AI strip after the brief: drafted, then code dropped the uncited line; the detail is struck through.
  await expect(aiStrip.getByText(/^Drafted \d+ lines?$/)).toBeVisible();
  // Honesty: in DEMO_MODE every model step is a template, so the label reads "AI (demo):" and no step repeats it.
  await expect(aiStrip.getByRole("heading", { name: /^AI \(demo\)/ })).toBeVisible();
  await expect(aiStrip.getByText("(demo)", { exact: true })).toHaveCount(0);
  const dropStep = aiStrip.getByRole("button", { name: "Dropped 1 line with no source" });
  await expect(dropStep).toBeVisible();
  await dropStep.click();
  const aiDetail = board.locator("#ai-detail");
  await expect(aiDetail).toBeVisible();
  const removed = aiDetail.getByRole("list", { name: "Lines removed because they had no source" });
  await expect(removed.getByRole("listitem")).toHaveCount(1);
  await expect(removed.locator("s")).toHaveCount(1);
  await expect(removed.locator("s")).not.toHaveText(/^\s*(Removed line:)?\s*$/);
  await expect(removed.getByRole("listitem")).toContainText("removed: no source");
  await expect(removed).not.toContainText("cited a source we don't have");
  const decoration = await removed.locator("s").evaluate((el) => getComputedStyle(el).textDecorationLine);
  expect(decoration).toContain("line-through");
  // No struck line is also a kept talking point.
  const struck = (await removed.locator("s").innerText()).replace(/^Removed line:\s*/, "").trim();
  await expect(points.getByText(struck, { exact: true })).toHaveCount(0);
  await board.keyboard.press("Escape");
  await expect(aiDetail).toHaveCount(0);

  // Same brief, with citations, on /brief/[id].
  const share = await presenter.newPage();
  const briefNet: string[] = [];
  const t0 = Date.now();
  share.on("request", (r) => r.url().includes("/api/") && briefNet.push(`+${Date.now() - t0}ms REQ ${r.method()} ${new URL(r.url()).pathname}`));
  share.on("requestfinished", async (r) => {
    if (!r.url().includes("/api/")) return;
    const res = await r.response();
    briefNet.push(`+${Date.now() - t0}ms DONE ${res?.status()} ${new URL(r.url()).pathname}`);
  });
  share.on("requestfailed", (r) => briefNet.push(`+${Date.now() - t0}ms FAIL ${r.failure()?.errorText} ${new URL(r.url()).pathname}`));
  await share.goto(`/brief/${encodeURIComponent(checkId)}`);
  const sharePoints = share.getByRole("list", { name: "Talking points" });
  try {
    await expect(sharePoints.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
  } catch (err) {
    // Diagnostics for the builder: what the share page asked the API for, and when.
    throw new Error(`/brief/[id] never rendered the brief.\n/api traffic:\n${briefNet.join("\n")}\nerrors:\n${errors.join("\n")}\n\n${String(err)}`);
  }
  expect(await sharePoints.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(2);
  // The share page folds the removed line: same words as the board's strip step, one tap to open.
  await share.getByText("Dropped 1 line with no source", { exact: true }).click();
  await expect(share.getByRole("list", { name: "Lines removed because they had no source" }).getByRole("listitem")).toContainText("removed: no source");
  // Sources "1." is Judge B's live answer (the rate line cites her first; cite-support keeps live answers first).
  const { name: judgeBName } = await judgeBInvoice(board, checkId);
  const firstSource = share.getByRole("region", { name: "Sources" }).getByRole("listitem").first();
  await expect(firstSource).toContainText(/^\s*1\./);
  await expect(firstSource).toContainText("answer");
  await expect(firstSource).toContainText(judgeBName.split(" ")[0]);
  await expect(firstSource).toContainText("Insider at Lumen Skincare");

  // ---------------------------------------------------------------- offer box: red flags
  await board.getByRole("button", { name: "Paste an offer" }).click();
  await board.getByLabel("Paste the offer you got").fill(OFFER);
  await board.getByRole("button", { name: "Check this offer" }).click();
  const claims = board.getByRole("list", { name: "Claims in the offer" });
  await expect(claims.getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
  const contradicted = claims.getByRole("listitem").filter({ hasText: "Contradicted" });
  expect(await contradicted.count(), "offer check shows no red flags").toBeGreaterThanOrEqual(1);
  // checkOffer@3: exactly the sender domain and the $149 fee are contradicted; net-15 is only
  // unverified (past slow pay doesn't contradict a new promise).
  await expect(contradicted).toHaveCount(2);
  await expect(contradicted.filter({ hasText: /lumenskincare\.example|registered 9 days ago/ })).toHaveCount(1);
  await expect(contradicted.filter({ hasText: /never charges creators/ })).toHaveCount(1);
  const terms = claims.getByRole("listitem").filter({ hasText: "net-15" });
  await expect(terms).toHaveCount(1);
  await expect(terms).toContainText("Unverified");
  await expect(terms).not.toContainText("Contradicted");
  expect(await claims.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(1);

  // ---------------------------------------------------------------- no console errors anywhere
  expect(errors, errors.join("\n")).toEqual([]);

  // ---------------------------------------------------------------- golden: save -> reset -> replay
  // Close everything that watches the live check before reset deletes it.
  await Promise.all([board.close(), share.close(), judgeA.close(), judgeB.close()]);
  await admin.bringToFront();
  const adminResult = admin.getByRole("status").filter({ hasText: /\S/ }).last();

  await admin.getByRole("button", { name: "Save as golden" }).click();
  await expect(admin.getByText(/^Saved as golden: \d+ events/)).toBeVisible();

  await admin.getByRole("button", { name: "Reset demo" }).click();
  await admin.getByRole("button", { name: "Tap again: erase all checks" }).click();
  await expect(admin.getByText("Reset done. Fresh seed loaded.")).toBeVisible();
  // The live check is gone after reset.
  const gone = await anon.get(`/api/checks/${encodeURIComponent(checkId)}`);
  expect(gone.status()).toBe(404);

  await admin.getByLabel("Speed").selectOption("8");
  await admin.getByRole("button", { name: "Replay golden" }).click();
  await admin.waitForURL((u) => /\/check\/[^/]+$/.test(u.pathname) && !u.pathname.endsWith(`/${encodeURIComponent(checkId)}`), { timeout: 20_000 }).catch(async (e) => {
    throw new Error(`Replay golden did not open a new board. Admin said: ${await adminResult.textContent().catch(() => "?")}\n${String(e)}`);
  });
  // The replayed board reaches the same story: reroute, late answer, brief with citations.
  // Heading, not getByText: the sr-only live region can say "Your brief is ready: N talking points." at the same moment.
  await expect(admin.getByRole("heading", { name: "Your brief is ready" })).toBeVisible({ timeout: 60_000 });
  await expect(admin.getByText("Trying Dev Arora through Owen Takahashi instead.")).toBeVisible();
  await expect(admin.locator("#ans_seed_late")).toContainText("97");
  // The replay includes the offer check. At the close (desktop), the brief stays on screen as a
  // compact card above the claims; the full brief panel is in the DOM but hidden.
  await expect(admin.getByRole("list", { name: "Claims in the offer" }).getByRole("listitem").first()).toBeVisible({ timeout: 60_000 });
  await expect(admin.getByRole("list", { name: "Talking points", includeHidden: true })).toHaveCount(2);
  const compactPoints = admin.getByRole("list", { name: "Talking points" });
  await expect(compactPoints).toHaveCount(1);
  await expect(compactPoints).toBeVisible();
  await expect(compactPoints.getByRole("button", { name: /^Source / }).first()).toBeVisible();
  expect(await compactPoints.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(2);
  // Exactly one Share brief at the close; the old folded bar is gone.
  await expect(admin.getByRole("link", { name: "Share brief" })).toHaveCount(1);
  await expect(admin.getByRole("region", { name: "Your brief, folded" })).toHaveCount(0);
  // Expand opens the full brief again; the golden run (built from events) keeps the struck line in the AI strip.
  await admin.getByRole("button", { name: "Expand" }).click();
  const replayStrip = admin.getByRole("region", { name: /^AI( \(demo\))?:? what it did$/ });
  await replayStrip.getByRole("button", { name: "Dropped 1 line with no source" }).click();
  const replayRemoved = admin.locator("#ai-detail").getByRole("list", { name: "Lines removed because they had no source" });
  await expect(replayRemoved).toBeVisible();
  await expect(replayRemoved.locator("s")).toHaveCount(1);
  await expect(replayRemoved.getByRole("listitem")).toContainText("removed: no source");
  await admin.keyboard.press("Escape");
  const fullPoints = admin.getByRole("list", { name: "Talking points" });
  await expect(fullPoints).toHaveCount(1);
  expect(await fullPoints.getByRole("button", { name: /^Source / }).count()).toBeGreaterThanOrEqual(2);
  await expect(admin.getByRole("region", { name: /^AI( \(demo\))?:? what it did$/ }).getByRole("button", { name: "Dropped 1 line with no source" })).toBeVisible();
  expect(errors, errors.join("\n")).toEqual([]);

  await anon.dispose();
  await presenter.close();
});
