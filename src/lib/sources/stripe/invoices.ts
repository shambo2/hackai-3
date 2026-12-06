// Stripe invoices -> per-brand payment aggregates (PRD P1 "Invoices (Stripe)").
// fetchStripeInvoices: plain fetch to api.stripe.com (no SDK), paginated, capped.
// summarizeInvoices: pure; matches each invoice's customer to a brand and keeps only counts,
// an average number of days late and first/last dates. Emails and names are read once for
// matching and dropped; nothing about an unmatched customer leaves this function but a count.
import { z } from "zod";
import { STRIPE_INVOICE_CAP, type StripeBrandInvoices } from "@/lib/api/stripe";

export const STRIPE_API_BASE = "https://api.stripe.com";
const PAGE_SIZE = 100;
const PAGE_TIMEOUT_MS = 10_000;
const DAY_S = 86_400;

/** The few invoice fields we read. zod strips everything else (amounts, lines, addresses). */
const StripeInvoiceSchema = z.object({
  id: z.string().min(1).max(255),
  status: z.string().nullable().optional(),
  customer_email: z.string().nullable().optional(),
  customer_name: z.string().nullable().optional(),
  created: z.number(),
  due_date: z.number().nullable().optional(),
  status_transitions: z.object({ paid_at: z.number().nullable().optional() }).nullable().optional(),
});
export type StripeInvoice = z.infer<typeof StripeInvoiceSchema>;

const listOf = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), has_more: z.boolean() });
const InvoiceList = listOf(StripeInvoiceSchema);
/** Test clocks and customers: only the id is read (never a customer's email or name here). */
const IdList = listOf(z.object({ id: z.string().min(1).max(255) }));

/** Whole import budget: Stripe calls stop after this long or this many requests. */
export const STRIPE_TOTAL_TIMEOUT_MS = 25_000;
export const STRIPE_MAX_REQUESTS = 60;

/** Why a fetch failed, without any response body (it could echo request details). */
export class StripeFetchError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(status === 401 ? "Stripe did not accept the key." : status === 0 ? "Stripe did not answer." : `Stripe answered ${status}.`);
    this.name = "StripeFetchError";
    this.status = status;
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface FetchedInvoices {
  invoices: StripeInvoice[];
  /** Stopped before reading everything: more than `cap` invoices, or the time/request budget ran out. */
  capped: boolean;
}

/**
 * Lists invoices, newest first, following `has_more`, then the invoices of customers that sit
 * on test clocks (a plain invoice list leaves those out): test clocks -> their customers ->
 * each customer's invoices. Deduplicated by invoice id, at most `cap`, within
 * STRIPE_TOTAL_TIMEOUT_MS and STRIPE_MAX_REQUESTS. Throws StripeFetchError.
 */
