"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button, ErrorState, QuestionGroup, QuestionOption } from "@/components/ui";
import { TextAreaField } from "@/components/forms/TextField";
import type { InsiderPage, InsiderPageReady } from "@/lib/api/contracts";
import { answerRoute, getInsiderPage, isApiError, plainError } from "@/lib/client/api";
import { buildAnswer, type Picks } from "@/lib/client/answer-form";
import { optionLabel } from "@/lib/client/format";
import { useLoad } from "@/lib/client/hooks";
import { PhoneHeadline, PhoneMessage, PhoneShell, PhoneSkeleton } from "./PhoneShell";
import { BadLink, LoadFailed, Waiting } from "./common";

export function InsiderView({ token }: { token: string }) {
  const page = useLoad<InsiderPage>(() => getInsiderPage(token), { pollWhile: (d) => d.state === "waiting" });
  const [done, setDone] = useState<"sent" | null>(null);

  if (page.loading && !page.data) return <PhoneShell><PhoneSkeleton /></PhoneShell>;
  if (page.error && !page.data) {
    return <PhoneShell>{page.error.code === "not_found" ? <BadLink /> : <LoadFailed message={page.error.message} onRetry={page.reload} />}</PhoneShell>;
  }
  const d = page.data!;
  if (d.state === "waiting") return <PhoneShell><Waiting name={d.you.name} what="the question" /></PhoneShell>;
  if (done === "sent") {
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="answered" tone="success" title={`Sent. Thanks, ${d.you.name}!`}>
          Your answer helps {d.requester.name} get a fair deal from {d.brand.name}. Nothing else to do.
        </PhoneMessage>
      </PhoneShell>
    );
  }
  if (d.state === "answered") {
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="answered" tone="success" title="You already answered. Thanks!">
          {d.requester.name} has your answer. Nothing else to do.
        </PhoneMessage>
      </PhoneShell>
    );
  }
  if (d.state === "closed") {
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="check" title="This ask is closed. Thanks anyway!">
          {d.requester.name} doesn&apos;t need an answer anymore. Nothing to do here.
        </PhoneMessage>
      </PhoneShell>
    );
  }
  return <AnswerForm token={token} page={d} onSent={() => setDone("sent")} onAnswered={() => page.setData({ ...d, state: "answered" })} />;
}

function AnswerForm({ token, page, onSent, onAnswered }: { token: string; page: InsiderPageReady; onSent: () => void; onAnswered: () => void }) {
  const [picks, setPicks] = useState<Picks>({});
  const [note, setNote] = useState("");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const againRef = useRef<HTMLDivElement>(null);
  const total = page.questions.length;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const built = buildAnswer(page.questions, picks, note);
    if (!built.ok) {
      setMissing(true);
      againRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      againRef.current?.querySelector("input")?.focus({ preventScroll: true });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await answerRoute(token, built.body);
      window.scrollTo({ top: 0 });
      onSent();
    } catch (err) {
      if (isApiError(err, "conflict")) onAnswered();
      else setError(plainError(err));
      setBusy(false);
    }
  }

  const sub = page.mutual
    ? `${page.mutual.name} passed this on. Tap what fits; it takes 20 seconds.`
    : "Tap what fits; it takes 20 seconds.";

  return (
    <form onSubmit={onSubmit} noValidate className="contents">
      <PhoneShell
        eyebrow={page.brand.name}
        action={
          <div className="flex flex-col gap-2">
            {error ? <ErrorState layout="inline" title="That didn't go through" description={`${error} Tap Send again.`} /> : null}
            <Button type="submit" size="tap" iconEnd="send" loading={busy} loadingLabel="Sending…">
              Send
            </Button>
          </div>
        }
      >
        <PhoneHeadline sub={sub}>
          {page.requester.name} is asking about {page.brand.name}
        </PhoneHeadline>
        {page.questions.map((q, i) => {
          const isAgain = q.field === "again";
          return (
            <div key={q.id} ref={isAgain ? againRef : undefined}>
              <QuestionGroup
                legend={q.label}
                step={`${i + 1} of ${total}${isAgain ? "" : " · optional"}`}
                error={isAgain && missing && !picks.again ? "Pick one to send your answer." : undefined}
              >
                {q.options.map((opt) => (
                  <QuestionOption
                    key={opt}
                    name={q.id}
                    value={opt}
                    label={optionLabel(q.field, opt)}
                    checked={picks[q.field] === opt}
                    onChange={() => setPicks((p) => ({ ...p, [q.field]: opt }))}
                    disabled={busy}
                    required={isAgain}
                  />
                ))}
              </QuestionGroup>
            </div>
          );
        })}
        <TextAreaField
          id="note"
          label="Anything else? (optional)"
          placeholder="e.g. Ask for Dana, not the agency."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={page.noteMax}
          showCount={note.length > page.noteMax * 0.8}
          disabled={busy}
        />
      </PhoneShell>
    </form>
  );
}
