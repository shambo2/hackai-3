"use client";

import { useState } from "react";
import { Button, Card, Disclosure, ErrorState, Icon, PathTrail } from "@/components/ui";
import type { MutualPage, MutualPageReady } from "@/lib/api/contracts";
import { forwardRoute, getMutualPage, isApiError, plainError } from "@/lib/client/api";
import { useLoad } from "@/lib/client/hooks";
import { PhoneHeadline, PhoneMessage, PhoneShell, PhoneSkeleton } from "./PhoneShell";
import { BadLink, LoadFailed, Waiting } from "./common";
import { isManagerPage, lastHopRole, mutualAskLine } from "@/lib/client/kind-copy";

export function MutualView({ token }: { token: string }) {
  const page = useLoad<MutualPage>(() => getMutualPage(token), { pollWhile: (d) => d.state === "waiting" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // True only after a Forward tap in this visit: the success badge pops then, not when a done link reopens.
  const [justSent, setJustSent] = useState(false);

  if (page.loading && !page.data) return <PhoneShell><PhoneSkeleton /></PhoneShell>;
  if (page.error && !page.data) {
    return <PhoneShell>{page.error.code === "not_found" ? <BadLink /> : <LoadFailed message={page.error.message} onRetry={page.reload} />}</PhoneShell>;
  }
  const d = page.data!;
  if (d.state === "waiting") return <PhoneShell><Waiting name={d.you.name} what="the ask to pass on" /></PhoneShell>;
  if (d.state === "forwarded") {
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="answered" tone="success" pop={justSent} title={`Sent to ${d.insider.name}. Thanks!`}>
          Nothing else to do. {d.requester.name} will see it on the board.
        </PhoneMessage>
      </PhoneShell>
    );
  }
  if (d.state === "closed") {
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="check" title="No longer needed. Thanks!">
          {d.requester.name} already got what they needed. Nothing to do here.
        </PhoneMessage>
      </PhoneShell>
    );
  }

  async function onForward(ready: MutualPageReady) {
    setBusy(true);
    setError(null);
    try {
      await forwardRoute(token);
      setJustSent(true);
      page.setData({ ...ready, state: "forwarded" });
    } catch (e) {
      if (isApiError(e, "conflict")) page.setData({ ...ready, state: "closed" });
      else setError(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const manager = isManagerPage(d);
  return (
    <PhoneShell
      eyebrow={d.brand.name}
      action={
        <div className="flex flex-col gap-2">
          {error ? <ErrorState layout="inline" title="That didn't go through" description={`${error} Tap Forward again.`} /> : null}
          <Button size="tap" iconEnd="send" loading={busy} loadingLabel="Sending…" onClick={() => onForward(d)}>
            Forward to {d.insider.name}
          </Button>
        </div>
      }
    >
      <PhoneHeadline sub={mutualAskLine({ requester: d.requester.name, brand: d.brand.name, goal: d.goal, manager })}>
        Can you pass this to {d.insider.name}?
      </PhoneHeadline>
      <Card tone="raised" className="flex flex-col gap-2 rounded-xl">
        <p className="flex items-center gap-2 text-caption font-semibold text-ink-muted">
          <Icon name="users" size={18} className="shrink-0" />
          Why {d.insider.name}
        </p>
        <p className="text-body text-ink text-pretty">{d.why}</p>
      </Card>
      <PathTrail
        orientation="vertical"
        animate={false}
        status="pending"
        showStatus={false}
        hops={[
          { id: "requester", name: d.requester.name, role: "Asking" },
          { id: "you", name: d.you.name, role: "You" },
          { id: "insider", name: d.insider.name, role: lastHopRole(manager ? "manager" : "brand") },
        ]}
      />
      <Disclosure summary="See the message they get">
        <div className="flex flex-col gap-2">
          <p className="text-caption font-semibold text-ink">{d.intro.subject}</p>
          <p className="whitespace-pre-line text-caption text-ink-muted text-pretty">{d.intro.body}</p>
        </div>
      </Disclosure>
    </PhoneShell>
  );
}
