"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, ErrorState, TextField } from "@/components/ui";
import { FIELD_CAPS } from "@/lib/db/field-caps";
import { UnlockHint } from "@/components/forms/UnlockHint";
import type { CheckTargetKind } from "@/lib/api/contracts";
// Import-free constants module (client-safe): the warmed manager cache keys need this exact goal.
import { DEMO_MANAGER_ENTITIES } from "@/lib/llm/demo-ids";
import { createCheck, isApiError, needsPresenterUnlock, plainError } from "@/lib/client/api";
import { BRAND } from "@/config/brand";
import { KindSwitch } from "./KindSwitch";

export const DEFAULT_GOAL = "paid reel deal";
export const DEFAULT_MANAGER_GOAL: string = DEMO_MANAGER_ENTITIES.goal;

/** Every word on the form that changes with the switch. Brand is the default (the Lumen demo). */
export const START_COPY = {
  brand: {
    label: "Which brand do you want to reach?",
    placeholder: "e.g. Lumen Skincare",
    hint: "A brand or an agency. Name or website.",
    empty: "Type a brand or agency name.",
    goal: DEFAULT_GOAL,
    submit: "Find insiders",
    busy: "Finding insiders…",
  },
  manager: {
    label: "Which manager reached out to you?",
    placeholder: "e.g. Starpath Talent Group",
    hint: "A talent manager or management company. Name or website.",
    empty: "Type the manager's name.",
    goal: DEFAULT_MANAGER_GOAL,
    submit: "Ask their clients",
    busy: "Finding their clients…",
  },
} as const satisfies Record<CheckTargetKind, Record<string, string>>;

/** Validate the start form. Returns field errors (plain words) or null. */
export function validateStart(brand: string, goal: string, kind: CheckTargetKind = "brand"): { brand?: string; goal?: string } | null {
  const errors: { brand?: string; goal?: string } = {};
  if (!brand.trim()) errors.brand = START_COPY[kind].empty;
  else if (brand.trim().length > FIELD_CAPS.brandName) errors.brand = `Keep it under ${FIELD_CAPS.brandName} characters.`;
  if (!goal.trim()) errors.goal = "Add a goal, like “paid reel deal”.";
  else if (goal.trim().length > FIELD_CAPS.goal) errors.goal = `Keep it under ${FIELD_CAPS.goal} characters.`;
  return errors.brand || errors.goal ? errors : null;
}

/** The line under the start card. Brand keeps the product description; manager says what a manager check does. */
export const START_ABOUT: Record<CheckTargetKind, string> = {
  brand: BRAND.description,
  manager: "Find creators who've worked with a manager, hear how it went, and get cited points before you sign.",
};

export function StartForm({ onKindChange, initialKind = "brand" }: { onKindChange?: (kind: CheckTargetKind) => void; initialKind?: CheckTargetKind } = {}) {
  const router = useRouter();
  const [brand, setBrand] = useState("");
  const [goal, setGoal] = useState<string>(START_COPY[initialKind].goal);
  const [errors, setErrors] = useState<{ brand?: string; goal?: string }>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [kind, setKind] = useState<CheckTargetKind>(initialKind);
  const copy = START_COPY[kind];

  function switchKind(next: CheckTargetKind) {
    // An untouched goal follows the switch; a typed one stays.
    if (goal.trim() === START_COPY[kind].goal) setGoal(START_COPY[next].goal);
    setKind(next);
    onKindChange?.(next);
    setErrors({});
    setFailure(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const v = validateStart(brand, goal, kind);
    setErrors(v ?? {});
    setFailure(null);
    setLocked(false);
    if (v) return;
    setBusy(true);
    try {
      // Brand sends no kind at all, so the Lumen request body is unchanged.
      const { checkId } = await createCheck(
        kind === "manager" ? { brand: brand.trim(), goal: goal.trim(), kind } : { brand: brand.trim(), goal: goal.trim() },
      );
      router.push(`/check/${encodeURIComponent(checkId)}`);
    } catch (err) {
      setBusy(false);
      if (needsPresenterUnlock(err)) setLocked(true);
      else if (isApiError(err, "not_found")) setErrors({ brand: err.message });
      else if (isApiError(err) && err.field === "goal") setErrors({ goal: err.message });
      else if (isApiError(err) && err.field === "brand") setErrors({ brand: err.message });
      else setFailure(plainError(err));
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-busy={busy || undefined}>
      <KindSwitch value={kind} onChange={switchKind} disabled={busy} className="-mb-2" />
      <TextField
        id="brand"
        name="brand"
        label={copy.label}
        labelClassName="font-serif text-display font-normal leading-tight text-balance"
        placeholder={copy.placeholder}
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        size="lg"
        autoFocus
        value={brand}
        onChange={(e) => setBrand(e.target.value)}
        error={errors.brand}
        hint={copy.hint}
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
      <Button type="submit" size="tap" iconEnd="arrowRight" loading={busy} loadingLabel={copy.busy}>
        {copy.submit}
      </Button>
      {kind === "manager" ? (
        <p className="-mb-4 text-center text-caption">
          <Link href="/managers" className="inline-flex min-h-11 items-center text-ink-subtle underline underline-offset-2 hover:text-ink">
            No manager yet? Find one through a referral
          </Link>
        </p>
      ) : null}
      <p className="text-center text-caption">
        <Link href="/connect" className="inline-flex min-h-11 items-center text-ink-subtle underline underline-offset-2 hover:text-ink">
          Where does your network come from?
        </Link>
      </p>
    </form>
  );
}