export async function fetchStripeInvoices(
  key: string,
  opts: { fetch?: FetchLike; cap?: number; now?: () => number } = {},
): Promise<FetchedInvoices> {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const clock = opts.now ?? Date.now;
  const cap = opts.cap ?? STRIPE_INVOICE_CAP;
  const deadline = clock() + STRIPE_TOTAL_TIMEOUT_MS;
  const byId = new Map<string, StripeInvoice>();
  let requests = 0;
  let capped = false;

  const budgetLeft = () => requests < STRIPE_MAX_REQUESTS && clock() < deadline;

  /** One GET. null = skip quietly (`soft` statuses, e.g. a restricted key without test-clock access). */
  async function get<T extends z.ZodType>(path: string, params: Record<string, string>, schema: T, soft: number[] = []): Promise<z.infer<T> | null> {
    requests += 1;
    let res: Response;
    try {
      res = await doFetch(`${STRIPE_API_BASE}${path}?${new URLSearchParams(params).toString()}`, {
        method: "GET",
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(1, Math.min(PAGE_TIMEOUT_MS, deadline - clock()))),
      });
    } catch {
      throw new StripeFetchError(0);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      if (soft.includes(res.status)) return null;
      throw new StripeFetchError(res.status);
    }
    const parsed = schema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new StripeFetchError(502);
    return parsed.data as z.infer<T>;
  }

  /** Pages through /v1/invoices with `filter`, adding new ids. false = stop everything (cap or budget). */
  async function collect(filter: Record<string, string>): Promise<boolean> {
    let after: string | undefined;
    for (;;) {
      if (byId.size >= cap || !budgetLeft()) {
        capped = true;
        return false;
      }
      const params: Record<string, string> = { ...filter, limit: String(Math.min(PAGE_SIZE, Math.max(1, cap - byId.size))) };
      if (after) params.starting_after = after;
      const page = await get("/v1/invoices", params, InvoiceList);
      if (!page) return true;
      for (const inv of page.data) {
        if (byId.has(inv.id)) continue;
        if (byId.size >= cap) {
          capped = true;
          return false;
        }
        byId.set(inv.id, inv);
      }
      if (!page.has_more || page.data.length === 0) return true;
      after = page.data[page.data.length - 1].id;
    }
  }

  const done = () => ({ invoices: [...byId.values()], capped });

  if (!(await collect({}))) return done();

  // Test-clock customers. 403/404: a restricted key without test-clock access; skip that part.
  if (!budgetLeft()) return { invoices: [...byId.values()], capped: true };
  const clocks = await get("/v1/test_helpers/test_clocks", { limit: String(PAGE_SIZE) }, IdList, [403, 404]);
  for (const c of clocks?.data ?? []) {
    if (!budgetLeft()) return { invoices: [...byId.values()], capped: true };
    const customers = await get("/v1/customers", { test_clock: c.id, limit: String(PAGE_SIZE) }, IdList);
    for (const cu of customers?.data ?? []) {
      if (!(await collect({ customer: cu.id }))) return done();
    }
  }
  return done();
}

export interface BrandForMatch {
  id: string;
  name: string;
  domain: string;
}

/** Whole days from due to paid, never negative (paid early or on the day = 0). */
export function daysLate(dueUnix: number, paidUnix: number): number {
  return Math.max(0, Math.round((paidUnix - dueUnix) / DAY_S));
}

function emailDomain(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return null;
  return email.slice(at + 1).trim().toLowerCase() || null;
}

/** Brand for an invoice: email domain (exact or a subdomain) first, then the exact name. */
export function matchBrand(
  inv: Pick<StripeInvoice, "customer_email" | "customer_name">,
  brands: readonly BrandForMatch[],
): { brand: BrandForMatch; by: "domain" | "name" } | null {
  const domain = emailDomain(inv.customer_email);
  if (domain) {
    const b = brands.find((x) => {
      const d = x.domain.trim().toLowerCase();
      return d !== "" && (domain === d || domain.endsWith(`.${d}`));
    });
    if (b) return { brand: b, by: "domain" };
  }
  const name = inv.customer_name?.trim().toLowerCase();
  if (name) {
    const b = brands.find((x) => x.name.trim().toLowerCase() === name);
    if (b) return { brand: b, by: "name" };
  }
  return null;
}

const iso = (unix: number) => new Date(unix * 1000).toISOString();
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type LineInput = Pick<StripeBrandInvoices, "brandName" | "invoices" | "paid" | "paidLate" | "unpaid" | "overdue" | "lateAvgDays">;

/** How the paid invoices went, never "on time" when one was late. null when none was paid. */
function paidPhrase(b: LineInput, unit: (n: number) => string): string | null {
  if (b.paid === 0) return null;
  if (b.paidLate === 0) return b.paid === b.invoices ? "paid on time" : `${b.paid} paid on time`;
  const days = b.lateAvgDays ?? 0;
  if (b.paidLate === b.paid) return b.paidLate === 1 ? `paid ${unit(days)}` : `paid on average ${unit(days)}`;
  return `${b.paidLate} of ${b.paid} paid late, ${b.paidLate === 1 ? "" : "on average "}${unit(days)}`;
}

/** Evidence-style line: "Invoice evidence: 3 invoices to Lumen Skincare, paid on average 41 days after due (from Stripe)". */
export function detailLine(b: LineInput): string {
  const parts = [paidPhrase(b, (d) => `${plural(d, "day")} after due`) ?? "none paid yet"];
  if (b.unpaid > 0 && b.paid > 0) parts.push(`${b.unpaid} unpaid`);
  if (b.overdue > 0) parts.push(`${b.overdue} past due`);
  return `Invoice evidence: ${plural(b.invoices, "invoice")} to ${b.brandName}, ${parts.join(", ")} (from Stripe)`;
}

