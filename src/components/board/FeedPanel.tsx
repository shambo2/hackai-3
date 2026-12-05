"use client";

import { AnswerCard, EmptyState, Feed, FeedItem } from "@/components/ui";
import type { Answer } from "@/lib/api/contracts";
import { relativeTime } from "@/lib/client/format";

export function FeedPanelBody({ answers, fresh, now }: { answers: readonly Answer[]; fresh: readonly string[]; now: number }) {
  if (answers.length === 0) {
    return (
      <EmptyState
        size="sm"
        icon="inbox"
        title="No answers yet"
        description="Answers show up here the moment an insider taps Send."
      />
    );
  }
  const newest = [...answers].reverse();
  return (
    <Feed label="Answers, newest first">
      {newest.map((a, i) => (
        <FeedItem
          key={a.id}
          name={a.insiderName}
          seed={a.insiderId}
          action={a.viaName ? `answered via ${a.viaName}` : "answered"}
          time={relativeTime(a.createdAt, now)}
          fresh={fresh.includes(a.id)}
          index={i + 1}
          total={newest.length}
        >
          <AnswerCard
            id={a.id}
            answerId={a.id}
            rate={a.rateRange ?? undefined}
            daysToPay={a.daysToPay ?? undefined}
            daysToPayLabel={a.daysToPayLabel ?? undefined}
            contact={a.contact ?? undefined}
            again={a.again}
            redFlags={a.redFlags ?? undefined}
            note={a.note ?? undefined}
            author={a.insiderName}
            via={a.viaName ?? undefined}
          />
        </FeedItem>
      ))}
    </Feed>
  );
}
