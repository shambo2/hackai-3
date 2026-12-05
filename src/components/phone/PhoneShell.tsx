import type { ReactNode } from "react";
import { BRAND } from "@/config/brand";
import { Card, Icon, Skeleton, SkeletonText, Theme, cn, type IconName } from "@/components/ui";

/**
 * Phone page frame (375 px first): brand eyebrow at the top, content, and an optional
 * action bar pinned to the bottom thumb zone (safe-area aware).
 */
export function PhoneShell({ children, action, eyebrow }: { children: ReactNode; action?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <Theme theme="auto" root className="flex flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pb-6 pt-6">
        <p className="flex items-center justify-between gap-3 text-micro font-semibold uppercase tracking-[0.14em] text-ink-subtle">
          <span>{BRAND.name}</span>
          {eyebrow ? <span className="min-w-0 truncate normal-case tracking-normal">{eyebrow}</span> : null}
        </p>
        {children}
      </main>
      {action ? (
        <div className="sticky bottom-0 z-10 border-t border-line bg-bg">
          <div className="mx-auto w-full max-w-md px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">{action}</div>
        </div>
      ) : null}
    </Theme>
  );
}

export function PhoneHeadline({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <h1 className="font-serif text-display leading-tight text-ink text-balance">{children}</h1>
      {sub ? <p className="text-body text-ink-muted text-pretty">{sub}</p> : null}
    </header>
  );
}

/** Big centred end state: done, already done, closed, waiting. */
export function PhoneMessage({
  icon,
  tone = "neutral",
  title,
  children,
  busy,
}: {
  icon: IconName;
  tone?: "success" | "neutral";
  title: ReactNode;
  children?: ReactNode;
  busy?: boolean;
}) {
  return (
    <Card
      tone={tone === "success" ? "raised" : "default"}
      padding="lg"
      className="motion-arrive flex flex-col items-start gap-3"
      role="status"
      aria-live="polite"
      aria-busy={busy || undefined}
    >
      <span
        className={cn("tint-bg inline-flex size-12 items-center justify-center rounded-full", tone === "success" ? "text-success" : "text-ink-muted")}
        aria-hidden
      >
        <Icon name={icon} size={26} className={busy ? "motion-spin" : undefined} />
      </span>
      <h1 className="font-serif text-display leading-tight text-ink text-balance">{title}</h1>
      {children ? <div className="text-body text-ink-muted text-pretty">{children}</div> : null}
    </Card>
  );
}

export function PhoneSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-5" role="status" aria-label="Loading">
      <Skeleton shape="text" width="80%" className="h-9" />
      <Skeleton shape="text" width="60%" className="h-9" />
      <SkeletonText lines={2} />
      <Skeleton height={140} />
    </div>
  );
}
