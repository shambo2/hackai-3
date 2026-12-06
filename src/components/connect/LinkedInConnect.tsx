"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent } from "react";
import type { LinkedInResponse } from "@/lib/api/linkedin";
import { Button, Card, Chip, ErrorState, LiveRegion } from "@/components/ui";
import { SampleButton } from "./SampleButton";
import { CSV_ACCEPT, readCsvFile } from "@/lib/client/connect";
import { isApiError } from "@/lib/client/api";
import {
  connectedLine,
  linkedInErrorMessage,
  linkedInHeadline,
  linkedInSummary,
  peopleLine,
  titleWordsLine,
  uploadLinkedIn,
  uploadLinkedInSample,
  type LinkedInSource,
} from "@/lib/client/linkedin";
import { SourceCard, SourceNextLink, type NextStep } from "./SourceCard";
import { useRevealOnResult } from "@/lib/client/reveal";

type Busy = "file" | "sample" | null;

/** /connect section: upload LinkedIn's Connections.csv and see who you know at brands in the network. */
export function LinkedInConnect({ onResult, next }: { onResult?: () => void; next?: NextStep } = {}) {
  const { ref: resultRef, reveal } = useRevealOnResult();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<{ data: LinkedInResponse; source: LinkedInSource } | null>(null);
  const [error, setError] = useState<{ message: string; unlock: boolean } | null>(null);

  async function run(kind: Exclude<Busy, null>, work: () => Promise<LinkedInResponse>) {
    setBusy(kind);
    setError(null);
    try {
      setResult({ data: await work(), source: kind === "sample" ? "sample" : "upload" });
      onResult?.();
      reveal();
    } catch (e) {
      // No old result under a new error.
      setResult(null);
      setError({ message: linkedInErrorMessage(e), unlock: isApiError(e, "unauthorized") });
    } finally {
      setBusy(null);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run("file", async () => uploadLinkedIn(await readCsvFile(file)));
  }

  const data = result?.data ?? null;
  const summary = result ? linkedInSummary(result.data, result.source) : "";
  const words = data ? titleWordsLine(data) : null;

  return (
    <SourceCard
      id="linkedin-heading"
      title="LinkedIn connections"
      description="See who you know at brands in the network."
      howTo={{
        summary: "Where to get the file",
        body: "On LinkedIn: Settings, Data privacy, Get a copy of your data, Connections.",
      }}
      data-testid="linkedin-connect"
    >
      <div className="flex flex-col gap-3">
        <input
          ref={fileRef}
          id="linkedin-file"
          type="file"
          accept={CSV_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={onFile}
        />
        <Button
          type="button"
          variant="secondary"
          size="lg"
          fullWidth
          iconStart="users"
          loading={busy === "file"}
          loadingLabel="Reading…"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
        >
          Upload LinkedIn connections
        </Button>
        <SampleButton
          loading={busy === "sample"}
          disabled={busy !== null}
          onClick={() => void run("sample", uploadLinkedInSample)}
        >
          Use sample file
        </SampleButton>
        <p className="text-caption text-ink-subtle text-pretty">
          We keep first names and last initials of people at network brands only. Links and emails are never saved.
        </p>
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
              "Couldn't read the file"
            )
          }
          description={error.unlock ? undefined : error.message}
        />
      ) : null}

      <LiveRegion message={data ? `${summary} ${linkedInHeadline(data)}.` : ""} />

      {result && data ? (
        <Card as="div" ref={resultRef} tone="raised" padding="md" className="flex flex-col gap-4" data-testid="linkedin-result">
          <div className="flex flex-col gap-1">
            {/* From sm up the chip stays beside the headline; on a phone it wraps under it. */}
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
              <h4 className="min-w-0 text-body font-semibold text-ink text-pretty sm:flex-1">{linkedInHeadline(data)}</h4>
              {result.source === "sample" ? (
                <Chip fit color="var(--cat-sand)" icon="info" className="shrink-0">
                  sample file
                </Chip>
              ) : null}
            </div>
            <p className="tabular text-caption text-ink-muted">{summary}</p>
            {words ? <p className="min-w-0 text-caption text-ink-subtle [overflow-wrap:anywhere]">{words}</p> : null}
            {data.truncated ? <p className="text-caption text-ink-subtle">Only the first 10,000 rows were read.</p> : null}
          </div>

          {data.matches.length ? (
            <ul className="flex flex-col gap-3" aria-label="Brands where you know someone">
              {data.matches.map((m) => {
                const when = connectedLine(m.latestConnectedOn);
                return (
                  <li key={m.brandId} className="flex min-w-0 flex-col gap-0.5">
                    <p className="min-w-0 text-body font-semibold text-ink [overflow-wrap:anywhere]">{m.brandName}</p>
                    <p className="min-w-0 text-body text-ink-muted text-pretty [overflow-wrap:anywhere]">{peopleLine(m)}</p>
                    {when ? <p className="tabular text-caption text-ink-subtle">{when}</p> : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-body text-ink-muted text-pretty">
              None of your connections work at a brand in this network. The counts above come from your file.
            </p>
          )}
          {next ? <SourceNextLink next={next} /> : null}
        </Card>
      ) : null}
    </SourceCard>
  );
}
