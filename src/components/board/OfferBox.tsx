"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button, ErrorState, TextArea } from "@/components/ui";
import type { OfferFlag } from "@/lib/api/contracts";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { UnlockHint } from "@/components/forms/UnlockHint";
import { needsPresenterUnlock, plainError, submitOffer } from "@/lib/client/api";
import { SAMPLE_OFFER_LABEL } from "@/lib/client/kind-copy";

/** The nearest scrolling ancestor (the board's news column at lg+), or null. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if (y === "auto" || y === "scroll") return p;
  }
  return null;
}

/** How long the form holds the news column's glide after a failed check (ms). */
const GLIDE_HOLD_MS = 1000;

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

  // The form opens near the bottom of the column: bring it into view and focus it. In one step, not a
  // smooth scroll: a quick second click (Use the sample offer, Check this offer) must land on a form
  // that has stopped moving. "nearest" does nothing when the form is already in view.
  useEffect(() => {
    if (!open) return;
    const form = formRef.current;
    if (!form) return;
    form.scrollIntoView({ block: "nearest", behavior: "auto" });
    form.querySelector("textarea")?.focus({ preventScroll: true });
  }, [open]);

  // A failed check: the board briefly swapped to the "checking" layout and back, which can leave the
  // column elsewhere. Bring the form and its error back into view in one step. While it does, the form
  // carries data-glide-hold, so the news column takes no jump from the swap and cancels any glide to
  // the top that would carry the error off screen. The hold lifts after GLIDE_HOLD_MS; news landing
  // later glides in as usual.
  const [hold, setHold] = useState(false);
  // The column's scroll offset when Check was pressed: after a failure the layout is the same as then,
  // so going back to it first means the form moves only by the error's height, not across the column.
  const savedTop = useRef<number | null>(null);
  useEffect(() => {
    if (!open || (!error && !locked)) return;
    const form = formRef.current;
    if (!form) return;
    const col = scrollParent(form);
    if (col && savedTop.current !== null) col.scrollTop = savedTop.current;
    savedTop.current = null;
    form.scrollIntoView({ block: "nearest", behavior: "auto" });
    const t = setTimeout(() => setHold(false), GLIDE_HOLD_MS);
    return () => clearTimeout(t);
  }, [open, error, locked]);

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
    savedTop.current = formRef.current ? (scrollParent(formRef.current)?.scrollTop ?? null) : null;
    onChecking(t);
    try {
      const res = await submitOffer(checkId, t);
      onFlags(res.flags);
      setOpen(false);
      setText("");
    } catch (err) {
      setHold(true);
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
    <form ref={formRef} data-glide-hold={hold || undefined} onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate className="flex scroll-mb-4 flex-col gap-3">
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
