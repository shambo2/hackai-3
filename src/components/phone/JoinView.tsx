"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, ErrorState, Icon, TextField, buttonClasses } from "@/components/ui";
import { JOIN_NAME_MAX, type JudgeSlot } from "@/lib/api/contracts";
import { getJoinStatus, isApiError, joinSlot, plainError } from "@/lib/client/api";
import { JOIN_NAME_FIELD, SLOT_COPY, joinBody, joinNameError, loadJoin, nameFromForm, saveJoin, type SavedJoin } from "@/lib/client/join";
import { PhoneHeadline, PhoneShell } from "./PhoneShell";
import { Waiting } from "./common";

export function JoinView({ slot }: { slot: JudgeSlot | null }) {
  if (!slot) return <SlotPicker />;
  return <JoinSlot key={slot} slot={slot} />;
}

function SlotPicker() {
  return (
    <PhoneShell>
      <PhoneHeadline sub="Pick the role on your card. No sign-up.">Join the demo</PhoneHeadline>
      <ul className="flex flex-col gap-3">
        {(["A", "B"] as const).map((s) => (
          <li key={s}>
            <Link
              href={`/join?slot=${s.toLowerCase()}`}
              className="plate-strong liquid flex min-h-16 items-center justify-between gap-3 rounded-xl px-5 py-3"
            >
              <span className="min-w-0">
                <span className="block text-lead font-semibold text-ink">{SLOT_COPY[s].title}</span>
                <span className="block text-caption text-ink-muted">{SLOT_COPY[s].role}</span>
              </span>
              <Icon name="arrowRight" size={22} className="shrink-0 text-ink-subtle" />
            </Link>
          </li>
        ))}
      </ul>
    </PhoneShell>
  );
}

const NAME_INPUT_ID = "judge-name";

const noopSubscribe =() => () => {};

/** false in the server HTML and during hydration, true once React owns the page. */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function JoinSlot({ slot }: { slot: JudgeSlot }) {
  const router = useRouter();
  const copy = SLOT_COPY[slot];
  // The name field is uncontrolled and read from the form at submit: a judge on a slow
  // tunnel can type into the server-rendered input before React hydrates, and a controlled
  // value="" would drop that text (state never saw it). The submit button stays disabled
  // until hydration so a pre-hydration tap can't fire a native GET that drops ?slot; it
  // shows the loading look ("Loading…" + spinner) meanwhile, not a dimmed dead button.
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Name clash (400 on field `name`): shown under the field, which gets focus back.
  const [nameError, setNameError] = useState<string | null>(null);
  // TextField takes no ref, so find the input by id. Runs after the re-render that
  // re-enables it (busy=false), so focus sticks.
  useEffect(() => {
    if (nameError) document.getElementById(NAME_INPUT_ID)?.focus();
  }, [nameError]);
  // A phone that already joined goes straight to its saved /f or /a page. That page is
  // the waiting room ("You're in. Waiting for the ask…") and switches by itself when ready.
  const [joined, setJoined] = useState<SavedJoin | null>(null);
  useEffect(() => {
    const saved = loadJoin(slot);
    if (!saved) return;
    let alive = true;
    // Reading localStorage must wait for the client; this runs once per slot.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setJoined(saved);
    getJoinStatus(saved.token)
      .then(() => alive && router.replace(saved.url))
      .catch((e) => {
        if (!alive) return;
        if (isApiError(e, "not_found")) {
          // The demo was reset: forget the old seat and show the join button again.
          saveJoin(slot, null);
          setJoined(null);
        } else {
          router.replace(saved.url); // offline hiccup: the phone page retries by itself
        }
      });
    return () => {
      alive = false;
    };
  }, [slot, router]);

  async function onJoin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Read before setBusy: FormData skips disabled controls.
    const name = nameFromForm(new FormData(e.currentTarget));
    setBusy(true);
    setError(null);
    setNameError(null);
    try {
      const res = await joinSlot(joinBody(slot, name));
      const saved = { token: res.token, url: res.url, name: res.name };
      saveJoin(slot, saved);
      setJoined(saved);
      router.replace(res.url);
    } catch (err) {
      const saved = loadJoin(slot);
      if (isApiError(err, "conflict") && saved) {
        router.replace(saved.url);
        return;
      }
      const taken = joinNameError(err);
      if (taken) setNameError(taken);
      else setError(isApiError(err, "conflict") ? "That seat is taken. Ask the presenter for the other card." : plainError(err));
      setBusy(false);
    }
  }

  if (joined) {
    return (
      <PhoneShell eyebrow={copy.title}>
        <Waiting name={joined.name} what="your part" />
      </PhoneShell>
    );
  }

  return (
    <form onSubmit={onJoin} noValidate className="contents">
      <PhoneShell
        eyebrow={copy.title}
        action={
          <div className="flex flex-col gap-2">
            {error ? <ErrorState layout="inline" title="Couldn't join" description={error} /> : null}
            <Button type="submit" size="tap" iconEnd="arrowRight" loading={busy || !hydrated} loadingLabel={hydrated ? "Joining…" : "Loading…"}>
              I&apos;m in
            </Button>
          </div>
        }
      >
        <PhoneHeadline sub={copy.does}>You&apos;re {copy.title}</PhoneHeadline>
        <TextField
          id={NAME_INPUT_ID}
          name={JOIN_NAME_FIELD}
          error={nameError ?? undefined}
          label="Your first name (optional)"
          autoComplete="given-name"
          autoCapitalize="words"
          enterKeyHint="go"
          maxLength={JOIN_NAME_MAX}
          defaultValue=""
          disabled={busy}
          hint={`Leave it blank and we'll call you ${copy.title}.`}
        />
        <p className="text-caption text-ink-muted">
          Wrong card?{" "}
          <Link href={`/join?slot=${slot === "A" ? "b" : "a"}`} className={buttonClasses({ variant: "ghost", size: "md", className: "-ml-2 underline" })}>
            I&apos;m {SLOT_COPY[slot === "A" ? "B" : "A"].title}
          </Link>
        </p>
      </PhoneShell>
    </form>
  );
}
