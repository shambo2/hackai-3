import Link from "next/link";
import { Avatar, Card, CitationMark, EmptyState, Icon, SectionHeader, Stat, buttonClasses, cn, type CitationSource } from "@/components/ui";
import type { FindManagersResponse, ManagerPick } from "@/lib/api/contracts";
import {
  byNumber,
  formatFollowers,
  formatPct,
  managerGist,
  nextStepLine,
  numberSources,
  pickOf,
  referralRole,
  sendHint,
  shareValue,
  sharedSourcesLabel,
  sharedStatSources,
  splitLastWord,
  type PageSources,
} from "@/lib/client/managers";
import { ReferralMessage } from "./ReferralMessage";

function Marks({ sources, numbers, className }: { sources: readonly CitationSource[]; numbers: PageSources; className?: string }) {
  if (!sources.length) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center", className)}>
      {byNumber(sources, numbers.numberOf).map((s) => (
        <CitationMark key={s.id} source={s} index={numbers.numberOf.get(s.id)} />
      ))}
    </span>
  );
}

/** The start page, opened on Manager. */
export const MANAGER_START_HREF = "/?kind=manager";

/** A sentence whose last word stays on one line with its citation marks, so a mark never wraps alone. */
export function TextWithMarks({
  text,
  sources,
  numbers,
  textClassName,
}: {
  text: string;
  sources: readonly CitationSource[];
  numbers: PageSources;
  /** Colour for the words only (the marks keep their own), e.g. text-danger on a red flag. */
  textClassName?: string;
}) {
  if (!sources.length) return <span className={textClassName}>{text}</span>;
  const { head, last } = splitLastWord(text);
  return (
    <>
      {head ? <span className={textClassName}>{head}</span> : null}
      <span className="whitespace-nowrap">
        <span className={textClassName}>{last}</span>
        <Marks sources={sources} numbers={numbers} />
      </span>
    </>
  );
}

/**
 * You -> Tamsin Reid -> Leah Ferreira. Stacked on a phone, one row from sm up.
 * Each arrow sits in the same no-wrap item as the chip after it, so a long path wraps a whole
 * hop to the next line and never leaves an arrow dangling at a row's end. A 3-hop path
 * (4 chips) uses smaller avatars and tighter gaps so it fits one row in the pick card at
 * 1440 and 1920.
 */
