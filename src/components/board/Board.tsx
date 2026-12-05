"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  Button,
  Card,
  ErrorState,
  Icon,
  LiveIndicator,
  LiveRegion,
  Panel,
  Skeleton,
  SkeletonText,
  StatusPill,
  Theme,
  Toast,
  ToastViewport,
  buttonClasses,
  type LiveState,
} from "@/components/ui";
import type { BoardSnapshot, OfferFlag, RouteStatus } from "@/lib/api/contracts";
import type { ConnState } from "@/lib/client/board-state";
import { activeRoutes, stageHeadline, stageSubline } from "@/lib/client/format";
import { useBoardStream, useNow } from "@/lib/client/hooks";
import { BriefList, FlagList } from "@/components/brief/BriefList";
import { FeedPanelBody } from "./FeedPanel";
import { GraphMapLazy } from "./GraphMapLazy";
import { OfferBox } from "./OfferBox";
import { RoutesPanelBody, RoutesSkeleton } from "./RoutesPanel";

const liveState: Record<ConnState, LiveState> = {
  connecting: "connecting",
  live: "live",
  reconnecting: "connecting",
  offline: "offline",
};
const liveLabel: Record<ConnState, string> = {
  connecting: "Connecting",
  live: "Live",
  reconnecting: "Reconnecting",
  offline: "Offline",
};

/** Board grid: map on the left (7 of 12), two stacked panels on the right. Fills the viewport; panels scroll inside. */
const GRID =
  "grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] min-[1680px]:gap-6";

export function Board({ checkId }: { checkId: string }) {
  const state = useBoardStream(checkId);
  const { snapshot, error, conn } = state;

  if (!snapshot) {
    if (error?.fatal) {
      return (
        <BoardShell>
          <div className="flex flex-1 items-center justify-center">
            <ErrorState
              title={error.code === "not_found" ? "We couldn't find that check" : "This board can't load"}
              description={
                error.code === "not_found"
                  ? "It may have been reset. Start a new check to see the board."
                  : error.message
              }
              action={
                <Link href="/" className={buttonClasses({ variant: "secondary" })}>
                  Start a new check
                </Link>
              }
            />
          </div>
        </BoardShell>
      );
    }
    return <BoardLoading message={error ? error.message : null} />;
  }
  return <LiveBoard checkId={checkId} snapshot={snapshot} conn={conn} fresh={state.fresh} announcement={state.announcement} notice={state.notice} />;
}

function BoardShell({ children }: { children: React.ReactNode }) {
  return (
    <Theme theme="board" root className="flex h-dvh min-h-[40rem] flex-col gap-4 overflow-hidden px-4 py-4 lg:px-8 lg:py-5 min-[1680px]:gap-6 min-[1680px]:px-12 min-[1680px]:py-8">
      {children}
    </Theme>
  );
}

function BoardLoading({ message }: { message: string | null }) {
  return (
    <BoardShell>
      <header className="flex items-start justify-between gap-6" aria-busy>
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <Skeleton shape="text" width="16rem" />
          <Skeleton shape="text" width="70%" className="h-12" />
        </div>
        <LiveIndicator state="connecting" label={message ? "Reconnecting" : "Connecting"} />
      </header>
      {message ? <ErrorState layout="inline" title="Still trying to reach the board" description={message} /> : null}
      <div className={GRID}>
        <Card padding="none" className="relative min-h-[24rem] overflow-hidden lg:col-span-7">
          <Skeleton className="absolute inset-0 rounded-none" />
        </Card>
        <div className="flex min-h-0 flex-col gap-4 lg:col-span-5">
          <Panel title="Warm paths" headingId="routes-loading">
            <RoutesSkeleton />
          </Panel>
          <Panel title="Answers" headingId="answers-loading">
            <SkeletonText lines={3} />
          </Panel>
        </div>
      </div>
    </BoardShell>
  );
}

