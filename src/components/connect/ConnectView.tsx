"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import type { ConnectResponse } from "@/lib/api/contracts";
import { Button, Card, Chip, ErrorState, Icon, LiveRegion, buttonClasses } from "@/components/ui";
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
import { InstagramDemo } from "./InstagramDemo";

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
  // Once there is something to see, the board link is the next step and the upload steps back.
  const boardNext = result !== null && typeof checkId === "string";

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <h1 className="font-serif text-display font-normal leading-tight text-balance">Where your network comes from</h1>
        <p className="text-lead text-ink-muted text-pretty">
          Add your customer list. Emails are hashed as they arrive. Only the counts are shown.
        </p>
      </header>

      <div className="flex flex-col gap-3">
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
          variant={boardNext ? "secondary" : "primary"}
          size="tap"
          iconStart="users"
          loading={busy === "file"}
          loadingLabel="Comparing…"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
        >
          Add your buyers (CSV)
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          fullWidth
          loading={busy === "sample"}
          loadingLabel="Comparing…"
          disabled={busy !== null}
          onClick={() => void run("sample", uploadSampleBuyers)}
        >
          Use sample list
        </Button>
        <p className="text-center text-caption text-ink-subtle">A new list replaces the last one.</p>
      </div>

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
                <li key={m.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="min-w-0 text-lead text-ink text-pretty">
                    {m.sentence}
                  </p>
                  <Chip fit color={TONE_COLOR[m.tone]} icon={TONE_ICON[m.tone]}>
                    {m.status}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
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
            <p className="text-caption text-ink-subtle">
              <Link href="/" className="underline underline-offset-2 hover:text-ink">
                Start a check first
              </Link>{" "}
              to see the new connection on the board.
            </p>
          ) : null}
        </Card>
      ) : null}

      <GoogleConnect />

      <StripeConnect />

      <LinkedInConnect />

      <InstagramDemo />

      <p className="text-caption text-ink-subtle">
        <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-2 hover:text-ink">
          Back to start
        </Link>
      </p>
    </div>
  );
}
