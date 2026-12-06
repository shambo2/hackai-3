"use client";

// F13 "Connect Gmail and Calendar" on /connect. Renders nothing unless the server has a Google
// OAuth client set up and the presenter session is unlocked. Shows counts and network brands only.
import { useEffect, useRef, useState } from "react";
import type { GmailStatusResponse } from "@/lib/api/contracts";
import { Card, Chip, ErrorState, Icon, buttonClasses, type IconName } from "@/components/ui";
import {
  GMAIL_START_HREF,
  calendarBrandLine,
  calendarHeadline,
  calendarSummaryLine,
  getGmailStatus,
  gmailBrandLine,
  gmailHeadline,
  gmailSummaryLine,
  takeGmailOutcome,
  type GmailBrandLine,
  type GmailOutcome,
} from "@/lib/client/connect";
import { SourceCard, SourceNextLink, type NextStep } from "./SourceCard";
import { useRevealOnResult } from "@/lib/client/reveal";

/** onResult: Google sent the presenter back with a finished import in this visit. */
export function GoogleConnect({ onResult, next }: { onResult?: () => void; next?: NextStep } = {}) {
  const [status, setStatus] = useState<GmailStatusResponse | null>(null);
  const [failed, setFailed] = useState(false);
  // Google just sent the presenter back with a finished import (?gmail=done).
  const [fresh, setFresh] = useState(false);
  const { ref: resultRef, reveal } = useRevealOnResult<HTMLDivElement>();
  // undefined = not read yet. A ref survives StrictMode's dev re-run of the effect below.
  const outcomeRef = useRef<GmailOutcome | null | undefined>(undefined);

  useEffect(() => {
    // ?gmail=done|error after Google sends the presenter back: read it once, then drop it from
    // the URL so a reload starts clean.
    const outcome = takeGmailOutcome(outcomeRef, window.location, (p) => window.history.replaceState(null, "", p));
    let live = true;
    getGmailStatus()
      .then((s) => {
        if (!live) return;
        setStatus(s);
        setFailed(outcome === "error");
        if (outcome === "done" && (s.lastImport || s.calendarImport)) {
          setFresh(true);
          onResult?.();
          reveal();
        }
      })
      .catch(() => {
        // Locked or offline: no Google section.
      });
    return () => {
      live = false;
    };
    // Runs once per visit: the outcome is read from the URL a single time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!status?.configured) return null;
  const mail = status.lastImport;
  const cal = status.calendarImport;
  const ran = mail !== null || cal !== null;

  return (
    <SourceCard id="google-heading" title="Gmail and Calendar" description="See which network brands you emailed or met.">
      <div className="flex flex-col gap-3">
        <a
          href={GMAIL_START_HREF}
          className={buttonClasses({
            variant: "secondary",
            size: "lg",
            fullWidth: true,
            // The label wraps at 375 instead of overflowing (the base button is nowrap).
            className: "h-auto! min-h-12 whitespace-normal! py-3 text-center",
          })}
        >
          <Icon name="mail" className="shrink-0" />
          {ran ? "Check Gmail and Calendar again" : "Connect Gmail and Calendar"}
        </a>
        <p className="text-caption text-ink-subtle text-pretty">Reads only who you emailed and met. It never reads messages or event details.</p>
      </div>
      {failed ? (
        <ErrorState layout="inline" icon="alert" title="Couldn't read your Google account" description="Try again, or carry on without it." />
      ) : null}
      {mail || cal ? (
        <div ref={resultRef} className="flex flex-col gap-4">
          {mail ? (
            <ResultCard
              id="gmail-result"
              headline={gmailHeadline(mail)}
              summary={gmailSummaryLine(mail)}
              lines={mail.brands.map(gmailBrandLine)}
              icon="mail"
              listLabel="Network brands in your Gmail"
              empty="None of your recent emails were with a brand in the network."
            />
          ) : null}
          {cal ? (
            <ResultCard
              id="calendar-result"
              headline={calendarHeadline(cal)}
              summary={calendarSummaryLine(cal)}
              // One brand: the headline already names it, its count and date, so no list under it.
              lines={cal.brands.length === 1 ? [] : cal.brands.map(calendarBrandLine)}
              icon="clock"
              listLabel="Network brands in your Calendar"
              empty={cal.brands.length ? null : "None of your meetings in the last 12 months were with a brand in the network."}
            />
          ) : null}
          {next && fresh ? <SourceNextLink next={next} /> : null}
        </div>
      ) : null}
    </SourceCard>
  );
}

function ResultCard(props: {
  id: string;
  headline: string;
  summary: string;
  lines: GmailBrandLine[];
  icon: IconName;
  listLabel: string;
  /** Shown when there are no lines; null shows nothing. */
  empty: string | null;
}) {
  return (
    <Card as="section" tone="raised" padding="md" aria-labelledby={props.id} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h4 id={props.id} className="break-words text-body font-semibold text-ink text-pretty">
          {props.headline}
        </h4>
        <p className="tabular text-caption text-ink-muted">{props.summary}</p>
      </div>
      {props.lines.length ? (
        <ul className="flex flex-col gap-1" aria-label={props.listLabel}>
          {props.lines.map((b) => (
            <li key={b.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              <p className="min-w-0 break-words text-body text-ink text-pretty">{b.name}</p>
              <Chip fit color="var(--ink-muted)" icon={props.icon}>
                {b.detail}
              </Chip>
            </li>
          ))}
        </ul>
      ) : props.empty ? (
        <p className="text-body text-ink-muted text-pretty">{props.empty}</p>
      ) : null}
    </Card>
  );
}
