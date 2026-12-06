"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import {
  Button,
  Disclosure,
  EmptyState,
  ErrorState,
  Icon,
  LiveIndicator,
  LiveRegion,
  Panel,
  Skeleton,
  SkeletonText,
  SHORT_BOARD_QUERY,
  StatusPill,
  Theme,
  buttonClasses,
  cn,
  useGrowOnly,
  useMediaQuery,
  useScrollGlide,
  type LiveState,
} from "@/components/ui";
import type { BoardSnapshot, OfferFlag, RouteStatus } from "@/lib/api/contracts";
import type { ConnState } from "@/lib/client/board-state";
import { indexSources } from "@/lib/client/citations";
import { activeRoutes, stageHeadline, stageSubline } from "@/lib/client/format";
import { useBoardStream, useNow } from "@/lib/client/hooks";
import { boardNewsEntries } from "@/lib/client/news";
import { BriefList, FlagList } from "@/components/brief/BriefList";
import { NewsFeed } from "./FeedPanel";
import { GraphMapLazy } from "./GraphMapLazy";
import { AiStrip } from "./AiStrip";
import { OfferBox } from "./OfferBox";
import { noAnswersYet, offerCheckingLine } from "@/lib/client/kind-copy";
// Import-free constants module (client-safe): the rehearsed manager pitch the warmed offer check expects.
import { DEMO_MANAGER_OFFER_TEXT } from "@/lib/llm/demo-ids";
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

/**
 * Board layout (lg+): the page never scrolls and no panel shows a scrollbar.
 * Content first: the map sits straight on the ambient field (no box), and ONE frosted glass sheet
 * on the right holds everything you read. Inside the sheet, groups are set apart by space and a
 * quiet label, never by boxes inside boxes.
 * - Before any news: map 7/12 on the left, the sheet (warm paths and why) on the right.
 * - Once news arrives: the map shrinks to 5/12 with the paths listed under it; the sheet (7/12)
 *   is one news column, newest first (brief, offer check, then answers and reroutes).
 * - When the brief is ready the paths step aside and the map takes the left column.
 * The news column is newest-first, so anything that runs past the bottom is old news; it
 * dissolves under the sheet's bottom edge instead of being cut.
 */
const GRID = "grid min-h-0 flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] min-[1680px]:gap-8";
/** An offer the stream shows with no flags reads "Nothing to check" only after this long. */
const OFFER_QUIET_MS = 30_000;
/** The stall headline ("Noor didn't answer, trying another path") stays up at least this long. */
const STALL_HOLD_MS = 4_500;
/**
 * The glass sheet: the one large blurred surface (plus the header capsules), never over the map canvas.
 * It hugs its content (lg:self-start) up to the full row, so a quiet moment is a small slab, not a big empty one.
 * [--tint:7%]: pills and chips on the glass use a lighter tint so their labels keep 6.2:1 over the field's lights.
 */
const SHEET = "glass motion-sheet relative flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl [--tint:7%] lg:max-h-full lg:self-start";
/** Hidden-scrollbar column inside the sheet: wheel and focus still reach old items, nothing looks scrollable. */
const NEWS_COL =
  "flex min-h-0 min-w-0 flex-1 flex-col gap-7 p-5 [--edge-fade:32px] lg:overflow-y-auto lg:scroll-edge lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden min-[1680px]:gap-8 min-[1680px]:p-7";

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
  return (
    <LiveBoard
      checkId={checkId}
      snapshot={snapshot}
      conn={conn}
      fresh={state.fresh}
      announcement={state.announcement}
      stalls={state.stalls}
      ties={state.ties}
    />
  );
}

function BoardShell({ children }: { children: React.ReactNode }) {
  return (
    <Theme
      theme="board"
      root
      className="flex min-h-dvh flex-col gap-4 px-4 py-4 lg:h-dvh lg:overflow-hidden lg:px-8 lg:py-6 min-[1680px]:gap-6 min-[1680px]:px-12 min-[1680px]:py-9"
    >
      {children}
    </Theme>
  );
}

