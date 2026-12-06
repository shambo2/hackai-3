"use client";

import Link from "next/link";
import { useRef, useState, type ChangeEvent } from "react";
import type { StanResponse } from "@/lib/api/stan";
import { Button, Card, Chip, ErrorState, LiveRegion } from "@/components/ui";
import { SampleButton } from "./SampleButton";
import { CSV_ACCEPT, readCsvFile } from "@/lib/client/connect";
import { isApiError } from "@/lib/client/api";
import { stanErrorMessage, stanHeadline, stanMatchLine, stanSummary, uploadStan, uploadStanSample, type StanSource } from "@/lib/client/stan";
import { SourceCard, SourceNextLink, type NextStep } from "./SourceCard";
import { useRevealOnResult } from "@/lib/client/reveal";

type Busy = "file" | "sample" | null;

/** /connect section: one optional store source. Upload a customer export from Stan and see shared buyers. */
export function StanConnect({ onResult, next }: { onResult?: () => void; next?: NextStep } = {}) {
  const { ref: resultRef, reveal } = useRevealOnResult();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<{ data: StanResponse; source: StanSource } | null>(null);
  const [error, setError] = useState<{ message: string; unlock: boolean } | null>(null);

  async function run(kind: Exclude<Busy, null>, work: () => Promise<StanResponse>) {
    setBusy(kind);
    setError(null);
    try {
      setResult({ data: await work(), source: kind === "sample" ? "sample" : "upload" });
      onResult?.();
      reveal();
    } catch (e) {
      setResult(null);
      setError({ message: stanErrorMessage(e), unlock: isApiError(e, "unauthorized") });
    } finally {
      setBusy(null);
    }
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void run("file", async () => uploadStan(await readCsvFile(file)));
  }

  const data = result?.data ?? null;
  const summary = result ? stanSummary(result.data, result.source) : "";

  return (
    <SourceCard
      id="stan-heading"
      title="Customers from Stan"
      description="Upload the customer list you export from Stan. Emails are hashed, never stored."
      howTo={{
        summary: "Where to get the file",
        body: "Export your customer list as a CSV from your Stan dashboard, or collect new customers with a Zapier “New Customer” step and save them as a CSV. Any CSV with an Email column works.",
      }}
      data-testid="stan-connect"
    >
      <div className="flex flex-col gap-3">
        <input
          ref={fileRef}
          id="stan-file"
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
          Upload Stan export (CSV)
        </Button>
        <SampleButton loading={busy === "sample"} disabled={busy !== null} onClick={() => void run("sample", uploadStanSample)}>
          Use sample file
        </SampleButton>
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

      <LiveRegion message={data ? `${summary} ${stanHeadline(data).replace(/\.?$/, ".")}` : ""} />

      {result && data ? (
        <Card as="div" ref={resultRef} tone="raised" padding="md" className="flex flex-col gap-4" data-testid="stan-result">
          <div className="flex flex-col gap-1">
            {/* From sm up the chip stays beside the headline; on a phone it wraps under it. */}
            <div className="flex flex-wrap items-start gap-x-3 gap-y-2 sm:flex-nowrap">
              <h4 className="min-w-0 text-body font-semibold text-ink text-pretty sm:flex-1">{stanHeadline(data)}</h4>
              {result.source === "sample" ? (
                <Chip fit color="var(--cat-sand)" icon="info" className="shrink-0">
                  sample file
                </Chip>
              ) : null}
            </div>
            <p className="tabular text-caption text-ink-muted">{summary}</p>
            {data.truncated ? <p className="text-caption text-ink-subtle">Only the first 5,000 rows were read.</p> : null}
          </div>

          {data.matches.length ? (
            <ul className="flex flex-col gap-2" aria-label="Creators you share buyers with">
              {data.matches.map((m) => (
                <li key={m.creatorId} className="flex min-w-0 items-baseline justify-between gap-3">
                  <span className="min-w-0 text-body font-semibold text-ink [overflow-wrap:anywhere]">{m.name}</span>
                  <span className="tabular shrink-0 text-caption text-ink-muted">{stanMatchLine(m.sharedCount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-ink-muted text-pretty">
              We list a creator once you share 3 or more buyers. The counts above come from your file.
            </p>
          )}
          {next ? <SourceNextLink next={next} /> : null}
        </Card>
      ) : null}
    </SourceCard>
  );
}
