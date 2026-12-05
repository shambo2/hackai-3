"use client";

import { AnswerCard, Feed, FeedItem } from "@/components/ui";
import type { Route } from "@/lib/api/contracts";
import { quotedAmount, relativeTime } from "@/lib/client/format";
import type { NewsEntry } from "@/lib/client/news";

function stallAction(r: Route): string {
  return r.stallReason === "unsure" ? "wasn't sure" : "didn't answer in time";
}

/** The news column: answers and stalls in one list, newest first (the newest is always on top). */
export function NewsFeed({ entries, fresh, now }: { entries: readonly NewsEntry[]; fresh: readonly string[]; now: number }) {
  return (
    <Feed label="Answers and updates, newest first">
      {entries.map((e, i) => {
        if (e.kind === "stall") {
          const r = e.route;
          const next = e.next;
          return (
            <FeedItem
              key={e.key}
              name={r.insiderName}
              seed={r.insiderId}
              action={stallAction(r)}
              time={relativeTime(new Date(e.at).toISOString(), now)}
              status={r.status}
              index={i + 1}
              total={entries.length}
            >
              <p className="text-body text-ink text-pretty">
                {next
                  ? `Trying ${next.insiderName}${next.mutualName ? ` through ${next.mutualName}` : ""} instead.`
                  : r.status === "stalled"
                    ? "Looking for another path…"
                    : "No other path left."}
              </p>
            </FeedItem>
          );
        }
        const a = e.answer;
        return (
          <FeedItem
            key={e.key}
            name={a.insiderName}
            seed={a.insiderId}
            action={a.viaName ? `answered via ${a.viaName}` : "answered"}
            time={relativeTime(a.createdAt, now)}
            fresh={fresh.includes(a.id)}
            index={i + 1}
            total={entries.length}
          >
            <AnswerCard
              id={a.id}
              // No ids or names in the footer: the row above already says who answered and via whom.
              answerId=""
              rate={quotedAmount(a.note) ?? a.rateRange ?? undefined}
              daysToPay={a.daysToPay ?? undefined}
              daysToPayLabel={a.daysToPayLabel ?? undefined}
              contact={a.contact ?? undefined}
              again={a.again}
              redFlags={a.redFlags ?? undefined}
              note={a.note ?? undefined}
            />
          </FeedItem>
        );
      })}
    </Feed>
  );
}
