"use client";

import { useState } from "react";
import { Button, Card, CitationMark } from "@/components/ui";
import type { ManagerReferral } from "@/lib/api/contracts";
import { splitLastWord, type PageSources } from "@/lib/client/managers";

/** The drafted referral message (subject + body) with its sources and a copy button. */
export function ReferralMessage({
  intro,
  managerName,
  numbers,
}: {
  intro: NonNullable<ManagerReferral["intro"]>;
  managerName: string;
  numbers: PageSources;
}) {
  const [copied, setCopied] = useState(false);
  const cites = intro.citations.map((id) => numbers.resolve(id, managerName));

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${intro.subject}\n\n${intro.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const copyButton = () => (
    <Button variant="secondary" iconStart="link" onClick={copy} aria-live="polite">
      {copied ? "Message copied" : "Copy the message"}
    </Button>
  );

  return (
    // Projector (xl): the copy button moves up beside the subject and a long message scrolls
    // inside its box, so the page fits one 1920x1080 screen. The phone layout is unchanged.
    <div className="flex flex-col gap-3">
      <Card tone="sunken" className="flex flex-col gap-2" aria-label="Referral message">
        <div className="flex items-center justify-between gap-4">
          <p className="min-w-0 text-body font-semibold text-ink">{intro.subject}</p>
          <div className="hidden shrink-0 xl:block">{copyButton()}</div>
        </div>
        <p
          className="whitespace-pre-line text-body text-ink-muted text-pretty xl:max-h-36 xl:overflow-y-auto"
          // Keyboard users can scroll the box when a long message overflows on the projector.
          tabIndex={0}
        >
          {/* The last word and the marks stay on one line, so a mark never wraps alone. */}
          {cites.length ? splitLastWord(intro.body).head : intro.body}
          {cites.length ? (
            <span className="whitespace-nowrap">
              {splitLastWord(intro.body).last}
              {cites.map((c) => (
                <CitationMark key={c.id} source={c} index={numbers.numberOf.get(c.id)} />
              ))}
            </span>
          ) : null}
        </p>
      </Card>
      <div className="xl:hidden">{copyButton()}</div>
    </div>
  );
}
