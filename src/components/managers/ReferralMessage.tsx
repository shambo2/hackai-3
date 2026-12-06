"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import type { ManagerReferral } from "@/lib/api/contracts";
import { messageParagraphs } from "@/lib/client/managers";

/**
 * The drafted referral message (subject + body) with a copy button. It is the text a person
 * sends, so it carries no source marks; the facts behind it are cited above on the page.
 * The whole message is always shown: never an inner scrollbar on the projector.
 */
export function ReferralMessage({ intro, hint }: { intro: NonNullable<ManagerReferral["intro"]>; hint?: string | null }) {
  const [copied, setCopied] = useState(false);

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
    // Projector (xl): the copy button moves up beside the subject. The phone layout is unchanged.
    <div className="flex flex-col gap-3">
      <Card tone="sunken" className="flex flex-col gap-2" aria-label="Referral message">
        <div className="flex items-center justify-between gap-4">
          <p className="min-w-0 text-body font-semibold text-ink">{intro.subject}</p>
          <div className="hidden shrink-0 xl:block">{copyButton()}</div>
        </div>
        {/* Paragraphs (blank-line separated) with a small gap, so the sign-off sits on its own line without a full empty line above it. */}
        <div className="flex flex-col gap-1 text-body text-ink-muted">
          {messageParagraphs(intro.body).map((para, i) => (
            <p key={i} className="whitespace-pre-line text-pretty wrap-anywhere">
              {para}
            </p>
          ))}
        </div>
      </Card>
      <div className="xl:hidden">{copyButton()}</div>
      {hint ? <p className="text-caption text-ink-subtle">{hint}</p> : null}
    </div>
  );
}