interface LiveBoardProps {
  checkId: string;
  snapshot: BoardSnapshot;
  conn: ConnState;
  fresh: readonly string[];
  announcement: string | null;
  notice: { id: number; text: string } | null;
}

function LiveBoard({ checkId, snapshot, conn, fresh, announcement, notice }: LiveBoardProps) {
  const now = useNow(1000);
  const { check, target, brief } = snapshot;
  const briefStarted = check.stage === "writing_brief" || check.stage === "done" || brief.items.length > 0;

  // The brief replaces the routes panel when it starts; the offer check replaces the feed.
  // One small toggle lets the presenter look back without moving anything else.
  const [topView, setTopView] = useState<"auto" | "routes" | "brief">("auto");
  const showBrief = topView === "brief" || (topView === "auto" && briefStarted);

  const [offerState, setOfferState] = useState<{ checking: boolean; text: string | null; flags: OfferFlag[] }>({ checking: false, text: null, flags: [] });
  const flags = snapshot.offerFlags.length ? snapshot.offerFlags : offerState.flags;
  const hasOffer = offerState.checking || flags.length > 0 || check.offerText !== null;
  const [bottomView, setBottomView] = useState<"auto" | "answers" | "offer">("auto");
  const showOffer = bottomView === "offer" || (bottomView === "auto" && hasOffer);

  const anchors = useMemo(() => new Set(snapshot.answers.map((a) => a.id)), [snapshot.answers]);
  const live = activeRoutes(snapshot);
  const statuses = [...new Set(snapshot.routes.map((r) => r.status))] as RouteStatus[];

  // Reroute toast: visible for a few seconds, top right, never covering the map's centre.
  const [hiddenToast, setHiddenToast] = useState<number | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setHiddenToast(notice.id), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const toastVisible = notice !== null && hiddenToast !== notice.id;

  const intro = snapshot.routes.find((r) => r.intro && r.status !== "rerouted");

  return (
    <BoardShell>
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 max-w-[60rem]">
          <p className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle">
            {target.name}
            {target.kind === "agency" ? " (agency)" : ""} · {check.goal}
          </p>
          <h1 className="mt-1 text-display font-semibold leading-tight text-ink text-balance">{stageHeadline(snapshot)}</h1>
          <p className="mt-1 text-body text-ink-muted text-pretty">{stageSubline(snapshot)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          {brief.ready ? (
            <Link href={`/brief/${encodeURIComponent(checkId)}`} className={buttonClasses({ variant: "secondary", size: "md" })} target="_blank" rel="noopener">
              Share brief <Icon name="arrowRight" />
            </Link>
          ) : null}
          <LiveIndicator state={liveState[conn]} label={liveLabel[conn]} />
        </div>
      </header>
      {check.stage === "failed" ? (
        <ErrorState
          layout="inline"
          title="This check stopped"
          description="Something went wrong on our side. Start a new check to try again."
          action={
            <Link href="/" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              New check
            </Link>
          }
        />
      ) : null}

      <div className={GRID}>
        <Card as="section" padding="none" aria-labelledby="map-h" className="relative min-h-[24rem] overflow-hidden lg:col-span-7">
          <h2 id="map-h" className="sr-only">
            Network map
          </h2>
          <p className="sr-only">
            {`You, ${snapshot.graph.nodes.length - 1} people and brands. ${live.length} warm paths are lit: `}
            {live.map((r) => r.hops.map((h) => h.name).join(" to ")).join("; ")}.
          </p>
          <GraphMapLazy snapshot={snapshot} />
          {statuses.length ? (
            <div className="pointer-events-none absolute bottom-4 left-4 flex flex-wrap gap-2" aria-hidden>
              {statuses.map((s) => (
                <StatusPill key={s} status={s} size="sm" />
              ))}
            </div>
          ) : null}
        </Card>

        <div className="grid min-h-0 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-4 lg:col-span-5 min-[1680px]:gap-6">
          {showBrief ? (
            <Panel
              tone="focus"
              title={brief.ready ? "Your brief" : "Writing your brief…"}
              headingId="brief-h"
              className="overflow-y-auto overflow-x-hidden"
              aside={
                <Button variant="ghost" size="sm" onClick={() => setTopView("routes")}>
                  See paths
                </Button>
              }
            >
              <div className="flex flex-col gap-5">
                <BriefList brief={brief} anchors={anchors} />
                {intro?.intro ? (
                  <Card tone="sunken" as="section" aria-labelledby="intro-h" className="flex flex-col gap-2">
                    <p id="intro-h" className="text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle">
                      Intro request{intro.mutualName ? ` · through ${intro.mutualName}` : ""}
                    </p>
                    <p className="text-body font-semibold text-ink">{intro.intro.subject}</p>
                    <p className="whitespace-pre-line text-caption text-ink-muted text-pretty">{intro.intro.body}</p>
                  </Card>
                ) : null}
                {brief.ready ? (
                  <OfferBox
                    checkId={checkId}
                    onChecking={(text) => {
                      setOfferState({ checking: true, text, flags: [] });
                      setBottomView("auto");
                    }}
                    onFlags={(f) => setOfferState((s) => ({ ...s, checking: false, flags: f }))}
                    onFailed={() => setOfferState((s) => ({ ...s, checking: false }))}
                  />
                ) : null}
              </div>
            </Panel>
          ) : (
            <Panel
              title="Warm paths"
              headingId="routes-h"
              className="overflow-y-auto overflow-x-hidden"
              aside={
                briefStarted ? (
                  <Button variant="ghost" size="sm" onClick={() => setTopView("brief")}>
                    See brief
                  </Button>
                ) : (
                  <span className="tabular text-caption text-ink-subtle">{live.length} live</span>
                )
              }
            >
              <RoutesPanelBody snapshot={snapshot} now={now} />
            </Panel>
          )}

          {showOffer ? (
            <Panel
              title="Offer check"
              headingId="offer-h"
              className="overflow-y-auto overflow-x-hidden"
              aside={
                <Button variant="ghost" size="sm" onClick={() => setBottomView("answers")}>
                  See answers
                </Button>
              }
            >
              <div className="flex flex-col gap-3">
                {(offerState.text ?? check.offerText) ? (
                  <p className="line-clamp-2 text-caption text-ink-muted" title={offerState.text ?? check.offerText ?? undefined}>
                    &ldquo;{offerState.text ?? check.offerText}&rdquo;
                  </p>
                ) : null}
                {flags.length ? (
                  <FlagList flags={flags} anchors={anchors} />
                ) : offerState.checking ? (
                  <div aria-busy className="flex flex-col gap-3">
                    <p className="text-caption text-ink-muted">Checking each claim against what insiders said…</p>
                    <SkeletonText lines={3} />
                  </div>
                ) : (
                  <p className="text-caption text-ink-muted">Nothing in this offer to check.</p>
                )}
              </div>
            </Panel>
          ) : (
            <Panel
              title="Answers"
              headingId="answers-h"
              className="overflow-y-auto overflow-x-hidden"
              aside={
                hasOffer ? (
                  <Button variant="ghost" size="sm" onClick={() => setBottomView("offer")}>
                    See offer check
                  </Button>
                ) : snapshot.answers.length ? (
                  <span className="tabular text-caption text-ink-subtle">{snapshot.answers.length} in</span>
                ) : null
              }
            >
              <FeedPanelBody answers={snapshot.answers} fresh={fresh} now={now} />
            </Panel>
          )}
        </div>
      </div>

      <LiveRegion message={announcement ?? ""} />
      <ToastViewport placement="top-right">
        {toastVisible ? (
          <Toast tone="info" icon="rerouted" title="Trying another path" description={notice.text} onDismiss={() => setHiddenToast(notice.id)} />
        ) : null}
      </ToastViewport>
    </BoardShell>
  );
}
