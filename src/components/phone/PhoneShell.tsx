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
        <p className="flex items-center justify-between gap-3 text-caption font-semibold text-ink-subtle">
          <span>{BRAND.name}</span>
          {eyebrow ? <span className="min-w-0 truncate font-medium">{eyebrow}</span> : null}
        </p>
        {children}
      </main>
      {action ? (
        // The action floats in a glass tray over the content (thumb zone, safe-area aware); the tap target is unchanged.
        <div className="sticky bottom-0 z-10 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <div className="glass mx-auto w-full max-w-md rounded-[34px] p-2">{action}</div>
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
      tone="glass"
      padding="lg"
      className="motion-sheet flex flex-col items-center gap-3 text-center"
      role="status"
      aria-live="polite"
      aria-busy={busy || undefined}
    >
      {/* Success pops in with one soft ring (motion-pop); waiting and closed stay still. */}
      <span
        className={cn(
          "tint-bg mb-2 inline-flex size-16 items-center justify-center rounded-full",
          tone === "success" ? "motion-pop text-success" : "text-ink-muted",
        )}
        aria-hidden
      >
        <Icon name={icon} size={32} strokeWidth={tone === "success" ? 2.5 : undefined} className={busy ? "motion-spin" : undefined} />
      </span>
      <h1 className="font-serif text-display leading-tight text-ink text-balance">{title}</h1>
      {children ? <div className="max-w-[32ch] text-body text-ink-muted text-pretty">{children}</div> : null}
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
