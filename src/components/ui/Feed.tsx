import type { ReactNode } from "react";
import { cn } from "./cn";
import { Avatar } from "./Avatar";
import { StatusPill } from "./StatusPill";
import { Skeleton } from "./Skeleton";
import type { RouteStatus } from "./tokens";

export interface FeedItemProps {
  /** Who the event is about (insider or mutual). */
  name: string;
  seed?: string;
  /** e.g. "answered via Judge A" */
  action: ReactNode;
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
export function FeedItem({ name, seed, action, time, status, children, fresh, index, total, id, className }: FeedItemProps) {
  return (
    <article
      id={id}
      aria-posinset={index}
      aria-setsize={total}
      className={cn(
        "grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-md px-3 py-3",
        fresh && "motion-arrive",
        status === "stalled" && "motion-stall",
        className,
      )}
    >
      <Avatar name={name} seed={seed} size="md" decorative ring={fresh ? "live" : "none"} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-ink">{name}</span>
          <span className="text-ink-muted">{action}</span>
          {time ? <span className="tabular ml-auto text-caption text-ink-subtle">{time}</span> : null}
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

export type AnswerAgain = "yes" | "no" | "unsure";

export interface AnswerCardProps {
  answerId: string;
  /** DOM id so citations can link here (e.g. href="#ans_7"). Must be unique. */
  id?: string;
  rate?: string;
  daysToPay?: number;
  contact?: string;
  again?: AnswerAgain;
  redFlags?: string;
  note?: string;
  /** Insider name and the mutual it came through. */
  author?: string;
  via?: string;
  fresh?: boolean;
  loading?: boolean;
  className?: string;
}

const againCopy: Record<AnswerAgain, { text: string; color: string }> = {
  yes: { text: "Would work with again", color: "var(--success)" },
  no: { text: "Would not work with again", color: "var(--danger)" },
  unsure: { text: "Unsure about working again", color: "var(--ink-muted)" },
};

/** A structured insider answer. The numbers are the focal point. */
export function AnswerCard({ answerId, id, rate, daysToPay, contact, again, redFlags, note, author, via, fresh, loading, className }: AnswerCardProps) {
  const late = daysToPay !== undefined && daysToPay > 45;
  return (
    <div
      id={id}
      aria-busy={loading || undefined}
      className={cn("rounded-md border border-line bg-raised p-4", fresh && "motion-arrive", className)}
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Paid">{loading ? <Skeleton shape="text" width="5ch" /> : rate ?? "—"}</Field>
        <Field label="Days to pay" tone={late ? "danger" : undefined}>
          {loading ? <Skeleton shape="text" width="3ch" /> : daysToPay !== undefined ? `${daysToPay}d` : "—"}
        </Field>
        <Field label="Ask for" className="col-span-2 sm:col-span-1">
          {loading ? <Skeleton shape="text" width="7ch" /> : contact ?? "—"}
        </Field>
      </div>
      {note ? (
        <blockquote className="mt-3 border-l-2 border-line-strong pl-3 font-serif text-lead leading-snug text-ink text-pretty">
          &ldquo;{note}&rdquo;
        </blockquote>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption">
        {again ? (
          <span className="font-semibold" style={{ color: againCopy[again].color }}>
            {againCopy[again].text}
          </span>
        ) : null}
        {redFlags ? <span className="text-danger">Flag: {redFlags}</span> : null}
        <span className="ml-auto font-mono text-micro text-ink-subtle">
          {answerId}
          {author ? ` · ${author}` : ""}
          {via ? ` via ${via}` : ""}
        </span>
      </div>
    </div>
  );
}

function Field({ label, children, tone, className }: { label: string; children: ReactNode; tone?: "danger"; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-micro font-semibold uppercase tracking-[0.1em] text-ink-subtle">{label}</p>
      <p className={cn("tabular mt-0.5 truncate text-title font-semibold tracking-tight", tone === "danger" ? "text-danger" : "text-ink")}>
        {children}
      </p>
    </div>
  );
}
