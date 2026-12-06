"use client";

// F13 "Connect Gmail and Calendar" on /connect. Renders nothing unless the server has a Google
// OAuth client set up and the presenter session is unlocked. Shows counts and network brands only.
import { useEffect, useState } from "react";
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
  gmailOutcome,
  gmailSummaryLine,
  type GmailBrandLine,
} from "@/lib/client/connect";

export function GoogleConnect() {
  const [status, setStatus] = useState<GmailStatusResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // ?gmail=done|error after Google sends the presenter back; drop it so a reload starts clean.
    const outcome = gmailOutcome(window.location.search);
    if (outcome) window.history.replaceState(null, "", window.location.pathname);
    let live = true;
    getGmailStatus()
      .then((s) => {
        if (!live) return;
        setStatus(s);
        setFailed(outcome === "error");
      })
      .catch(() => {
        // Locked or offline: no Google section.
      });
    return () => {
      live = false;
    };
  }, []);

  if (!status?.configured) return null;
  const mail = status.lastImport;
  const cal = status.calendarImport;
  const ran = mail !== null || cal !== null;

  return (
    <section aria-labelledby="google-heading" className="flex flex-col gap-3">
      <h2 id="google-heading" className="sr-only">
        Gmail and Calendar
      </h2>
      <a href={GMAIL_START_HREF} className={buttonClasses({ variant: ran ? "ghost" : "secondary", size: "tap" })}>
        <Icon name="mail" />
        {ran ? "Check Gmail and Calendar again" : "Connect Gmail and Calendar"}
      </a>
      <p className="text-center text-caption text-ink-subtle">
        Reads only who your emails and meetings were with. Never messages or event details.
      </p>
      {failed ? (
        <ErrorState layout="inline" icon="alert" title="Couldn't read your Google account" description="Try again, or carry on without it." />
      ) : null}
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
          lines={cal.brands.map(calendarBrandLine)}
          icon="clock"
          listLabel="Network brands in your Calendar"
          empty="None of your meetings in the last 12 months were with a brand in the network."
        />
      ) : null}
    </section>
  );
}

function ResultCard(props: {
  id: string;
  headline: string;
  summary: string;
  lines: GmailBrandLine[];
  icon: IconName;
  listLabel: string;
  empty: string;
}) {
  return (
    <Card as="section" tone="glass" padding="lg" aria-labelledby={props.id} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h3 id={props.id} className="text-title font-semibold text-ink text-pretty">
          {props.headline}
        </h3>
        <p className="tabular text-caption text-ink-muted">{props.summary}</p>
      </div>
      {props.lines.length ? (
        <ul className="flex flex-col gap-1" aria-label={props.listLabel}>
          {props.lines.map((b) => (
            <li key={b.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
              <p className="min-w-0 text-lead text-ink text-pretty">{b.name}</p>
              <Chip fit color="var(--ink-muted)" icon={props.icon}>
                {b.detail}
              </Chip>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-lead text-ink-muted text-pretty">{props.empty}</p>
      )}
    </Card>
  );
}
