"use client";

import type { ReactNode } from "react";
import { cn } from "./cn";
import { Avatar } from "./Avatar";
import { StatusPill } from "./StatusPill";
import { Skeleton } from "./Skeleton";
import { Icon, type IconName } from "./Icon";
import type { AnswerAgain, RouteStatus } from "@/lib/api/enums";

export interface FeedItemProps {
  /** Who the event is about (insider or mutual). */
  name: string;
  seed?: string;
  /** e.g. "answered via Judge A" */
  action?: ReactNode;
  /** An event about the network, not a person (a new connection): an icon tile replaces the avatar. */
  icon?: IconName;
  /** Time label, e.g. "now", "12s". */
  time?: string;
  status?: RouteStatus;
  /** Body: a quote, an AnswerCard, a note. */
  children?: ReactNode;
  /** Just arrived over SSE: slide in + warm highlight that fades in 1.2 s. */
  fresh?: boolean;
  /** For aria-setsize / aria-posinset inside role="feed". */
  index?: number;
  total?: number;
  id?: string;
  className?: string;
}

/** One event in the live feed (answer arriving, route forwarded, stalled). */
export function FeedItem({ name, seed, action, icon, time, status, children, fresh, index, total, id, className }: FeedItemProps) {
  return (
    <article
      id={id}
      aria-posinset={index}
      aria-setsize={total}
      // A newest-first column (useScrollGlide) anchors on items: older ones glide down, not jump.
      data-glide-anchor=""
      className={cn(
        "grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-lg px-3 py-3",
        fresh && "motion-arrive",
        className,
      )}
    >
      {icon ? (
        // Same footprint as the md avatar, so rows keep one rhythm.
        <span aria-hidden className="tint-bg inline-flex size-9 items-center justify-center rounded-full text-info">
          <Icon name={icon} />
        </span>
      ) : (
        <Avatar
          name={name}
          seed={seed}
          size="md"
          decorative
          ring={fresh ? "live" : "none"}
          className={status === "stalled" ? "motion-stall" : undefined}
        />
      )}
      <div className="min-w-0">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="min-w-0 max-w-full truncate font-semibold text-ink" title={name}>
              {name}
            </span>
            {action ? <span className="min-w-0 text-ink-muted">{action}</span> : null}
          </p>
          {time ? <span className="tabular shrink-0 whitespace-nowrap text-caption text-ink-subtle">{time}</span> : null}
        </div>
        {status ? <StatusPill status={status} size="sm" className="mt-1.5" /> : null}
      </div>
      {children ? <div className="col-start-2 min-w-0">{children}</div> : null}
    </article>
  );
}

export function FeedItemSkeleton() {
  return (
    <div aria-hidden className="grid grid-cols-[auto_1fr] gap-3 px-3 py-3">
      <Skeleton shape="circle" width={36} height={36} />
      <div className="flex flex-col gap-2 pt-1">
        <Skeleton shape="text" width="55%" />
        <Skeleton shape="text" width="80%" />
      </div>
    </div>
  );
}

export interface FeedProps {
  children: ReactNode;
  label: string;
  busy?: boolean;
  className?: string;
}

/** Live feed container (role="feed"); newest first. */
export function Feed({ children, label, busy, className }: FeedProps) {
  return (
    <div role="feed" aria-label={label} aria-busy={busy || undefined} className={cn("flex flex-col gap-1", className)}>
      {children}
    </div>
  );
}

export type { AnswerAgain };

/** Without stated terms, pay counts as late only past this many days (net-60 plus slack). */
export const LATE_FALLBACK_DAYS = 75;

/** Parse "net-60" / "Net 30" / "NET60" from a label; undefined when absent. */
export function parseNetTerms(label?: string | null): number | undefined {
  if (!label) return undefined;
  const m = /\bnet[\s-]?(\d{1,3})\b/i.exec(label);
  return m ? Number(m[1]) : undefined;
}

/**
 * Late means slower than the brand's own terms: days > net-N when the label states terms,
 * otherwise days > LATE_FALLBACK_DAYS. Net-60 paid in 60 days is on time.
 */
export function isLatePayment(daysToPay?: number | null, termsLabel?: string | null): boolean {
  if (daysToPay === undefined || daysToPay === null) return false;
  return daysToPay > (parseNetTerms(termsLabel) ?? LATE_FALLBACK_DAYS);
}

export interface AnswerCardProps {
  /** Answer id: kept as data-answer-id for tests and debugging, never shown (no raw ids on screen). */
  answerId?: string;
  /** DOM id so citations can link here (e.g. href="#ans_7"). Must be unique. */
  id?: string;
  rate?: string;
  daysToPay?: number;
  /** The tapped pay label, e.g. "46-75 days (net-60)". Net-N in it sets what counts as late. */
  daysToPayLabel?: string;
  contact?: string;
  again?: AnswerAgain;
  redFlags?: string;
  note?: string;
  /** Manager checks only: the tapped commission label, e.g. "30%+". */
  commission?: string;
  /** Manager checks only: the tapped contract length, e.g. "24 months or more". */
  contractLength?: string;
  /** Manager checks only: the tapped exit terms, e.g. "Had to pay to leave". */
  exitTerms?: string;
  /** Manager checks only: did the manager bring paid deals. */
  dealsCameIn?: AnswerAgain;
  /** Insider name and the mutual it came through. */
  author?: string;
  via?: string;
  fresh?: boolean;
  loading?: boolean;
  className?: string;
}

