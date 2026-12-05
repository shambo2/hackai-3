"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BRAND } from "@/config/brand";
import { Button, Card, ErrorState, SectionHeader, Skeleton, SkeletonText, Theme, buttonClasses, evidenceLabel, type ThemeName } from "@/components/ui";
import type { BriefPage, CitationSource } from "@/lib/api/contracts";
import { getBrief } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import { useLoad } from "@/lib/client/hooks";
import { BriefList, FlagList } from "./BriefList";

/** Every distinct source cited by the brief and the offer flags, in first-cited order. */
export function collectSources(page: BriefPage): CitationSource[] {
  const seen = new Map<string, CitationSource>();
  for (const item of page.brief.items) for (const c of item.citations) if (!seen.has(c.id)) seen.set(c.id, c);
  for (const f of page.offerFlags) for (const c of f.citations) if (!seen.has(c.id)) seen.set(c.id, c);
  return [...seen.values()];
}

/** The board theme on screen; the light theme on paper (beforeprint/afterprint). */
function usePrintTheme(): ThemeName {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const on = () => setPrinting(true);
    const off = () => setPrinting(false);
    window.addEventListener("beforeprint", on);
    window.addEventListener("afterprint", off);
    return () => {
      window.removeEventListener("beforeprint", on);
      window.removeEventListener("afterprint", off);
    };
  }, []);
  return printing ? "light" : "board";
}

function Shell({ children }: { children: React.ReactNode }) {
  const theme = usePrintTheme();
  return (
    <Theme theme={theme} root className="px-4 py-8 sm:px-8 lg:py-12">
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-8">{children}</main>
    </Theme>
  );
}

export function BriefViewSkeleton() {
  return (
    <Theme theme="board" root className="px-4 py-8 sm:px-8 lg:py-12">
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-6" aria-busy>
        <Skeleton shape="text" width="12rem" />
        <Skeleton shape="text" width="80%" className="h-12" />
        <SkeletonText lines={6} />
      </main>
    </Theme>
  );
}

export function BriefView({ checkId }: { checkId: string }) {
  const page = useLoad<BriefPage>(() => getBrief(checkId), { pollWhile: (d) => !d.brief.ready, pollMs: 3000 });
  const [copied, setCopied] = useState(false);
  const sources = useMemo(() => (page.data ? collectSources(page.data) : []), [page.data]);
  const anchors = useMemo(() => new Set(sources.map((s) => s.id)), [sources]);

  if (page.loading && !page.data) return <BriefViewSkeleton />;
  if (page.error && !page.data) {
    return (
      <Shell>
        <ErrorState
          title={page.error.code === "not_found" ? "We couldn't find that brief" : "Couldn't load the brief"}
          description={page.error.code === "not_found" ? "The link may be old, or the demo was reset." : page.error.message}
          action={
            page.error.code === "not_found" ? (
              <Link href="/" className={buttonClasses({ variant: "secondary" })}>
                Start a new check
              </Link>
            ) : (
              <Button variant="secondary" iconStart="refresh" onClick={page.reload}>
                Try again
              </Button>
            )
          }
        />
      </Shell>
    );
  }
  const d = page.data!;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Shell>
      <header className="flex flex-col gap-3">
        <p className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle">{BRAND.name} · Brief</p>
        <h1 className="font-serif text-display leading-tight text-ink text-balance">
          What to know before you pitch {d.brand.name}
        </h1>
        <p className="text-body text-ink-muted">
          For {d.requesterName} · {d.goal} · {formatDate(d.createdAt)}
        </p>
        <div className="flex flex-wrap gap-3 print:hidden">
          <Button variant="secondary" iconStart="link" onClick={copyLink} aria-live="polite">
            {copied ? "Link copied" : "Copy link"}
          </Button>
          <Button variant="ghost" onClick={() => window.print()}>
            Print
          </Button>
        </div>
      </header>

      <Card as="section" aria-labelledby="points-h" padding="lg" className="flex flex-col gap-3">
        <SectionHeader id="points-h" title="Talking points" description={d.brief.ready ? "Every line cites an answer or a receipt. Tap a number to see it." : "Still being written. This page updates by itself."} />
        <div aria-live="polite">
          <BriefList brief={d.brief} anchors={anchors} animate={false} />
        </div>
      </Card>

      {d.intro ? (
        <Card as="section" aria-labelledby="intro-h" padding="lg" className="flex flex-col gap-3">
          <SectionHeader id="intro-h" title={`Intro request through ${d.intro.mutualName}`} description={`To reach ${d.intro.insiderName}.`} />
          <Card tone="sunken" className="flex flex-col gap-2">
            <p className="text-body font-semibold text-ink">{d.intro.subject}</p>
            <p className="whitespace-pre-line text-body text-ink-muted text-pretty">{d.intro.body}</p>
          </Card>
        </Card>
      ) : null}

      {d.offerFlags.length ? (
        <Card as="section" aria-labelledby="offer-h" padding="lg" className="flex flex-col gap-3">
          <SectionHeader id="offer-h" title="Offer check" description="Claims from the offer you pasted, checked against what insiders said." />
          <FlagList flags={d.offerFlags} anchors={anchors} animate={false} />
        </Card>
      ) : null}

      {sources.length ? (
        <section aria-labelledby="sources-h" className="flex flex-col gap-3">
          <SectionHeader id="sources-h" title="Sources" />
          <ol className="flex flex-col gap-2">
            {sources.map((s, i) => (
              <li key={s.id} id={s.id} className="scroll-mt-6 rounded-md border border-line bg-surface p-4 target:border-focus">
                <p className="flex flex-wrap items-baseline gap-x-3 text-caption">
                  <span className="tabular font-semibold text-ink">{i + 1}.</span>
                  <span className="font-semibold text-ink">{evidenceLabel[s.kind]}</span>
                  {s.author ? <span className="text-ink-muted">{s.author}</span> : null}
                  {s.when ? <span className="text-ink-subtle">{s.when}</span> : null}
                  <span className="ml-auto font-mono text-micro text-ink-subtle">{s.id}</span>
                </p>
                {s.excerpt ? <p className="mt-1 font-serif text-lead leading-snug text-ink">&ldquo;{s.excerpt}&rdquo;</p> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </Shell>
  );
}
