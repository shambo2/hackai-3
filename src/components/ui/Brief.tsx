import type { ReactNode } from "react";
import { cn } from "./cn";
import { Icon, type IconName } from "./Icon";
import { CitationMark, type CitationSource } from "./CitationMark";
import { StatusPill } from "./StatusPill";
import { Skeleton } from "./Skeleton";
import { briefKindLabel, claimStatusLabel, type BriefKind, type ClaimStatus } from "./tokens";

const kindStyle: Record<BriefKind, { color: string; icon: IconName }> = {
  ask_for: { color: "var(--success)", icon: "check" },
  avoid: { color: "var(--danger)", icon: "x" },
  contact: { color: "var(--info)", icon: "users" },
  // Not ember: ember is reserved for the one live thing on screen.
  opener: { color: "var(--cat-lilac)", icon: "quote" },
  red_flag: { color: "var(--danger)", icon: "flag" },
};

export interface BriefItemProps {
  kind: BriefKind;
  children: ReactNode;
  /**
   * Every brief line cites at least one answer/evidence id (F9). Typed as a
   * non-empty tuple; an empty array at runtime renders nothing.
   */
  citations: readonly [CitationSource, ...CitationSource[]];
  /** Position in the list; drives the stagger delay. */
  index?: number;
  /** Animate in (stagger) when the brief first appears. */
  animate?: boolean;
  /** Global source number per citation (matches a Sources list); defaults to 1..n per line. */
  citationNumbers?: readonly (number | string)[];
  /**
   * "compact": up to two lines for the board's close, beside the offer check: kind icon and
   * label, the line (wraps to 2, tap to read it whole), citations on the right. Default "full".
   */
  density?: "full" | "compact";
  className?: string;
}

/** One talking point with visible citations. */
export function BriefItem({ kind, children, citations, index = 0, animate = true, citationNumbers, density = "full", className }: BriefItemProps) {
  // F9: never show an uncited brief line, even if untyped data slips through.
  if (!Array.isArray(citations) || citations.length === 0) return null;
  const k = kindStyle[kind];
  const marks = citations.map((c, i) => <CitationMark key={c.id} source={c} index={citationNumbers?.[i] ?? i + 1} />);
  if (density === "compact") {
    return (
      <li className={cn("flex min-h-9 items-start gap-2", animate && "motion-stagger", className)} style={{ ["--i" as string]: index }} data-density="compact">
        <span className="flex min-h-9 w-34 shrink-0 items-center gap-2" style={{ color: k.color }}>
          <Icon name={k.icon} className="shrink-0" />
          <span className="text-caption font-semibold">{briefKindLabel[kind]}</span>
        </span>
        <details className="group min-w-0 flex-1">
          <summary
            title={typeof children === "string" ? children : undefined}
            className="flex min-h-9 cursor-pointer list-none items-center rounded-sm [&::-webkit-details-marker]:hidden"
          >
            <span className="min-w-0 line-clamp-2 text-body leading-snug text-ink group-open:line-clamp-none">{children}</span>
          </summary>
        </details>
        <span className="flex min-h-9 shrink-0 items-center">{marks}</span>
      </li>
    );
  }
  return (
    <li
      className={cn("grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 py-3", animate && "motion-stagger", className)}
      style={{ ["--i" as string]: index }}
    >
      <span
        className="tint-bg mt-0.5 inline-flex size-9 items-center justify-center rounded-full"
        style={{ color: k.color }}
        aria-hidden
      >
        <Icon name={k.icon} />
      </span>
      <div className="min-w-0">
        <p className="text-caption font-semibold" style={{ color: k.color }}>
          {briefKindLabel[kind]}
        </p>
        <p className={cn("mt-0.5 text-ink text-pretty", kind === "opener" ? "font-serif text-lead leading-snug" : "text-body")}>
          {children}
          {marks}
        </p>
      </div>
    </li>
  );
}

export function BriefItemSkeleton() {
  return (
    <li aria-hidden className="grid grid-cols-[auto_1fr] gap-3 py-3">
      <Skeleton width={32} height={32} />
      <span className="flex flex-col gap-2 pt-1">
        <Skeleton shape="text" width="18%" />
        <Skeleton shape="text" width="92%" />
        <Skeleton shape="text" width="60%" />
      </span>
    </li>
  );
}

export interface FlagRowProps {
  /** The claim lifted from the pasted offer. */
  claim: ReactNode;
  status: ClaimStatus;
  /** Why: what the insiders or public facts say. */
  reason?: ReactNode;
  citations?: CitationSource[];
  index?: number;
  animate?: boolean;
  /** Global source number per citation; defaults to 1..n per row. */
  citationNumbers?: readonly (number | string)[];
  /**
   * "compact": for the board's close: status pill, then for a contradicted claim a topic tag and
   * its reason ("Sender · Lumen's real site is…", wraps to 2 lines), otherwise the claim on one
   * line; tap for the full text; citations on
   * the right. Default "full".
   */
  density?: "full" | "compact";
  /** Compact contradicted rows: the topic shown before the reason; defaults to claimTag(claim). */
  tag?: string;
  className?: string;
}

/** Topic words for a claim, checked in order (fee before rate: "$149 fee" is a fee, not a rate). */
const CLAIM_TAGS: readonly [RegExp, string][] = [
  [/\b(sender|domain|official|partner|writing from|e-?mailed from|on behalf)\b/i, "Sender"],
  [/\b(fee|upfront|up-front|deposit|starter[- ]?kit|pay (us|first))\b/i, "Upfront fee"],
  [/\bnet[\s-]?\d+|\bpaid (with)?in\b|\bpayment terms\b|\bdays? to pay\b/i, "Pay terms"],
  [/\$\s?\d|\bper (reel|post|video|story)\b|\brate\b|\bpays?\b/i, "Rate"],
  [/\bapprov|\bpersonally\b|\bselected\b|\bhand-?picked\b/i, "Approval"],
  [/\bexpires?\b|\bdeadline\b|\b\d+\s?(hours?|hrs?)\b|\btoday\b|\burgent/i, "Deadline"],
  [/\bexclusiv/i, "Exclusivity"],
  [/\b(usage|rights|whitelist)/i, "Usage rights"],
];

