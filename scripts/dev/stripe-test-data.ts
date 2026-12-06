// `npm run stripe:testdata`: creates a few TEST-MODE Stripe customers at seeded brand domains
// and invoices, some paid late, so /connect "Connect Stripe (test mode)" has something to show.
//
// Refuses to run unless STRIPE_SECRET_KEY (shell env first, then .env.local) is a test key
// (`sk_test_...` or `rk_test_...`). The key is never printed. Invented names and .example /
// .test domains only.
//
// How "late" is made: each customer gets its own Stripe test clock frozen 100 days ago. Invoices
// are created then (due in 30 days, collection by invoice), the clock is advanced to the payment
// day and the invoice is marked paid out of band, so `status_transitions.paid_at` lands that many
// days after the due date. Limits: test clocks take a few seconds to advance (the script waits);
// Stripe allows 3 customers per clock (we use 1). Running it twice skips customers that exist (found by email, on test clocks too).
// To remove the data, delete the test clocks in the Stripe dashboard (Developers > Test clocks):
// that deletes their customers and invoices too.
import fs from "node:fs";
import path from "node:path";
import { isStripeTestKey } from "../../src/lib/sources/stripe/key";

const API = "https://api.stripe.com";
/** Pinned so the form fields below keep their meaning. */
const STRIPE_VERSION = "2024-06-20";
const DAY = 86_400;
const START_DAYS_AGO = 100;
const DAYS_UNTIL_DUE = 30;

export interface PlannedInvoice {
  /** Cents (USD). */
  amount: number;
  /** Days after the due date it gets paid; 0 = on time (paid a day early); null = left unpaid. */
  lateDays: number | null;
}
export interface PlannedCustomer {
  name: string;
  email: string;
  invoices: PlannedInvoice[];
}

/** Lumen averages (40 + 45 + 38) / 3 = 41 days late. The last customer matches no brand. */
export const TEST_DATA_PLAN: readonly PlannedCustomer[] = [
  {
    name: "Lumen Skincare",
    email: "billing@lumenskincare.example",
    invoices: [
      { amount: 250_000, lateDays: 40 },
      { amount: 180_000, lateDays: 45 },
      { amount: 90_000, lateDays: 38 },
    ],
  },
  {
    name: "Kettle & Crumb",
    email: "accounts@kettleandcrumb.example",
    invoices: [
      { amount: 60_000, lateDays: 0 },
      { amount: 45_000, lateDays: 3 },
    ],
  },
  { name: "Pixelpine Audio", email: "ap@pixelpine.example", invoices: [{ amount: 120_000, lateDays: null }] },
  { name: "Corner Print Studio", email: "hello@cornerprint.test", invoices: [{ amount: 30_000, lateDays: 5 }] },
];

