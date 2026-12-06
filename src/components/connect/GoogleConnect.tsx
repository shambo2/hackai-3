"use client";

// F13 "Connect Gmail" on /connect. Renders nothing unless the server has a Google OAuth client
// set up and the presenter session is unlocked. Shows counts and network brands only.
import { useEffect, useState } from "react";
import type { GmailStatusResponse } from "@/lib/api/contracts";
import { Card, Chip, ErrorState, Icon, buttonClasses } from "@/components/ui";
import { GMAIL_START_HREF, getGmailStatus, gmailBrandLine, gmailHeadline, gmailOutcome, gmailSummaryLine } from "@/lib/client/connect";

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
        // Locked or offline: no Gmail section.
      });
    return () => {
      live = false;
    };
  }, []);

  if (!status?.configured) return null;
  const last = status.lastImport;

  return (
    <section aria-labelledby="gmail-heading" className="flex flex-col gap-3">
      <h2 id="gmail-heading" className="sr-only">
        Gmail
      </h2>
      <a href={GMAIL_START_HREF} className={buttonClasses({ variant: last ? "ghost" : "secondary", size: "tap" })}>
        <Icon name="mail" />
        {last ? "Check Gmail again" : "Connect Gmail"}
      </a>
      <p className="text-center text-caption text-ink-subtle">Reads only who your emails were to and from. Never the messages.</p>
      {failed ? <ErrorState layout="inline" icon="alert" title="Couldn't read your Gmail" description="Try again, or carry on without it." /> : null}
      {last ? (
        <Card as="section" tone="glass" padding="lg" aria-labelledby="gmail-result" className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h3 id="gmail-result" className="text-title font-semibold text-ink">
              {gmailHeadline(last)}
            </h3>
            <p className="tabular text-caption text-ink-muted">{gmailSummaryLine(last)}</p>
          </div>
          {last.brands.length ? (
            <ul className="flex flex-col gap-1" aria-label="Network brands in your Gmail">
              {last.brands.map(gmailBrandLine).map((b) => (
                <li key={b.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="min-w-0 text-lead text-ink text-pretty">{b.name}</p>
                  <Chip fit color="var(--ink-muted)" icon="mail">
                    {b.detail}
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-lead text-ink-muted text-pretty">None of your recent emails were with a brand in the network.</p>
          )}
        </Card>
      ) : null}
    </section>
  );
}