/** Fixed height: context line, one-line headline, one-line subline. The map below never moves. */
/** `tight`: below 800 px tall at the close, a smaller headline and the subline only for screen readers. */
function Header({ context, headline, subline, aside, tight = false, quiet = false }: { context: React.ReactNode; headline: React.ReactNode; subline: React.ReactNode; aside: React.ReactNode; tight?: boolean; quiet?: boolean }) {
  return (
    <header className="flex shrink-0 flex-col-reverse items-start justify-between gap-x-6 gap-y-3 lg:flex-row">
      <div className="min-w-0 flex-1">
        <p className="text-caption font-medium text-ink-subtle lg:truncate">{context}</p>
        <h1 className={cn("mt-0.5 text-display font-semibold leading-tight tracking-[-0.03em] text-ink text-balance lg:line-clamp-1", tight && "[@media(max-height:799px)]:text-title")}>{headline}</h1>
        <p className={cn("mt-1 text-body text-ink-muted text-pretty lg:line-clamp-1", (tight || quiet) && "lg:sr-only")}>{subline}</p>
      </div>
      {/* min-h-11: the Done + Share brief pair is as tall as the live capsule, so the headline never shifts at the close. */}
      <div className="flex min-h-11 shrink-0 items-center gap-3">{aside}</div>
    </header>
  );
}

/** Chrome floats: the connection state sits in a small capsule, not on the page. */
function Capsule({ children }: { children: React.ReactNode }) {
  return <span className="glass inline-flex h-12 items-center gap-2 rounded-full px-5">{children}</span>;
}

function BoardLoading({ message }: { message: string | null }) {
  return (
    <BoardShell>
      <div aria-busy className="flex shrink-0 items-start justify-between gap-6">
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <Skeleton shape="text" width="16rem" />
          <Skeleton shape="text" width="70%" className="h-12" />
        </div>
        <Capsule>
          <LiveIndicator state="connecting" label={message ? "Reconnecting" : "Connecting"} />
        </Capsule>
      </div>
      {message ? <ErrorState layout="inline" title="Still trying to reach the board" description={message} /> : null}
      <div className={GRID}>
        <div className="relative h-80 overflow-hidden rounded-xl lg:col-span-7 lg:h-auto">
          <Skeleton className="absolute inset-0 rounded-xl" />
        </div>
        <div className={cn(SHEET, "lg:col-span-5")}>
          <div className={NEWS_COL}>
            <Panel tone="plain" titleSize="xs" title="Warm paths" headingId="routes-loading">
              <RoutesSkeleton />
            </Panel>
          </div>
        </div>
      </div>
    </BoardShell>
  );
}

function DoneIndicator() {
  return (
    <span role="status" className="inline-flex items-center gap-2 px-2 text-caption font-semibold text-success">
      <Icon name="check" className="shrink-0" />
      Done
    </span>
  );
}

interface LiveBoardProps {
  checkId: string;
  snapshot: BoardSnapshot;
  conn: ConnState;
  fresh: readonly string[];
  announcement: string | null;
  stalls: Readonly<Record<string, string>>;
  /** New connections seen over the stream (tie.added), shown in the news column. */
  ties: Readonly<Record<string, { at: string; text: string }>>;
}

