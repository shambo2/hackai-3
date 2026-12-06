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

const StripeListSchema = z.object({
  data: z.array(StripeInvoiceSchema),
  has_more: z.boolean(),
});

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
  /** Stripe had more than `cap` invoices. */
  capped: boolean;
}

/** Lists invoices newest first, following `has_more` until `cap`. Throws StripeFetchError. */
export async function fetchStripeInvoices(
  key: string,
  opts: { fetch?: FetchLike; cap?: number } = {},
): Promise<FetchedInvoices> {
  const doFetch: FetchLike = opts.fetch ?? ((input, init) => fetch(input, init));
  const cap = opts.cap ?? STRIPE_INVOICE_CAP;
  const invoices: StripeInvoice[] = [];
  let after: string | undefined;
  for (;;) {
    const remaining = cap - invoices.length;
    const params = new URLSearchParams({ limit: String(Math.min(PAGE_SIZE, Math.max(1, remaining))) });
    if (after) params.set("starting_after", after);
    let res: Response;
    try {
      res = await doFetch(`${STRIPE_API_BASE}/v1/invoices?${params.toString()}`, {
        method: "GET",
        headers: { authorization: `Bearer ${key}`, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
    } catch {
      throw new StripeFetchError(0);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new StripeFetchError(res.status);
    }
    const parsed = StripeListSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new StripeFetchError(502);
    const page = parsed.data.data;
    for (const inv of page) {
      if (invoices.length >= cap) return { invoices, capped: true };
      invoices.push(inv);
    }
    if (!parsed.data.has_more || page.length === 0) return { invoices, capped: false };
    if (invoices.length >= cap) return { invoices, capped: true };
    after = page[page.length - 1].id;
  }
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

export function detailLine(b: Pick<StripeBrandInvoices, "brandName" | "invoices" | "paid" | "overdue" | "avgDaysLate">): string {
  const head = `Invoice evidence: ${plural(b.invoices, "invoice")} to ${b.brandName}`;
  let tail: string;
  if (b.avgDaysLate === null) tail = b.paid > 0 ? `${b.paid} paid` : "none paid yet";
  else if (b.avgDaysLate === 0) tail = b.paid === b.invoices ? "paid on time" : `${b.paid} paid on time`;
  else tail = `paid on average ${plural(b.avgDaysLate, "day")} after due`;
  if (b.overdue > 0) tail += `, ${b.overdue} past due`;
  return `${head}, ${tail} (from Stripe)`;
}

export interface InvoiceSummary {
  brands: StripeBrandInvoices[];
  skipped: number;
  unmatchedInvoices: number;
}

const COUNTED = new Set(["open", "paid", "uncollectible"]);

/**
 * Per-brand aggregates. Drafts and voided invoices are skipped. Due = `due_date`, or `created`
 * when the invoice has none (charged automatically). Days late is averaged over paid invoices
 * and rounded to whole days.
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
      a = { brand: m.brand, by: m.by, invoices: 0, paid: 0, paidLate: 0, paidTimed: 0, unpaid: 0, overdue: 0, lateSum: 0, first: inv.created, last: inv.created };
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
      if (late > 0) a.paidLate += 1;
      a.last = Math.max(a.last, paidAt);
    } else if (inv.status === "paid") {
      // Paid with no timestamp: counted as paid, left out of the average.
      a.paid += 1;
    } else {
      a.unpaid += 1;
      if (due < nowUnix) a.overdue += 1;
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
      overdue: a.overdue,
      avgDaysLate: avg,
    };
    return {
      id: `stripe_inv_${a.brand.id}`,
      type: "invoice",
      source: "stripe",
      brandId: a.brand.id,
      matchedBy: a.by,
      detail: detailLine(base),
      paidLate: a.paidLate,
      unpaid: a.unpaid,
      firstAt: iso(a.first),
      lastAt: iso(a.last),
      ...base,
    };
  }
}
