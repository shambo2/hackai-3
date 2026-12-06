"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { InstagramDemoResponse } from "@/lib/api/instagram";
import { Card, Skeleton } from "@/components/ui";
import { SourceCard } from "./SourceCard";
import { isApiError, plainError } from "@/lib/client/api";
import { getInstagramDemo, instagramBrandLine, instagramHeadline } from "@/lib/client/instagram";

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: InstagramDemoResponse }
  | { kind: "locked" }
  | { kind: "error"; message: string };

/** /connect card: the seeded post evidence, clearly labelled as demo data (no live Instagram yet). */
export function InstagramDemo() {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const ctrl = new AbortController();
    getInstagramDemo(ctrl.signal).then(
      (data) => setState({ kind: "ready", data }),
      (e: unknown) => {
        if (ctrl.signal.aborted) return;
        setState(isApiError(e, "unauthorized") ? { kind: "locked" } : { kind: "error", message: plainError(e) });
      },
    );
    return () => ctrl.abort();
  }, []);

  return (
    <SourceCard
      id="instagram-heading"
      title="Instagram"
      chip="demo data"
      description="Brand tags from posts already in the network. Shows sample posts, not a live account."
      data-testid="instagram-demo"
    >
      {state.kind === "loading" ? (
        // Same padding and line heights as the loaded card, so nothing jumps when it arrives.
        <Card as="div" tone="raised" padding="md" className="flex flex-col gap-4" aria-busy="true" aria-label="Loading post counts">
          <div>
            <p className="flex h-[1lh] items-center text-body"><Skeleton shape="text" className="w-full" /></p>
            <p className="flex h-[1lh] items-center text-body"><Skeleton shape="text" className="w-1/3" /></p>
          </div>
          <div className="flex flex-col gap-2">
            {[0, 1, 2].map((i) => (
              // Matches a loaded row: name over counts on a phone, one line from sm up.
              <div key={i} className="flex flex-col gap-y-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4">
                <p className="flex h-[1lh] w-2/5 items-center text-body"><Skeleton shape="text" className="w-full" /></p>
                <p className="flex h-[1lh] w-1/3 items-center text-caption sm:w-1/4"><Skeleton shape="text" className="w-full" /></p>
              </div>
            ))}
          </div>
        </Card>
      ) : state.kind === "locked" ? (
        <p className="text-caption text-ink-subtle">
          <Link href="/admin" className="underline underline-offset-2 hover:text-ink">
            Unlock in /admin
          </Link>{" "}
          to see the post counts.
        </p>
      ) : state.kind === "error" ? (
        <p className="text-caption text-ink-subtle">Couldn&apos;t load the post counts. {state.message}</p>
      ) : (
        <Card as="div" tone="raised" padding="md" className="flex flex-col gap-4" data-testid="instagram-result">
          <p className="text-body text-ink text-pretty">{instagramHeadline(state.data)}</p>
          {state.data.brands.length ? (
            <ul className="flex flex-col gap-2" aria-label="Brands tagged most often">
              {state.data.brands.map((b) => (
                <li key={b.brandId} className="flex flex-col gap-y-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-x-4">
                  <span className="text-body font-semibold text-ink">{b.name}</span>
                  <span className="tabular text-caption text-ink-muted">{instagramBrandLine(b)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      )}
    </SourceCard>
  );
}