function LiveBoard({ checkId, snapshot, conn, fresh, announcement, stalls, ties }: LiveBoardProps) {
  const now = useNow(1000);
  const { check, target, brief } = snapshot;
  const briefStarted = check.stage === "writing_brief" || check.stage === "done" || brief.items.length > 0;

  const [offerState, setOfferState] = useState<{ checking: boolean; text: string | null; flags: OfferFlag[]; empty: boolean }>({ checking: false, text: null, flags: [], empty: false });
  const flags = snapshot.offerFlags.length ? snapshot.offerFlags : offerState.flags;
  const offerText = offerState.text ?? check.offerText;
  const hasOffer = offerState.checking || flags.length > 0 || check.offerText !== null;
  // The stream has no "offer done" event: an offer with no flags yet is still being checked.
  // "Nothing to check" only after our own paste came back empty, or the stream stayed quiet.
  const [offerSeen, setOfferSeen] = useState<{ text: string; at: number } | null>(null);
  if (check.offerText && offerSeen?.text !== check.offerText) setOfferSeen({ text: check.offerText, at: now });
  const offerQuiet = offerSeen !== null && now - offerSeen.at > OFFER_QUIET_MS;
  const offerEmpty = flags.length === 0 && !offerState.checking && (offerState.empty || offerQuiet);
  const offerActive = hasOffer && briefStarted;
  const [briefOpen, setBriefOpen] = useState(false);
  // The paste box stays mounted while checking (so a failure can show its message), gone once flags exist.
  const showOfferBox = flags.length === 0 && check.offerText === null;

  const news = useMemo(() => boardNewsEntries(snapshot, stalls, ties), [snapshot, stalls, ties]);
  const sources = useMemo(() => indexSources(brief.items, flags), [brief.items, flags]);
  const anchors = useMemo(() => new Set(snapshot.answers.map((a) => a.id)), [snapshot.answers]);
  // Projector heights (720, 900): one-line claims so all of them fit without scrolling.
  const shortScreen = useMediaQuery(SHORT_BOARD_QUERY);
  const desktop = useMediaQuery("(min-width: 1024px)");
  // The close on a desktop board: compact brief above compact claims, all in view.
  const closeCompact = offerActive && desktop && !briefOpen;
  const claimDensity = desktop && (offerActive || shortScreen) ? "compact" : "full";
  // Projector close (720, 900 tall): the brief and the claims are the focal point, so their sheet
  // takes 8 of 12 and the finished map 4. The wider lines fit in two rows instead of being cut.
  const closeWide = closeCompact && shortScreen;
  const offerBody = (
    <div className={cn("flex flex-col", closeCompact ? "gap-2" : "gap-3")} aria-live="polite">
      {/* Desktop board: the pasted text shrinks to one line (full text on hover) so all the claims fit without scrolling. */}
      {/* 1280x720 close: the claims already quote the offer, so the pasted text goes (full text on the heading's hover). */}
      {offerText && !closeCompact ? (
        <p className="text-caption text-ink-muted text-pretty lg:line-clamp-1" title={offerText}>
          &ldquo;{offerText}&rdquo;
        </p>
      ) : null}
      {flags.length ? (
        <FlagList flags={flags} anchors={anchors} sources={sources} density={claimDensity} />
      ) : offerEmpty ? (
        <p className="text-caption text-ink-muted">Nothing in this offer to check.</p>
      ) : (
        <div aria-busy className="flex flex-col gap-3">
          <p className="text-caption text-ink-muted">{offerCheckingLine(target.kind)}</p>
          <SkeletonText lines={2} />
        </div>
      )}
    </div>
  );
  // A stall is the one beat the room must read: its headline holds for STALL_HOLD_MS before the next one replaces it.
  const rawHeadline = stageHeadline(snapshot);
  const stallBeat = check.stage === "waiting_for_answers" && snapshot.routes.some((r) => r.status === "stalled");
  const [heldStall, setHeldStall] = useState<{ text: string; at: number } | null>(null);
  if (stallBeat && heldStall?.text !== rawHeadline) setHeldStall({ text: rawHeadline, at: now });
  const headline = !stallBeat && heldStall && now - heldStall.at < STALL_HOLD_MS ? heldStall.text : rawHeadline;
  const live = activeRoutes(snapshot);
  // Once the brief is being written nobody is waiting on a path, so "Pending" leaves the legend.
  const waiting = check.stage === "finding_insiders" || check.stage === "waiting_for_answers";
  const statuses = ([...new Set(snapshot.routes.map((r) => r.status))] as RouteStatus[]).filter((s) => waiting || s !== "pending");

  const hasNews = news.length > 0 || briefStarted || hasOffer;
  // Paths stay on screen until the brief is ready.
  const showPaths = !brief.ready;
  const intro = snapshot.routes.find((r) => r.intro && r.status !== "rerouted");

  // Newest on top, always in view. When news lands or grows above, the column absorbs the jump in its
  // scroll offset and glides back to the top (no layout shift; instant under reduced motion).
  const newsCol = useRef<HTMLDivElement>(null);
  useScrollGlide(newsCol);
  // The paths list under the map keeps its height when a caption gets shorter, so neither it nor the map jumps.
  const pathsCard = useRef<HTMLElement>(null);
  useGrowOnly(pathsCard, `${desktop}:${shortScreen}`);

  // The map has no box: the canvas is see-through and sits straight on the field.
  const map = (
    <section aria-labelledby="map-h" className="relative h-80 shrink-0 lg:h-auto lg:min-h-80 lg:flex-1">
      <h2 id="map-h" className="sr-only">
        Network map
      </h2>
      <p className="sr-only">
        {`You, ${snapshot.graph.nodes.length - 1} people and brands. ${live.length} warm paths are lit: `}
        {live.map((r) => r.hops.map((h) => h.name).join(" to ")).join("; ")}.
      </p>
      <GraphMapLazy snapshot={snapshot} />
      {/* The legend only when the paths list is not right under the map (it would repeat the same pills). */}
      {statuses.length && !(hasNews && showPaths) ? (
        <div className="pointer-events-none absolute bottom-2 left-0 flex flex-wrap gap-2" aria-hidden>
          {statuses.map((s) => (
            <StatusPill key={s} status={s} size="sm" />
          ))}
        </div>
      ) : null}
    </section>
  );

  return (
    <BoardShell>
      <Header
        context={
          <>
            {target.name}
            {target.kind === "agency" ? " (agency)" : ""} · {check.goal}
          </>
        }
        headline={headline}
        subline={stageSubline(snapshot)}
        // 1280 x 720 close: the 100 px this frees lets the brief and all the claims wrap to two lines and still fit.
        tight={closeWide}
        quiet={closeCompact}
        aside={
          brief.ready ? (
            <span className="glass inline-flex h-14 items-center gap-2 rounded-full py-1.5 pr-1.5 pl-4">
              <DoneIndicator />
              <Link href={`/brief/${encodeURIComponent(checkId)}`} className={buttonClasses({ variant: "primary", size: "md" })} target="_blank" rel="noopener">
                Share brief <Icon name="arrowRight" />
              </Link>
            </span>
          ) : (
            <Capsule>
              <LiveIndicator state={liveState[conn]} label={liveLabel[conn]} />
            </Capsule>
          )
        }
      />
      {/* Manager checks run no AI step yet: no strip, rather than "Starting…" forever. */}
      {target.kind === "manager" && !snapshot.aiSteps?.length ? null : <AiStrip steps={snapshot.aiSteps ?? []} />}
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
        {/* Left: the network. Big until there is news, then a narrower map with the paths listed under it. */}
        <div className={cn("flex min-h-0 min-w-0 flex-col gap-3", hasNews ? (closeWide ? "lg:col-span-4" : "lg:col-span-5") : "lg:col-span-7")}>
          {map}
          {hasNews && showPaths ? (
            <section ref={pathsCard} aria-labelledby="routes-h" className="relative flex shrink-0 flex-col px-1">
              {/* No visible label: each row's pill already says the path's state. */}
              <h2 id="routes-h" className="sr-only">
                Warm paths, {live.length} live
              </h2>
              <RoutesPanelBody snapshot={snapshot} now={now} variant="compact" />
            </section>
          ) : null}
        </div>

        {/* Right: the glass sheet. Before news, the paths and why; after, one news column, newest on top. */}
        {/* Keyed by phase: when news opens, the sheet is a new sheet (it settles in), not the old one jumping 2/12 left. */}
        <div key={hasNews ? "news" : "paths"} className={cn(SHEET, hasNews ? (closeWide ? "lg:col-span-8" : "lg:col-span-7") : "lg:col-span-5")}>
          <div ref={newsCol} className={cn(NEWS_COL, closeCompact && "gap-5", closeWide && "[@media(max-height:799px)]:gap-3 [@media(max-height:799px)]:p-4")}>
            {!hasNews ? (
              <Panel tone="plain" titleSize="xs" title="Warm paths" headingId="routes-h" className="shrink-0">
                <div className="flex flex-col gap-4">
                  <RoutesPanelBody snapshot={snapshot} now={now} variant="detailed" />
                  {snapshot.routes.length ? (
                    <p className="flex items-center gap-2 text-caption text-ink-subtle">
                      <Icon name="inbox" className="shrink-0" />
                      Answers show up here the moment someone taps Send.
                    </p>
                  ) : null}
                </div>
              </Panel>
            ) : null}

            {/*
              The close (desktop): once the offer check runs, the brief stays on screen as a compact list
              (one line per talking point, citations visible) right above the claims, so the payoff and
              the red flags read together without scrolling. Expand opens the full brief again.
              Share brief lives only in the header, once.
            */}
            {briefStarted && closeCompact ? (
              <section aria-labelledby="brief-compact-h" className="flex shrink-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-3">
                  <h2 id="brief-compact-h" className="text-caption font-semibold text-ink-muted">
                    Your brief
                  </h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconEnd="chevronDown"
                    onClick={() => setBriefOpen(true)}
                    aria-controls="brief-panel"
                    aria-expanded={false}
                    // The 44 px hit area stays (::after); the row is only as tall as its label.
                    className={cn(closeWide && "[@media(max-height:799px)]:-my-1.5")}
                  >
                    Expand
                  </Button>
                </div>
                {/* 1920 x 1080 has room for one more line: the struck-through removed line, proof the code checked the AI. */}
                <BriefList brief={brief} anchors={anchors} sources={sources} pendingLines={3} density="compact" animate={false} showRemoved={!shortScreen} />
              </section>
            ) : null}
            {briefStarted ? (
              <Panel
                id="brief-panel"
                tone="plain"
                title={brief.ready ? "Your brief" : "Writing your brief…"}
                headingId="brief-h"
                className={cn("shrink-0", closeCompact && "hidden")}
                aside={
                  offerActive && desktop && briefOpen ? (
                    <Button variant="ghost" size="sm" onClick={() => setBriefOpen(false)} aria-controls="brief-panel" aria-expanded>
                      Compact
                    </Button>
                  ) : null
                }
              >
                <div className="flex flex-col gap-4" aria-live="polite">
                  <BriefList brief={brief} anchors={anchors} sources={sources} pendingLines={3} />
                  {brief.ready && (intro?.intro || showOfferBox) ? (
                    <div className="flex flex-wrap items-start gap-3">
                      {showOfferBox ? (
                        <OfferBox
                          checkId={checkId}
                          onChecking={(text) => setOfferState({ checking: true, text, flags: [], empty: false })}
                          onFlags={(f) => setOfferState((s) => ({ ...s, checking: false, flags: f, empty: f.length === 0 }))}
                          onFailed={() => setOfferState((s) => ({ ...s, checking: false, text: null }))}
                          sampleText={target.kind === "manager" ? DEMO_MANAGER_OFFER_TEXT : undefined}
                        />
                      ) : null}
                      {intro?.intro ? (
                        <Disclosure className="min-w-0 flex-1" summary={`Intro request${intro.mutualName ? ` through ${intro.mutualName}` : ""}`}>
                          <p className="text-body font-semibold text-ink">{intro.intro.subject}</p>
                          <p className="mt-1 whitespace-pre-line text-caption text-ink-muted text-pretty">{intro.intro.body}</p>
                        </Disclosure>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </Panel>
            ) : null}

            {/* The brief stays on top (the payoff); the offer check sits right under it. */}
            {hasOffer && closeCompact ? (
              <section aria-labelledby="offer-h" className="flex shrink-0 flex-col gap-2">
                {/* 1280 x 720: each claim's pill already says what was checked, so this label goes to screen readers. */}
                <h2 id="offer-h" title={offerText ?? undefined} className={cn("text-caption font-semibold text-ink-muted", closeWide && "[@media(max-height:799px)]:sr-only")}>
                  Offer check
                </h2>
                {offerBody}
              </section>
            ) : hasOffer ? (
              <Panel tone="plain" titleSize={briefStarted ? "xs" : "sm"} title="Offer check" headingId="offer-h" className="shrink-0">
                {offerBody}
              </Panel>
            ) : null}

            {hasNews ? (
              <Panel tone="plain" titleSize="xs" title="Answers" headingId="answers-h" className="shrink-0">
                <div aria-live="polite">
                  {news.length ? (
                    <NewsFeed entries={news} fresh={fresh} now={now} />
                  ) : (
                    <EmptyState size="sm" icon="inbox" title="No answers yet" description={noAnswersYet(target.kind)} />
                  )}
                </div>
              </Panel>
            ) : null}
          </div>
        </div>
      </div>

      <LiveRegion message={announcement ?? ""} />
    </BoardShell>
  );
}
