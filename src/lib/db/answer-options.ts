// Parse one-tap answer labels (designQuestions options, or free text) into numbers.
// Pure and deterministic. The label is always stored verbatim; the number is derived.
//
// days_to_pay mapping (first rule that matches wins), documented in docs/DECISIONS.md:
//   1. "net-N" / "net N" anywhere            -> N          "46-75 days (net-60)" -> 60
//   2. range "A-B" / "A to B" (any dash)      -> round((A+B)/2)   "30-45 days" -> 38
//   3. "under N" / "less than N" / "< N"     -> round(N/2)        "Under 30 days" -> 15
//   4. "N+" / "over N" / "more than N" / "> N" -> N + 15          "75+ days" -> 90
//   5. a single number "N" (e.g. "42 days")   -> N
//   6. anything else ("Not paid yet", "Not sure", "") -> null
// Values are clamped to >= 0 (the column has a CHECK >= 0).

/** Extra days added to an open-ended "N+" bucket. */
export const OPEN_ENDED_DAYS_PAD = 15;

const DASH = "[-‐-―~]";
const NUM = "(\\d+(?:\\.\\d+)?)";

function toInt(x: number): number {
  return Math.max(0, Math.round(x));
}

/** Map a days-to-pay option label to a day count, or null when it carries no number. */
export function parseDaysToPayOption(label: string | null | undefined): number | null {
  if (label == null) return null;
  const s = label.trim().toLowerCase().replace(/,/g, "");
  if (!s) return null;

  const net = s.match(new RegExp(`\\bnet\\s*${DASH}?\\s*${NUM}`));
  if (net) return toInt(Number(net[1]));

  const range = s.match(new RegExp(`${NUM}\\s*(?:${DASH}|to)\\s*${NUM}`));
  if (range) return toInt((Number(range[1]) + Number(range[2])) / 2);

  const under = s.match(new RegExp(`(?:under|less than|fewer than|<)\\s*${NUM}`));
  if (under) return toInt(Number(under[1]) / 2);

  const over = s.match(new RegExp(`(?:over|more than|>)\\s*${NUM}`)) ?? s.match(new RegExp(`${NUM}\\s*\\+`));
  if (over) return toInt(Number(over[1]) + OPEN_ENDED_DAYS_PAD);

  const single = s.match(new RegExp(`^\\D*${NUM}\\D*$`));
  if (single) return toInt(Number(single[1]));

  return null;
}

export interface RateRange {
  /** Lower bound in USD (0 for "Under $N"). */
  minUsd: number;
  /** Upper bound in USD; null for open-ended "$N+". */
  maxUsd: number | null;
  /** Midpoint for ranges; the bound itself for open-ended or single values. */
  midUsd: number;
}

function money(raw: string): number {
  const m = raw.match(/^(\d+(?:\.\d+)?)(k?)$/);
  if (!m) return NaN;
  return Number(m[1]) * (m[2] ? 1000 : 1);
}

/**
 * Parse a rate option label ("$1,500-$2,000", "Under $500", "$2,000+", "$1.8k") into USD.
 * rate_range stays TEXT in the DB (the label); this is for display/compare only. Null if no amount.
 */
export function parseRateRangeOption(label: string | null | undefined): RateRange | null {
  if (label == null) return null;
  const s = label.trim().toLowerCase().replace(/[,$\s]/g, "").replace(/usd|cad/g, "");
  if (!s) return null;
  const AMT = "(\\d+(?:\\.\\d+)?k?)";

  const range = s.match(new RegExp(`${AMT}(?:${DASH}|to)${AMT}`));
  if (range) {
    const a = money(range[1]);
    const b = money(range[2]);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      return { minUsd: lo, maxUsd: hi, midUsd: Math.round((lo + hi) / 2) };
    }
  }
  const under = s.match(new RegExp(`(?:under|lessthan|<)${AMT}`));
  if (under) {
    const n = money(under[1]);
    if (Number.isFinite(n)) return { minUsd: 0, maxUsd: n, midUsd: Math.round(n / 2) };
  }
  const over = s.match(new RegExp(`(?:over|morethan|>)${AMT}`)) ?? s.match(new RegExp(`${AMT}\\+`));
  if (over) {
    const n = money(over[1]);
    if (Number.isFinite(n)) return { minUsd: n, maxUsd: null, midUsd: n };
  }
  const single = s.match(new RegExp(`^\\D*?${AMT}(?:per.*|/.*)?$`));
  if (single) {
    const n = money(single[1]);
    if (Number.isFinite(n)) return { minUsd: n, maxUsd: n, midUsd: n };
  }
  return null;
}

/**
 * "Did deals come in?" tap -> answers.deals_came_in (managers feature). Leading word wins:
 * "yes" / "Yes, every month" -> yes; "no" / "None" / "Not really" -> no; anything else
 * ("unsure", "A few") -> unsure; empty -> null.
 */
export function parseDealsCameIn(label: string | null | undefined): "yes" | "no" | "unsure" | null {
  if (label == null) return null;
  const s = label.trim().toLowerCase();
  if (!s) return null;
  if (/^(yes|yeah|yep)\b/.test(s)) return "yes";
  if (/^(no|none|not really|nope)\b/.test(s)) return "no";
  return "unsure";
}