/**
 * A 2-3 word topic for a claim ("Sender", "Upfront fee", "Pay terms"), so a compact row that
 * leads with the reason still says what it is about. Display only; falls back to the claim's
 * first two words. Pure; unit-tested.
 */
export function claimTag(claim: string): string {
  const hit = CLAIM_TAGS.find(([re]) => re.test(claim));
  if (hit) return hit[1];
  const words = claim.replace(/^(the|a|an)\s+/i, "").split(/\s+/).filter(Boolean).slice(0, 2).join(" ");
  const short = words.length > 18 ? `${words.slice(0, 17)}…` : words;
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/** Claim order for every offer panel: what to worry about first. */
export const claimOrder: Record<ClaimStatus, number> = { contradicted: 0, unverified: 1, consistent: 2 };

/** Stable sort: contradicted, then unverified, then consistent; ties keep their order. */
export function sortClaims<T extends { status: ClaimStatus }>(flags: readonly T[]): T[] {
  return flags.map((f, i) => [f, i] as const).sort((a, b) => claimOrder[a[0].status] - claimOrder[b[0].status] || a[1] - b[1]).map(([f]) => f);
}

/** One checked claim in the red-flags panel. */
export function FlagRow({ claim, status, reason, citations = [], index = 0, animate = true, citationNumbers, density = "full", tag: claimTagProp, className }: FlagRowProps) {
  if (density === "compact") {
    const title = [typeof claim === "string" ? `“${claim}”` : null, claimStatusLabel[status], typeof reason === "string" ? reason : null].filter(Boolean).join(" · ");
    // A contradicted claim leads with WHY (the reason); the claim itself is one tap away.
    const leadWithReason = status === "contradicted" && reason;
    const tag = leadWithReason ? (claimTagProp ?? (typeof claim === "string" ? claimTag(claim) : null)) : null;
    return (
      <li
        className={cn(
          "flex min-h-10 items-start gap-3 rounded-lg py-0.5 pl-2 pr-2",
          // No edge bars: a contradicted row carries a red wash (with the pill's icon and word); the rest sit bare.
          status === "contradicted" && "bg-[color-mix(in_oklab,var(--danger)_7%,transparent)] [--tint:5%]",
          animate && "motion-stagger",
          className,
        )}
        style={{ ["--i" as string]: index }}
        data-density="compact"
        data-status={status}
      >
        {/* Fixed-width pill column so the lines align and the status reads first. */}
        <span className="flex min-h-9 w-[9.5rem] shrink-0 items-center">
          <StatusPill kind="claim" status={status} size="sm" />
        </span>
        {/* Native disclosure: works without JS; tap the line to read the claim and the reason in full. */}
        <details className="group min-w-0 flex-1">
          <summary title={title || undefined} className="flex min-h-9 cursor-pointer list-none items-center rounded-sm [&::-webkit-details-marker]:hidden">
            {leadWithReason ? (
              <span className="min-w-0 line-clamp-2 text-body leading-snug text-ink group-open:line-clamp-none">
                {/* "Sender · Lumen's real site is…": the topic first, so the reason never reads out of context. */}
                {tag ? (
                  <>
                    <span className="font-semibold">{tag}</span>
                    <span className="text-ink-muted"> · </span>
                  </>
                ) : null}
                {reason}
              </span>
            ) : (
              <span className="min-w-0 truncate text-body font-medium text-ink group-open:whitespace-normal">&ldquo;{claim}&rdquo;</span>
            )}
          </summary>
          {leadWithReason ? (
            <p className="pb-2 text-caption text-ink-muted text-pretty">Claim: &ldquo;{claim}&rdquo;</p>
          ) : reason ? (
            <p className="pb-2 text-caption text-ink-muted text-pretty">{reason}</p>
          ) : null}
        </details>
        {citations.length ? (
          <span className="flex min-h-9 shrink-0 items-center">
            {citations.map((c, i) => (
              <CitationMark key={c.id} source={c} index={citationNumbers?.[i] ?? i + 1} />
            ))}
          </span>
        ) : null}
      </li>
    );
  }
  return (
    <li
      className={cn(
        "grid gap-2 rounded-lg py-3 pl-4 pr-3 sm:grid-cols-[1fr_auto] sm:items-start sm:gap-4",
        // Tinted row: halve nested tints (pill, citations) so stacked washes keep AA. Others sit on a plate.
        status === "contradicted" ? "bg-[color-mix(in_oklab,var(--danger)_7%,transparent)] [--tint:5%]" : "plate",
        animate && "motion-stagger",
        className,
      )}
      style={{ ["--i" as string]: index }}
      data-status={status}
    >
      <div className="min-w-0">
        <p className="text-body font-medium text-ink text-pretty">&ldquo;{claim}&rdquo;</p>
        {reason ? (
          <p className="mt-1 text-caption text-ink-muted text-pretty">
            {reason}
            {citations.map((c, i) => (
              <CitationMark key={c.id} source={c} index={citationNumbers?.[i] ?? i + 1} />
            ))}
          </p>
        ) : null}
      </div>
      <StatusPill kind="claim" status={status} className="justify-self-start" />
    </li>
  );
}
