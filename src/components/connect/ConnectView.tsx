"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { MIN_LIST_FOR_MATCHES, type ConnectResponse } from "@/lib/api/contracts";
import { Button, Card, Chip, ErrorState, Icon, LiveRegion, SectionHeader, buttonClasses } from "@/components/ui";
import { StripeConnect } from "./StripeConnect";
import {
  CSV_ACCEPT,
  belowThresholdLine,
  removedLine,
  connectErrorMessage,
  getActiveCheck,
  matchLine,
  readCsvFile,
  resultHeadline,
  skippedLine,
  summaryLine,
  uploadBuyers,
  uploadSampleBuyers,
  type MatchTone,
} from "@/lib/client/connect";
import { isApiError } from "@/lib/client/api";
import { GoogleConnect } from "./GoogleConnect";
import { LinkedInConnect } from "./LinkedInConnect";
import { StanConnect } from "./StanConnect";
import { InstagramDemo } from "./InstagramDemo";
import { SampleButton } from "./SampleButton";
import type { NextStep } from "./SourceCard";

type Busy = "file" | "sample" | null;

const TONE_COLOR: Record<MatchTone, string> = {
  success: "var(--success)",
  default: "var(--ink-muted)",
};
const TONE_ICON = { success: "check", default: "link" } as const;