/** STRIPE_SECRET_KEY from the environment, else from .env.local. Never logged. */
export function readStripeKey(env: Readonly<Record<string, string | undefined>>, envLocalText: string | null): string | undefined {
  const fromEnv = env.STRIPE_SECRET_KEY?.trim();
  if (fromEnv) return fromEnv;
  if (!envLocalText) return undefined;
  for (const line of envLocalText.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?STRIPE_SECRET_KEY\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const raw = m[1].trim();
    // Quoted: the text inside the quotes. Unquoted: drop an inline " # comment".
    const quoted = /^(["'])(.*?)\1/.exec(raw);
    const value = quoted ? quoted[2] : raw.replace(/\s+#.*$/, "").replace(/^#.*$/, "");
    return value.trim() || undefined;
  }
  return undefined;
}

/** Throws unless `key` is a Stripe test key. The message never contains the key. */
export function assertTestKey(key: string | undefined): asserts key is string {
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set. Put your Stripe TEST secret key (sk_test_...) in .env.local.");
  if (!isStripeTestKey(key)) {
    throw new Error("Refusing to run: STRIPE_SECRET_KEY is not a Stripe test key. Use a key that starts with sk_test_ or rk_test_.");
  }
}

type Json = Record<string, unknown>;

export function makeClient(key: string, doFetch: typeof fetch = fetch) {
  async function call(method: "GET" | "POST", p: string, params: Record<string, string> = {}): Promise<Json> {
    const form = new URLSearchParams(params).toString();
    const url = method === "GET" && form ? `${API}${p}?${form}` : `${API}${p}`;
    const res = await doFetch(url, {
      method,
      headers: {
        authorization: `Bearer ${key}`,
        "stripe-version": STRIPE_VERSION,
        ...(method === "POST" ? { "content-type": "application/x-www-form-urlencoded" } : {}),
      },
      body: method === "POST" ? form : undefined,
    });
    const body = (await res.json().catch(() => ({}))) as Json;
    if (!res.ok) {
      const err = (body.error ?? {}) as { type?: string; code?: string; param?: string };
      // Type, code and param only: Stripe's message can quote part of the key.
      throw new Error(`Stripe ${method} ${p.replace(/\/(in|cus|clock)_[A-Za-z0-9]+/g, "/$1_...")} failed: ${res.status} ${err.type ?? ""} ${err.code ?? ""} ${err.param ?? ""}`.trim());
    }
    return body;
  }
  return { get: (p: string, q?: Record<string, string>) => call("GET", p, q), post: (p: string, f?: Record<string, string>) => call("POST", p, f) };
}

type Client = ReturnType<typeof makeClient>;

async function waitForClock(stripe: Client, clockId: string, sleep: (ms: number) => Promise<void>): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const c = await stripe.get(`/v1/test_helpers/test_clocks/${clockId}`);
    if (c.status === "ready") return;
    if (c.status === "internal_failure") throw new Error("A Stripe test clock failed to advance. Delete it in the dashboard and run again.");
    await sleep(1000);
  }
  throw new Error("A Stripe test clock took too long to advance. Run the script again later.");
}

type Listed = { data?: { email?: string | null }[] };

/**
 * Emails of customers that already exist: the plain customer search by email, plus every
 * customer on a test clock (the plain search leaves those out, and this script puts each
 * customer on its own clock).
 */
async function existingEmails(stripe: Client): Promise<Set<string>> {
  const out = new Set<string>();
  const add = (list: Listed) => {
    for (const c of list.data ?? []) if (c.email) out.add(c.email.toLowerCase());
  };
  for (const plan of TEST_DATA_PLAN) add((await stripe.get("/v1/customers", { email: plan.email, limit: "1" })) as Listed);
  const clocks = (await stripe.get("/v1/test_helpers/test_clocks", { limit: "100" })) as { data?: { id?: string }[] };
  for (const c of clocks.data ?? []) {
    if (c.id) add((await stripe.get("/v1/customers", { test_clock: c.id, limit: "100" })) as Listed);
  }
  return out;
}

export async function createTestData(
  stripe: Client,
  opts: { now?: Date; log?: (line: string) => void; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ created: number; skipped: number }> {
  const log = opts.log ?? ((l: string) => console.log(l));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = Math.floor((opts.now ?? new Date()).getTime() / 1000) - START_DAYS_AGO * DAY;
  let created = 0;
  let skipped = 0;
  const existing = await existingEmails(stripe);

  for (const plan of TEST_DATA_PLAN) {
    if (existing.has(plan.email.toLowerCase())) {
      log(`- ${plan.name}: already there, skipped`);
      skipped += 1;
      continue;
    }
    const clock = await stripe.post("/v1/test_helpers/test_clocks", { frozen_time: String(start), name: `Demo invoices: ${plan.name}`.slice(0, 300) });
    const clockId = String(clock.id);
    const customer = await stripe.post("/v1/customers", {
      name: plan.name,
      email: plan.email,
      test_clock: clockId,
      "metadata[demo_testdata]": "1",
    });
    const customerId = String(customer.id);

    const invoices: { id: string; lateDays: number | null }[] = [];
    for (const inv of plan.invoices) {
      const invoice = await stripe.post("/v1/invoices", {
        customer: customerId,
        collection_method: "send_invoice",
        days_until_due: String(DAYS_UNTIL_DUE),
        auto_advance: "false",
        pending_invoice_items_behavior: "exclude",
        "metadata[demo_testdata]": "1",
      });
      const id = String(invoice.id);
      await stripe.post("/v1/invoiceitems", { customer: customerId, invoice: id, amount: String(inv.amount), currency: "usd", description: "Sponsored post (test data)" });
      await stripe.post(`/v1/invoices/${id}/finalize`, { auto_advance: "false" });
      invoices.push({ id, lateDays: inv.lateDays });
    }

    // Pay in order of payment day, moving the clock forward to each one.
    const toPay = invoices.filter((i) => i.lateDays !== null).sort((a, b) => (a.lateDays ?? 0) - (b.lateDays ?? 0));
    let clockAt = start;
    for (const inv of toPay) {
      const payAt = start + DAYS_UNTIL_DUE * DAY + (inv.lateDays === 0 ? -DAY : (inv.lateDays ?? 0) * DAY);
      if (payAt > clockAt) {
        await stripe.post(`/v1/test_helpers/test_clocks/${clockId}/advance`, { frozen_time: String(payAt) });
        await waitForClock(stripe, clockId, sleep);
        clockAt = payAt;
      }
      await stripe.post(`/v1/invoices/${inv.id}/pay`, { paid_out_of_band: "true" });
    }
    const late = plan.invoices.map((i) => (i.lateDays === null ? "unpaid" : i.lateDays === 0 ? "on time" : `${i.lateDays} days late`)).join(", ");
    log(`- ${plan.name} <${plan.email}>: ${plan.invoices.length} invoice(s): ${late}`);
    created += 1;
  }
  return { created, skipped };
}

async function main(): Promise<void> {
  const envLocal = path.resolve(process.cwd(), ".env.local");
  const key = readStripeKey(process.env, fs.existsSync(envLocal) ? fs.readFileSync(envLocal, "utf8") : null);
  assertTestKey(key);
  console.log("Stripe test mode: creating demo customers and invoices (this takes about a minute)...");
  const r = await createTestData(makeClient(key));
  console.log(`Done: ${r.created} customer(s) created, ${r.skipped} already there.`);
  console.log("Next: open /connect, unlock in /admin if asked, and press \"Connect Stripe (test mode)\".");
}

if (process.argv[1] && /stripe-test-data\.ts$/.test(process.argv[1])) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : "Failed.");
    process.exitCode = 1;
  });
}
