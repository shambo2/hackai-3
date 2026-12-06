"use client";

import { useState } from "react";
import { Button, Card, CitationMark } from "@/components/ui";
import type { ManagerReferral } from "@/lib/api/contracts";
import { introCitations, type PageSources } from "@/lib/client/managers";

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
  const cites = introCitations(intro, managerName);

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${intro.subject}\n\n${intro.body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Card tone="sunken" className="flex flex-col gap-2" aria-label="Referral message">
        <p className="text-body font-semibold text-ink">{intro.subject}</p>
        <p className="whitespace-pre-line text-body text-ink-muted text-pretty">
          {intro.body}
          {cites.map((c) => (
            <CitationMark key={c.id} source={c} index={numbers.numberOf.get(c.id)} />
          ))}
        </p>
      </Card>
      <Button variant="secondary" iconStart="link" onClick={copy} aria-live="polite" className="self-start">
        {copied ? "Message copied" : "Copy the message"}
      </Button>
    </div>
  );
}
