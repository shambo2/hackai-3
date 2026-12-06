"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent } from "react";
import type { LinkedInResponse } from "@/lib/api/linkedin";
import { Button, Card, ErrorState, LiveRegion } from "@/components/ui";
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
} from "@/lib/client/linkedin";

type Busy = "file" | "sample" | null;

/** /connect section: upload LinkedIn's Connections.csv and see who you know at brands in the network. */
export function LinkedInConnect() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<LinkedInResponse | null>(null);
  const [error, setError] = useState<{ message: string; unlock: boolean } | null>(null);

  async function run(kind: Exclude<Busy, null>, work: () => Promise<LinkedInResponse>) {
    setBusy(kind);
    setError(null);
    try {
      setResult(await work());
    } catch (e) {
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

  const words = result ? titleWordsLine(result) : null;

  return (
    <section aria-labelledby="linkedin-heading" className="flex flex-col gap-4" data-testid="linkedin-connect">
      <div className="flex flex-col gap-1">
        <h2 id="linkedin-heading" className="text-title font-semibold text-ink">
          LinkedIn connections
        </h2>
        <p className="text-body text-ink-muted text-pretty">
          See who you know at brands in the network. We keep first names and last initials for those people only. Links and emails are never saved.
        </p>
      </div>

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
          size="tap"
          iconStart="users"
          loading={busy === "file"}
          loadingLabel="Reading…"
          disabled={busy !== null}
          onClick={() => fileRef.current?.click()}
        >
          Upload LinkedIn connections
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="lg"
          fullWidth
          loading={busy === "sample"}
          loadingLabel="Reading…"
          disabled={busy !== null}
          onClick={() => void run("sample", uploadLinkedInSample)}
        >
          Try a sample file
        </Button>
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

      <LiveRegion message={result ? `${linkedInSummary(result)} ${linkedInHeadline(result)}.` : ""} />

      {result ? (
        <Card as="div" tone="glass" padding="lg" className="flex flex-col gap-5" data-testid="linkedin-result">
          <div className="flex flex-col gap-1">
            <h3 className="text-title font-semibold text-ink">{linkedInHeadline(result)}</h3>
            <p className="tabular text-caption text-ink-muted">{linkedInSummary(result)}</p>
            {words ? <p className="text-caption text-ink-subtle">{words}</p> : null}
            {result.truncated ? <p className="text-caption text-ink-subtle">Only the first 10,000 rows were read.</p> : null}
          </div>

          {result.matches.length ? (
            <ul className="flex flex-col gap-3" aria-label="Brands where you know someone">
              {result.matches.map((m) => {
                const when = connectedLine(m.latestConnectedOn);
                return (
                  <li key={m.brandId} className="flex flex-col gap-0.5">
                    <p className="text-lead font-semibold text-ink">{m.brandName}</p>
                    <p className="text-body text-ink-muted text-pretty">{peopleLine(m)}</p>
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
        </Card>
      ) : (
        <p className="text-caption text-ink-subtle">
          Get the file from LinkedIn: Settings, Data privacy, Get a copy of your data, Connections.
        </p>
      )}
    </section>
  );
}
