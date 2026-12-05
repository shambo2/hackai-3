"use client";

import { useState, type FormEvent } from "react";
import { Button, ErrorState } from "@/components/ui";
import { TextAreaField } from "@/components/forms/TextField";
import type { OfferFlag } from "@/lib/api/contracts";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { UnlockHint } from "@/components/forms/UnlockHint";
import { needsPresenterUnlock, plainError, submitOffer } from "@/lib/client/api";

export interface OfferBoxProps {
  checkId: string;
  /** Called when a paste starts (to show the checking state) and with the returned flags. */
  onChecking: (text: string) => void;
  onFlags: (flags: OfferFlag[]) => void;
  onFailed: () => void;
}

/** "Paste an offer" (F12): a closed button until needed, then one textarea and one button. */
export function OfferBox({ checkId, onChecking, onFlags, onFailed }: OfferBoxProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) {
      setError("Paste the offer text first.");
      return;
    }
    setBusy(true);
    setError(null);
    onChecking(t);
    try {
      const res = await submitOffer(checkId, t);
      onFlags(res.flags);
      setOpen(false);
      setText("");
    } catch (err) {
      setLocked(needsPresenterUnlock(err));
      setError(plainError(err));
      onFailed();
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <Button variant="secondary" iconStart="shield" onClick={() => setOpen(true)}>
        Got an offer? Paste it to check it
      </Button>
    );
  }
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <TextAreaField
        id="offer-text"
        label="Paste the offer you got"
        placeholder="Paste the email or DM here"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={FIELD_CAPS.offerText}
        disabled={busy}
        autoFocus
      />
      {locked ? <UnlockHint /> : error ? <ErrorState layout="inline" title="Couldn't check the offer" description={error} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="secondary" iconStart="shield" loading={busy} loadingLabel="Checking…">
          Check this offer
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