function ReferralChain({ pick }: { pick: ManagerPick }) {
  const hops = pick.referral?.hops ?? [];
  const compact = hops.length >= 4;
  return (
    <ol className={cn("flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-y-2", compact ? "sm:gap-x-1.5" : "sm:gap-x-2")} aria-label="Referral path">
      {hops.map((h, i) => (
        <li key={h.id} className={cn("flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center", compact && "sm:gap-1.5")}>
          {i > 0 ? (
            <span aria-hidden className="flex items-center pl-3 text-ink-subtle sm:pl-0">
              <Icon name="arrowRight" className="rotate-90 sm:rotate-0" />
            </span>
          ) : null}
          <span className={cn("plate flex min-w-0 items-center rounded-full py-1.5 pl-1.5", compact ? "gap-2.5 pr-3.5 sm:gap-2 sm:pr-3" : "gap-2.5 pr-3.5")}>
            {/* Compact (3-hop) shrinks the avatar from sm up only; the phone stack keeps md. */}
            {compact ? (
              <>
                <span className="flex sm:hidden">
                  <Avatar name={h.name} seed={h.id} size="md" decorative />
                </span>
                <span className="hidden sm:flex">
                  <Avatar name={h.name} seed={h.id} size="sm" decorative />
                </span>
              </>
            ) : (
              <Avatar name={h.name} seed={h.id} size="md" decorative />
            )}
            <span className="min-w-0">
              <span className="block truncate text-body font-semibold text-ink" title={h.name}>
                {h.role === "you" ? "You" : h.name}
              </span>
              {h.role !== "you" ? <span className="block text-caption text-ink-muted">{referralRole(h)}</span> : null}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function PickCard({ d, pick, numbers }: { d: FindManagersResponse; pick: ManagerPick; numbers: PageSources }) {
  const step = nextStepLine(pick);
  const sign = shareValue(pick.signAgain);
  const deals = shareValue(pick.dealsCameIn);
  const shared = sharedStatSources(pick);
  const statMarks = (ids: readonly string[]) => <Marks sources={ids.map((id) => numbers.resolve(id, pick.name))} numbers={numbers} className="-ml-[7px]" />;
  return (
    <Card tone="glass" padding="lg" as="section" aria-labelledby="pick-h" className="flex flex-col gap-8 xl:gap-4">
      <header className="flex flex-col gap-2">
        <p className="text-caption font-medium text-ink-subtle">
          Best fit for creators like you ({formatFollowers(d.requester.followers)} followers)
        </p>
        <h2 id="pick-h" className="font-serif text-display leading-tight text-ink text-balance">
          {pick.name}
        </h2>
      </header>

      <div className="flex flex-col gap-3">
        {/* One column on a phone so "clients" never orphans; three across from sm up. */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Stat
            label="Average cut"
            value={pick.commissionPct !== null ? formatPct(pick.commissionPct) : undefined}
            emptyText="No answer yet"
            hint={shared ? undefined : statMarks(pick.commissionAnswerIds)}
          />
          <Stat
            label="Would sign again"
            value={sign ?? undefined}
            unit={sign ? "clients" : undefined}
            emptyText="No answer yet"
            hint={shared ? undefined : statMarks(pick.signAgain.answerIds)}
          />
          <Stat
            label="Got paid deals"
            value={deals ?? undefined}
            unit={deals ? "clients" : undefined}
            emptyText="No answer yet"
            hint={shared ? undefined : statMarks(pick.dealsCameIn.answerIds)}
          />
        </div>
        {/* The three stats cite the same answers: say so once instead of repeating the chips. */}
        {shared ? (
          <p className="flex flex-wrap items-center gap-x-1 text-caption text-ink-muted" data-shared-sources>
            {sharedSourcesLabel(shared.length)}
            <Marks sources={shared.map((id) => numbers.resolve(id, pick.name))} numbers={numbers} />
          </p>
        ) : null}
      </div>

      {pick.readiness ? (
        <p className="text-body text-ink text-pretty">
          <TextWithMarks
            text={`${pick.readiness.text} You have ${formatFollowers(d.requester.followers)}.`}
            sources={pick.readiness.citations.map((c) => numbers.resolve(c.id, c))}
            numbers={numbers}
          />
        </p>
      ) : null}

      {pick.referral ? (
        <section aria-labelledby="way-h" className="flex flex-col gap-4">
          <SectionHeader id="way-h" title="Your way in" size="xs" level={3} />
          <ReferralChain pick={pick} />
          {step ? (
            <p className="text-lead font-semibold text-ink text-pretty">
              {step}
              {pick.happyClient ? (
                <span className="block text-body font-normal text-ink-muted">
                  <TextWithMarks
                    text={`${pick.happyClient.name} would sign with ${pick.name} again.`}
                    sources={pick.happyClient.answerIds.map((id) => numbers.resolve(id, pick.name))}
                    numbers={numbers}
                  />
                </span>
              ) : null}
            </p>
          ) : null}
          {/* The drafted message; nothing at all while the intro is null. */}
          {pick.referral.intro ? <ReferralMessage intro={pick.referral.intro} hint={sendHint(pick.referral.hops)} /> : null}
        </section>
      ) : null}
    </Card>
  );
}

function OtherManager({ m, numbers }: { m: ManagerPick; numbers: PageSources }) {
  return (
    <li className="plate flex flex-col gap-2 rounded-lg p-4" data-manager={m.managerId}>
      <p className="text-body font-semibold text-ink">{m.name}</p>
      <p className="tabular text-caption text-ink-muted">{managerGist(m)}</p>
      {m.redFlags.length ? (
        <div className="flex flex-col gap-1.5" role="group" aria-label={`Warnings about ${m.name}`}>
          <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-danger">
            <Icon name="alert" className="shrink-0" />
            Clients reported problems
          </p>
          <ul className="flex flex-col gap-1">
            {m.redFlags.map((f) => (
              <li key={f.kind} className="flex items-start gap-1.5 text-caption">
                <Icon name="flag" className="mt-[0.2em] shrink-0 text-danger" />
                <span className="min-w-0">
                  <TextWithMarks
                    text={f.label}
                    textClassName="text-danger"
                    sources={f.answerIds.map((id) => numbers.resolve(id, m.name))}
                    numbers={numbers}
                  />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {!m.referral ? <p className="text-caption text-ink-subtle">No one you know can introduce you to a happy client.</p> : null}
    </li>
  );
}

/** The find page body for a loaded response. Pure render; unit-tested with renderToStaticMarkup. */
export function ManagersResult({ data }: { data: FindManagersResponse }) {
  const pick = pickOf(data);
  const numbers = numberSources(data);
  const others = data.managers.filter((m) => m !== pick);

  if (!data.managers.length) {
    return (
      <Card tone="glass" padding="lg">
        <EmptyState
          icon="users"
          title="No managers to suggest yet"
          description="None of the creators like you have told us about a manager."
          action={
            <Link href={MANAGER_START_HREF} className={buttonClasses({ variant: "secondary", size: "md" })}>
              Check a manager
            </Link>
          }
        />
      </Card>
    );
  }

  return (
    // Projector first: the pick and the other managers side by side from xl up, so it all fits one 1920x1080 screen.
    <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,9fr)_minmax(0,4fr)]">
      {pick ? (
        <PickCard d={data} pick={pick} numbers={numbers} />
      ) : (
        <Card tone="glass" padding="lg">
          <EmptyState
            icon="users"
            title="No warm path to a manager yet"
            description="None of the managers below has a happy client you can reach through a friend."
          />
        </Card>
      )}
      {others.length ? (
        <section aria-labelledby="others-h" className="flex flex-col gap-3">
          <SectionHeader id="others-h" title={pick ? "Other managers" : "Managers"} size="xs" />
          <ul className="grid gap-3 lg:grid-cols-2 xl:grid-cols-1">
            {others.map((m) => (
              <OtherManager key={m.managerId} m={m} numbers={numbers} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