const dealsCopy: Record<AnswerAgain, string> = {
  yes: "Brought paid deals",
  no: "Brought no paid deals",
  unsure: "Not sure about deals",
};

const againCopy: Record<AnswerAgain, { text: string; color: string }> = {
  yes: { text: "Would work with again", color: "var(--success)" },
  no: { text: "Would not work with again", color: "var(--danger)" },
  unsure: { text: "Unsure about working again", color: "var(--ink-muted)" },
};

/** Manager answers (a commission is set) talk about signing, not working together. */
const signAgainText: Record<AnswerAgain, string> = {
  yes: "Would sign again",
  no: "Would not sign again",
  unsure: "Unsure about signing again",
};

/** A structured insider answer. The numbers are the focal point. */
export function AnswerCard({
  answerId,
  id,
  rate,
  daysToPay,
  daysToPayLabel,
  contact,
  again,
  redFlags,
  note,
  commission,
  contractLength,
  exitTerms,
  dealsCameIn,
  author,
  via,
  fresh,
  loading,
  className,
}: AnswerCardProps) {
  const late = isLatePayment(daysToPay, daysToPayLabel);
  const terms = parseNetTerms(daysToPayLabel);
  // People, not ids: "Sam Okafor via Judge A". The board's feed row already names them, so it passes neither.
  const meta = [author, via ? `via ${via}` : null].filter(Boolean).join(" ");
  const showFields = loading || Boolean(rate) || daysToPay !== undefined || Boolean(contact) || Boolean(commission || contractLength || exitTerms);
  return (
    <div
      id={id}
      data-answer-id={answerId || undefined}
      aria-busy={loading || undefined}
      className={cn("plate @container rounded-lg p-4", fresh && "motion-arrive", className)}
    >
      {/* Numbers never truncate. "Ask for" is free text: always its own row, wrapping, never cut. */}
      {/* Untapped fields are left out, not shown as a dash: an answer shows only what was said. */}
      {showFields ? (
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        {loading || rate ? <Field label="Paid">{loading ? <Skeleton shape="text" width="5ch" /> : rate}</Field> : null}
        {loading || daysToPay !== undefined ? (
        <Field
          label="Days to pay"
          tone={late ? "danger" : undefined}
          after={
            late && !loading ? (
              <span className="inline-flex items-center gap-1 text-caption font-semibold tracking-normal">
                <Icon name="alert" className="shrink-0" />
                late
              </span>
            ) : terms !== undefined && daysToPay !== undefined && !loading ? (
              <span className="text-caption font-semibold tracking-normal text-ink-muted">on net-{terms}</span>
            ) : null
          }
        >
          {loading ? <Skeleton shape="text" width="3ch" /> : `${daysToPay}d`}
        </Field>
        ) : null}
        {/* Manager answers: the cut is the key number; contract and exit terms are free text. */}
        {commission && !loading ? <Field label="Cut">{commission}</Field> : null}
        {contractLength && !loading ? <Field label="Contract">{contractLength}</Field> : null}
        {exitTerms && !loading ? (
          <Field label="Leaving" wrap className="basis-full">
            {exitTerms}
          </Field>
        ) : null}
        {loading || contact ? (
          <Field label="Ask for" wrap className="basis-full">
            {loading ? <Skeleton shape="text" width="7ch" /> : contact}
          </Field>
        ) : null}
      </div>
      ) : null}
      {note ? (
        <blockquote className={cn("font-serif text-lead leading-snug text-ink text-pretty", showFields && "mt-3")}>
          &ldquo;{note}&rdquo;
        </blockquote>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
        {again ? (
          <span className="font-semibold" style={{ color: againCopy[again].color }}>
            {commission ? signAgainText[again] : againCopy[again].text}
          </span>
        ) : null}
        {dealsCameIn ? <span className="font-semibold text-ink-muted">{dealsCopy[dealsCameIn]}</span> : null}
        {redFlags ? (
          <span className="inline-flex items-center gap-1 text-danger">
            <Icon name="flag" className="shrink-0" />
            Flag: {redFlags}
          </span>
        ) : null}
        {meta ? (
          <span className="ml-auto min-w-0 max-w-full truncate text-caption text-ink-muted" title={meta}>
            {meta}
          </span>
        ) : null}
      </div>
    </div>
  );
}

interface FieldProps {
  label: string;
  children: ReactNode;
  tone?: "danger";
  /** Inline qualifier after the value, e.g. an icon + "late". */
  after?: ReactNode;
  /** Free text (a contact name) wraps onto more lines; numbers never break. */
  wrap?: boolean;
  className?: string;
}

function Field({ label, children, tone, after, wrap, className }: FieldProps) {
  return (
    <div className={cn(wrap && "min-w-0", className)}>
      <p className="whitespace-nowrap text-caption font-medium text-ink-subtle">{label}</p>
      <p
        className={cn(
          "tabular mt-0.5 text-title font-semibold tracking-tight",
          wrap ? "break-words text-pretty" : "flex flex-wrap items-baseline gap-x-2 whitespace-nowrap",
          tone === "danger" ? "text-danger" : "text-ink",
        )}
      >
        {wrap ? children : <span>{children}</span>}
        {after}
      </p>
    </div>
  );
}