export interface InvoiceSummary {
  brands: StripeBrandInvoices[];
  skipped: number;
  unmatchedInvoices: number;
}

const COUNTED = new Set(["open", "paid", "uncollectible"]);

/**
 * Per-brand aggregates. Drafts and voided invoices are skipped. Due = `due_date`, or `created`
 * when the invoice has none (charged automatically). avgDaysLate is averaged over paid invoices
 * (early = 0), lateAvgDays over the late ones only; both rounded to whole days. Overdue = unpaid
 * with a due_date in the past.
 */
export function summarizeInvoices(invoices: readonly StripeInvoice[], brands: readonly BrandForMatch[], now: Date): InvoiceSummary {
  const nowUnix = Math.floor(now.getTime() / 1000);
  type Acc = {
    brand: BrandForMatch;
    by: "domain" | "name";
    invoices: number;
    paid: number;
    paidLate: number;
    /** Paid invoices with a paid_at timestamp (the average's denominator). */
    paidTimed: number;
    unpaid: number;
    overdue: number;
    lateSum: number;
    /** Days late summed over the late-paid invoices only. */
    lateOnlySum: number;
    first: number;
    last: number;
  };
  const acc = new Map<string, Acc>();
  let skipped = 0;
  let unmatched = 0;

  for (const inv of invoices) {
    if (!inv.status || !COUNTED.has(inv.status)) {
      skipped += 1;
      continue;
    }
    const m = matchBrand(inv, brands);
    if (!m) {
      unmatched += 1;
      continue;
    }
    let a = acc.get(m.brand.id);
    if (!a) {
      a = { brand: m.brand, by: m.by, invoices: 0, paid: 0, paidLate: 0, paidTimed: 0, unpaid: 0, overdue: 0, lateSum: 0, lateOnlySum: 0, first: inv.created, last: inv.created };
      acc.set(m.brand.id, a);
    }
    if (m.by === "domain") a.by = "domain";
    a.invoices += 1;
    const due = inv.due_date ?? inv.created;
    const paidAt = inv.status_transitions?.paid_at ?? null;
    a.first = Math.min(a.first, inv.created);
    a.last = Math.max(a.last, inv.created);
    if (inv.status === "paid" && paidAt !== null) {
      const late = daysLate(due, paidAt);
      a.paid += 1;
      a.paidTimed += 1;
      a.lateSum += late;
      if (late > 0) {
        a.paidLate += 1;
        a.lateOnlySum += late;
      }
      a.last = Math.max(a.last, paidAt);
    } else if (inv.status === "paid") {
      // Paid with no timestamp: counted as paid, left out of the average.
      a.paid += 1;
    } else {
      a.unpaid += 1;
      // Overdue needs a real due date in the past; no due_date = unpaid, not overdue.
      if (inv.due_date != null && inv.due_date < nowUnix) a.overdue += 1;
    }
  }

  const out = [...acc.values()].map(finish);
  out.sort((x, y) => y.invoices - x.invoices || x.brandName.localeCompare(y.brandName));
  return { brands: out, skipped, unmatchedInvoices: unmatched };

  function finish(a: Acc): StripeBrandInvoices {
    const avg = a.paidTimed > 0 ? Math.round(a.lateSum / a.paidTimed) : null;
    const base = {
      brandName: a.brand.name,
      invoices: a.invoices,
      paid: a.paid,
      paidLate: a.paidLate,
      unpaid: a.unpaid,
      overdue: a.overdue,
      avgDaysLate: avg,
      lateAvgDays: a.paidLate > 0 ? Math.round(a.lateOnlySum / a.paidLate) : null,
    };
    return {
      id: `stripe_inv_${a.brand.id}`,
      type: "invoice",
      source: "stripe",
      brandId: a.brand.id,
      matchedBy: a.by,
      detail: detailLine(base),
      firstAt: iso(a.first),
      lastAt: iso(a.last),
      ...base,
    };
  }
}