export function ConnectView() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<ConnectResponse | null>(null);
  const [error, setError] = useState<{ message: string; unlock: boolean } | null>(null);
  // undefined = not known (loading, or locked before /admin); null = no active check.
  const [checkId, setCheckId] = useState<string | null | undefined>(undefined);
  // Another source (LinkedIn, Stan, Stripe, Google) finished in this visit.
  const [sourceDone, setSourceDone] = useState(false);
  const onSourceResult = useCallback(() => setSourceDone(true), []);

  const loadActiveCheck = useCallback(async () => {
    try {
      setCheckId(await getActiveCheck());
    } catch {
      // Locked or offline: the upload shows the real error; just hide the link.
      setCheckId(undefined);
    }
  }, []);

  useEffect(() => {
    // Fetch once on mount; the setter runs after the await, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadActiveCheck();
  }, [loadActiveCheck]);

  async function run(kind: Exclude<Busy, null>, work: () => Promise<ConnectResponse>) {
    setBusy(kind);
    setError(null);
    try {
      setResult(await work());
      // A check may have started since the page opened.
      void loadActiveCheck();
    } catch (e) {
      setError({ message: connectErrorMessage(e), unlock: isApiError(e, "unauthorized") });
    } finally {
      setBusy(null);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Clear so picking the same file again still fires a change.
    e.target.value = "";
    if (!file) return;
    void run("file", async () => uploadBuyers(await readCsvFile(file)));
  }

  const matches = result?.matches.map(matchLine) ?? [];
  const skipped = result ? skippedLine(result) : null;
  const below = result ? belowThresholdLine(result) : null;
  const removed = result ? removedLine(result) : null;
  // Once there is something to see, the board link (or picking a brand) is the next step and the
  // upload steps back. Only one primary on screen at a time.
  const boardNext = result !== null && typeof checkId === "string";
  const anyResult = result !== null || sourceDone;
  const boardHref = typeof checkId === "string" ? `/check/${encodeURIComponent(checkId)}` : null;
  // After a source result with a board open, going back to it is the step forward.
  const backToBoard = sourceDone && !boardNext && boardHref !== null;
  // The in-card link under each source result: same target and words as the primary.
  const next: NextStep = boardHref ? { href: boardHref, label: "Back to the board" } : { href: "/", label: "Next: pick a brand" };

  return (
    <div className="flex flex-col gap-12">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-8">
        <header className="flex flex-col gap-3">
          <h1 className="font-serif text-display font-normal leading-tight text-balance">Where your network comes from</h1>
          <p className="text-lead text-ink-muted text-pretty">Add your buyers to find creators who share them.</p>
        </header>

        <section aria-labelledby="buyers-heading" className="flex flex-col gap-4">
          <SectionHeader
            id="buyers-heading"
            title="Your buyers"
            description="Emails are hashed as they arrive. Only the counts are shown."
          />
          <input
            ref={fileRef}
            id="buyers-file"
            type="file"
            accept={CSV_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={onFile}
          />
          <Button
            type="button"
            variant={anyResult ? "secondary" : "primary"}
            size="tap"
            iconStart="users"
            loading={busy === "file"}
            loadingLabel="Comparing…"
            disabled={busy !== null}
            onClick={() => fileRef.current?.click()}
          >
            Add your buyers (CSV)
          </Button>
          <SampleButton
            loading={busy === "sample"}
            loadingLabel="Comparing…"
            disabled={busy !== null}
            onClick={() => void run("sample", uploadSampleBuyers)}
          >
            Use sample list
          </SampleButton>
          <p className="-mt-2 text-center text-caption text-ink-subtle">A new list replaces the last one.</p>
        </section>

        {error ? (
          <ErrorState
            layout="inline"
            icon={error.unlock ? "shield" : "alert"}
            title={
              error.unlock ? (
                <Link href="/admin" className="underline">
                  {error.message}
                </Link>
              ) : (
                "Couldn't compare buyers"
              )
            }
            description={error.unlock ? undefined : error.message}
          />
        ) : null}

        <LiveRegion message={result ? `${summaryLine(result)}. ${resultHeadline(result)}.` : ""} />

        {result ? (
          <Card as="section" tone="glass" padding="lg" aria-labelledby="connect-result" className="flex flex-col gap-6">
            <div className="flex flex-col gap-1">
              <h2 id="connect-result" className="text-title font-semibold text-ink">
                {resultHeadline(result)}
              </h2>
              <p className="tabular text-caption text-ink-muted">{summaryLine(result)}</p>
              {skipped ? <p className="text-caption text-ink-subtle">{skipped}</p> : null}
            </div>

            {matches.length ? (
              <ul className="flex flex-col gap-1" aria-label="Creators you share buyers with">
                {matches.map((m) => (
                  <li key={m.key} className="grid grid-cols-1 items-center justify-items-start gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <p className="min-w-0 text-lead text-ink text-pretty">
                      {m.sentence}
                    </p>
                    <Chip fit color={TONE_COLOR[m.tone]} icon={TONE_ICON[m.tone]}>
                      {m.status}
                    </Chip>
                  </li>
                ))}
              </ul>
            ) : result.uniqueEmails < MIN_LIST_FOR_MATCHES ? null : (
              <p className="text-lead text-ink-muted text-pretty">No creator shares enough of your buyers to connect yet.</p>
            )}
            {below ? <p className="-mt-3 text-caption text-ink-subtle">{below}</p> : null}
            {removed ? <p className="-mt-3 text-caption text-ink-subtle">{removed}</p> : null}

            {checkId ? (
              <Link
                href={`/check/${encodeURIComponent(checkId)}`}
                className={buttonClasses({ variant: "primary", size: "tap" })}
              >
                See it on the board
                <Icon name="arrowRight" />
              </Link>
            ) : checkId === null ? (
              <p className="text-caption text-ink-subtle">Pick a brand next to see it on the board.</p>
            ) : null}
          </Card>
        ) : null}

        <div className="flex flex-col gap-3">
          {backToBoard && boardHref ? (
            <Link href={boardHref} data-testid="board-next" className={buttonClasses({ variant: "primary", size: "tap" })}>
              Back to the board
              <Icon name="arrowRight" />
            </Link>
          ) : null}
          <Link
            href="/"
            data-testid="next-step"
            className={buttonClasses({
              variant: !anyResult ? "ghost" : boardNext || backToBoard ? "secondary" : "primary",
              size: anyResult ? "tap" : "lg",
              fullWidth: true,
            })}
          >
            Next: pick a brand
            <Icon name="arrowRight" />
          </Link>
        </div>
      </div>

      <section aria-labelledby="sources-heading" className="mx-auto flex w-full max-w-xl flex-col gap-5 xl:max-w-5xl">
        <SectionHeader
          id="sources-heading"
          title="More sources"
          description="Optional. Skip any you don't use."
        />
        {/* items-start: a card grows with its own result; the one beside it keeps its height. */}
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
          <GoogleConnect onResult={onSourceResult} next={next} />
          <StripeConnect onResult={onSourceResult} next={next} />
          <LinkedInConnect onResult={onSourceResult} next={next} />
          <StanConnect onResult={onSourceResult} next={next} />
          {/* Full width at xl: alone on its row, it would leave a hole beside it. */}
          <div className="min-w-0 xl:col-span-2">
            <InstagramDemo />
          </div>
        </div>
      </section>
    </div>
  );
}
