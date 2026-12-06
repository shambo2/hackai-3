"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, ErrorState, TextArea } from "@/components/ui";
import type { OfferFlag } from "@/lib/api/contracts";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { UnlockHint } from "@/components/forms/UnlockHint";
import { needsPresenterUnlock, plainError, submitOffer } from "@/lib/client/api";
import { SAMPLE_OFFER_LABEL } from "@/lib/client/kind-copy";

export interface OfferBoxProps {
  checkId: string;
  /** Called when a paste starts (to show the checking state) and with the returned flags. */
  onChecking: (text: string) => void;
  onFlags: (flags: OfferFlag[]) => void;
  onFailed: () => void;
  /** Manager checks: a sample offer the presenter can drop in with one tap (absent on brand checks). */
  sampleText?: string;
}

/** "Paste an offer" (F12): a closed button until needed, then one textarea and one button. */
export function OfferBox({ checkId, onChecking, onFlags, onFailed, sampleText }: OfferBoxProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // On a 1280x720 projector the form opens near the bottom of the column: bring it into view and focus it.
  useEffect(() => {
    if (!open) return;
    const form = formRef.current;
    if (!form) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    form.querySelector("textarea")?.focus({ preventScroll: true });
  }, [open]);

  /** Ctrl+Enter (Cmd+Enter on a Mac) checks the offer: paste, then one key. */
  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !busy) {
      e.preventDefault();
      formRef.current?.requestSubmit();
    }
  }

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
      // A quiet secondary step: the board's one primary action is Share brief.
      <Button variant="ghost" iconStart="shield" onClick={() => setOpen(true)}>
        Paste an offer
      </Button>
    );
  }
  return (
    <form ref={formRef} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="flex scroll-mb-4 flex-col gap-3">
      <TextArea
        id="offer-text"
        label="Paste the offer you got"
        placeholder="Paste the email or DM here"
        hint="Ctrl+Enter to check it."
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={FIELD_CAPS.offerText}
        disabled={busy}
      />
      {locked ? <UnlockHint /> : error ? <ErrorState layout="inline" title="Couldn't check the offer" description={error} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="secondary" iconStart="shield" loading={busy} loadingLabel="Checking…">
          Check this offer
        </Button>
        {sampleText && !text ? (
          <Button variant="ghost" onClick={() => setText(sampleText)} disabled={busy}>
            {SAMPLE_OFFER_LABEL}
          </Button>
        ) : null}
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
