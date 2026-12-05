"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, ErrorState, TextField } from "@/components/ui";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { UnlockHint } from "@/components/forms/UnlockHint";
import { createCheck, isApiError, needsPresenterUnlock, plainError } from "@/lib/client/api";
import { rememberCheck } from "@/lib/client/connect";

export const DEFAULT_GOAL = "paid reel deal";

/** Validate the start form. Returns field errors (plain words) or null. */
export function validateStart(brand: string, goal: string): { brand?: string; goal?: string } | null {
  const errors: { brand?: string; goal?: string } = {};
  if (!brand.trim()) errors.brand = "Type a brand or agency name.";
  else if (brand.trim().length > FIELD_CAPS.brandName) errors.brand = `Keep it under ${FIELD_CAPS.brandName} characters.`;
  if (!goal.trim()) errors.goal = "Add a goal, like “paid reel deal”.";
  else if (goal.trim().length > FIELD_CAPS.goal) errors.goal = `Keep it under ${FIELD_CAPS.goal} characters.`;
  return errors.brand || errors.goal ? errors : null;
}

export function StartForm() {
  const router = useRouter();
  const [brand, setBrand] = useState("");
  const [goal, setGoal] = useState(DEFAULT_GOAL);
  const [errors, setErrors] = useState<{ brand?: string; goal?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const v = validateStart(brand, goal);
    setErrors(v ?? {});
    setFailure(null);
    setLocked(false);
    if (v) return;
    setBusy(true);
    try {
      const { checkId } = await createCheck({ brand: brand.trim(), goal: goal.trim() });
      rememberCheck(checkId);
      router.push(`/check/${encodeURIComponent(checkId)}`);
    } catch (err) {
      setBusy(false);
      if (needsPresenterUnlock(err)) setLocked(true);
      else if (isApiError(err, "not_found")) setErrors({ brand: "We don't know that brand yet. Try another name." });
      else if (isApiError(err) && err.field === "goal") setErrors({ goal: err.message });
      else if (isApiError(err) && err.field === "brand") setErrors({ brand: err.message });
      else setFailure(plainError(err));
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-busy={busy || undefined}>
      <TextField
        id="brand"
        name="brand"
        label="Which brand do you want to reach?"
        labelClassName="font-serif text-display font-normal leading-tight text-balance"
        placeholder="e.g. Lumen Skincare"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        size="lg"
        autoFocus
        value={brand}
        onChange={(e) => setBrand(e.target.value)}
        error={errors.brand}
        hint="A brand or an agency. Name or website."
        maxLength={FIELD_CAPS.brandName}
        disabled={busy}
      />
      <TextField
        id="goal"
        name="goal"
        label="Your goal"
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        error={errors.goal}
        maxLength={FIELD_CAPS.goal}
        disabled={busy}
      />
      {locked ? <UnlockHint /> : null}
      {failure ? <ErrorState layout="inline" title="Couldn't start the check" description={failure} /> : null}
      <Button type="submit" size="tap" iconEnd="arrowRight" loading={busy} loadingLabel="Finding insiders…">
        Find insiders
      </Button>
      <p className="text-center text-caption">
        <Link href="/connect" className="text-ink-subtle underline underline-offset-2 hover:text-ink">
          Where does your network come from?
        </Link>
      </p>
    </form>
  );
}
