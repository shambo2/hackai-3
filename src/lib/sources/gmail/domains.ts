// F13 Gmail metadata: email domains from From / To / Cc header values. Pure functions.
//
// Privacy: only the part after "@" ever leaves this file. Display names, local parts and
// comments are dropped here; callers never see or keep a full address.
import { domainToASCII } from "node:url";

/** Quoted strings ("Doe, Jane" or "old@x.example") and (comments) can hold "@" or commas. */
const QUOTED = /"(?:[^"\\]|\\.)*"/g;
const COMMENT = /\((?:[^()\\]|\\.)*\)/g;
/** Domain part after "@", up to the first delimiter. Unicode letters allowed (IDN). */
const AT_DOMAIN = /@([^\s<>()[\]",;:@]+)/g;

/**
 * Lowercase ASCII (punycode) domain, or null if it is not a plausible host name.
 * "Bücher.Example." -> "xn--bcher-kva.example".
 */
export function normalizeDomain(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.+$/, "");
  if (!trimmed || trimmed.length > 253 || !trimmed.includes(".")) return null;
  const ascii = domainToASCII(trimmed.toLowerCase());
  if (!ascii || ascii.length > 253) return null;
  const labels = ascii.split(".");
  if (labels.some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))) return null;
  // The last label must not be all digits (rules out bare IPv4 like 10.0.0.1).
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  return ascii;
}

/**
 * Distinct domains in one address-list header value, e.g.
 * `"Doe, Jane" <jane@a.example>, bob@B.example (Bob), Team: x@c.example;` -> a.example, b.example, c.example.
 */
export function domainsFromHeader(value: string): string[] {
  if (!value) return [];
  const cleaned = value.slice(0, 20_000).replace(QUOTED, " ").replace(COMMENT, " ");
  const out = new Set<string>();
  for (const m of cleaned.matchAll(AT_DOMAIN)) {
    const d = normalizeDomain(m[1]);
    if (d) out.add(d);
  }
  return [...out];
}

/**
 * The brand domain `domain` belongs to: an exact match, or a subdomain of it
 * ("mail.lumenskincare.example" -> "lumenskincare.example"). Null when none.
 * `brandDomains` must already be normalized (normalizeDomain).
 */
export function matchBrandDomain(domain: string, brandDomains: ReadonlySet<string>): string | null {
  if (brandDomains.has(domain)) return domain;
  let i = domain.indexOf(".");
  while (i !== -1) {
    const parent = domain.slice(i + 1);
    if (parent.includes(".") && brandDomains.has(parent)) return parent;
    i = domain.indexOf(".", i + 1);
  }
  return null;
}
