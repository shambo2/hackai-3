"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button, Disclosure, ErrorState, QuestionGroup, QuestionOption, TextArea } from "@/components/ui";
import type { InsiderPage, InsiderPageReady } from "@/lib/api/contracts";
import { answerRoute, getInsiderPage, isApiError, plainError } from "@/lib/client/api";
import { buildAnswer, requiredFieldsFor, type Picks } from "@/lib/client/answer-form";
import { optionLabel } from "@/lib/client/format";
import { useLoad } from "@/lib/client/hooks";
import { PhoneHeadline, PhoneMessage, PhoneShell, PhoneSkeleton } from "./PhoneShell";
import { BadLink, LoadFailed, Waiting } from "./common";
import { isManagerPage } from "@/lib/client/kind-copy";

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
    // A manager check's thank-you talks about signing, not a deal (kind from the server).
    const manager = isManagerPage(d);
    return (
      <PhoneShell eyebrow={d.brand.name}>
        <PhoneMessage icon="answered" tone="success" pop title={`Sent. Thanks, ${d.you.name}!`}>
          {manager
            ? `Your answer helps ${d.requester.name} decide whether to sign with ${d.brand.name}. Nothing else to do.`
            : `Your answer helps ${d.requester.name} get a fair deal from ${d.brand.name}. Nothing else to do.`}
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
  const upfrontRef = useRef<HTMLDivElement>(null);
  // One tap: the rate on a brand page, the commission on a manager page (required); everything
  // else folds under "Add details".
  const required = requiredFieldsFor(page.questions);
  const isRequiredField = (f: InsiderPageReady["questions"][number]["field"]) => required.includes(f);
  const manager = required.includes("commission_range");
  const upfront = required.flatMap((f) => page.questions.filter((q) => q.field === f));
  const details = page.questions.filter((q) => !required.includes(q.field));

  const renderQuestion = (q: InsiderPageReady["questions"][number], required: boolean, optionalTag = false) => (
    <QuestionGroup
      key={q.id}
      legend={optionalTag ? `${q.label} (optional)` : q.label}
      error={required && missing && !picks[q.field] ? "Pick one to send your answer." : undefined}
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
          required={required}
        />
      ))}
    </QuestionGroup>
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const built = buildAnswer(page.questions, picks, note);
    if (!built.ok) {
      setMissing(true);
      const group = upfrontRef.current?.querySelector(`[data-field="${built.missing}"]`) ?? upfrontRef.current;
      group?.scrollIntoView({ behavior: "smooth", block: "center" });
      group?.querySelector("input")?.focus({ preventScroll: true });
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
    ? `${page.mutual.name} passed this on. One tap, then Send.`
    : "One tap, then Send.";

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
        <div ref={upfrontRef} className="flex flex-col gap-6">
          {upfront.map((q) => {
            const must = isRequiredField(q.field);
            return (
              <div key={q.id} data-field={q.field}>
                {renderQuestion(q, must, !must)}
              </div>
            );
          })}
        </div>
        {details.length ? (
          <Disclosure summary="Add details (optional)">
            <div className="flex flex-col gap-6 py-2">
              {details.map((q) => renderQuestion(q, false))}
              <TextArea
                id="note"
                label="Anything else?"
                placeholder={manager ? "e.g. Read the exit terms before you sign." : "e.g. Ask for Dana, not the agency."}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={page.noteMax}
                showCount="near"
                disabled={busy}
              />
            </div>
          </Disclosure>
        ) : null}
      </PhoneShell>
    </form>
  );
}
