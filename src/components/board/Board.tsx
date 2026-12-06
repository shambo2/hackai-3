"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  LiveIndicator,
  LiveRegion,
  Panel,
  Skeleton,
  SkeletonText,
  SHORT_BOARD_QUERY,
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
import { activeRoutes, mapSummary, stageHeadline, stageSubline } from "@/lib/client/format";
import { useBoardStream, useNow } from "@/lib/client/hooks";
import { boardNewsEntries } from "@/lib/client/news";
import { BriefList, FlagList } from "@/components/brief/BriefList";
import { NewsFeed } from "./FeedPanel";
import { GraphMapLazy } from "./GraphMapLazy";
import { MapLegend } from "./MapLegend";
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
 * Two parts side by side: the route map straight on the ambient field (no box), and ONE frosted
 * glass sheet holding everything you read. Space follows the moment:
 * - Until the brief is ready the map is the story: it takes about 60 % of the width, and the
 *   sheet beside it lists the warm paths, then the news (brief being written, offer check,
 *   answers and reroutes), newest first.
 * - Once the brief is ready the brief is the story: the sheet takes about 60 %, the map steps
 *   back to a calmer side view with more room around it. The widths glide (instant under
 *   reduced motion).
 * Inside the sheet, groups are set apart by space and a quiet label, never boxes inside boxes.
 * Anything that runs past the bottom is old news; it dissolves under the sheet's bottom edge.
 */
const STAGE = "flex min-h-0 flex-1 flex-col gap-6 lg:flex-row min-[1680px]:gap-10";
/** The map column: its flex-basis is what changes between the moments (see LiveBoard). */
const MAP_COL =
  "relative flex h-80 min-h-0 min-w-0 shrink-0 flex-col lg:h-auto motion-safe:transition-[flex-basis,padding] motion-safe:duration-[var(--dur-slow)] motion-safe:ease-[var(--ease-standard)]";
/** An offer the stream shows with no flags reads "Nothing to check" only after this long. */
const OFFER_QUIET_MS = 30_000;
/** How long the brief holds the news column's own glide while the close is framed (ms). */
const FRAME_HOLD_MS = 1000;
/** The news column's bottom edge fade (NEWS_COL --edge-fade), kept clear when framing the close. */
const EDGE_FADE_PX = 32;
/** The stall headline ("Noor didn't answer, trying another path") stays up at least this long. */
const STALL_HOLD_MS = 4_500;
/**
 * The glass sheet: the one large blurred surface, never over the map.
 * It hugs its content (lg:self-start) up to the full row, so a quiet moment is a small slab, not a big empty one.
 * [--tint:7%]: pills and chips on the glass use a lighter tint so their labels keep 6.2:1 over the field's lights.
 */
const SHEET = "glass motion-sheet relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl [--tint:7%] lg:max-h-full lg:self-start";
/** Hidden-scrollbar column inside the sheet: wheel and focus still reach old items, nothing looks scrollable. */
const NEWS_COL =
  "flex min-h-0 min-w-0 flex-1 flex-col gap-8 p-6 [--edge-fade:32px] lg:overflow-y-auto lg:scroll-edge lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden min-[1680px]:gap-10 min-[1680px]:p-8";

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

/**
 * Title, one plain subtitle (who and what, then what happens next), and the AI strip as small
 * text. Fixed height, so the map below never moves.
 */
function Header({ context, headline, subline, strip, aside }: { context: React.ReactNode; headline: React.ReactNode; subline: React.ReactNode; strip: React.ReactNode; aside: React.ReactNode }) {
  return (
    <header className="flex shrink-0 flex-col gap-2">
      <div className="flex flex-col-reverse items-start justify-between gap-x-8 gap-y-3 lg:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <h1 className="text-title font-semibold leading-tight tracking-[-0.02em] text-ink text-balance lg:line-clamp-1">{headline}</h1>
          <p className="text-body text-ink-muted text-pretty lg:line-clamp-1">
            <span className="font-medium text-ink">{context}</span>
            <span aria-hidden> · </span>
            {subline}
          </p>
        </div>
        {/* min-h-11: the Done + Share brief pair is as tall as the live capsule, so the title never shifts at the close. */}
        <div className="flex min-h-11 shrink-0 items-center gap-3">{aside}</div>
      </div>
      {/* The strip gets the full width, so every step fits on its one line. */}
      {strip}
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
      <div className={STAGE}>
        <div className={cn(MAP_COL, "overflow-hidden rounded-xl lg:basis-[58%]")}>
          <Skeleton className="absolute inset-0 rounded-xl" />
        </div>
        <div className={SHEET}>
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
    // Quiet next to Share brief: muted text, only the check is green (the one strong thing is the button).
    <span role="status" className="inline-flex items-center gap-2 px-2 text-caption font-medium text-ink-muted">
      <Icon name="check" className="shrink-0 text-success" />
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
  const statuses = [...new Set(snapshot.routes.map((r) => r.status))] as RouteStatus[];

  const hasNews = news.length > 0 || briefStarted || hasOffer;
  const intro = snapshot.routes.find((r) => r.intro && r.status !== "rerouted");
  // The AI strip carries the removed lines (its "Dropped 1 line with no source" step). Without that
  // step (an older recorded run) the brief keeps showing them, struck through: never silently gone.
  const showStrip = !(target.kind === "manager" && !snapshot.aiSteps?.length);
  const stripShowsDrops = showStrip && (snapshot.aiSteps ?? []).some((st) => st.step === "grounding" && st.details.length > 0);
  // People on the map (everyone on a route) plus the brand, for the screen-reader summary.
  const mapPeople = new Set(snapshot.routes.flatMap((r) => r.hops.slice(1).map((h) => h.id))).size + 1;

  // Newest on top, always in view. When news lands or grows above, the column absorbs the jump in its
  // scroll offset and glides back to the top (no layout shift; instant under reduced motion).
  const newsCol = useRef<HTMLDivElement>(null);
  useScrollGlide(newsCol);

  // Framing the close: when the offer check's flags arrive in this visit, the column glides to the start
  // of the brief (compact "Your brief" above the claims), wherever it was scrolled. The brief carries
  // data-glide-hold for that commit and FRAME_HOLD_MS, so the column's own glide cannot pull elsewhere.
  const [framed, setFramed] = useState(() => flags.length > 0);
  const [frameHold, setFrameHold] = useState(false);
  if (flags.length > 0 && !framed) {
    setFramed(true);
    setFrameHold(true);
  }
  useEffect(() => {
    if (!frameHold) return;
    const col = newsCol.current;
    const brief = col?.querySelector<HTMLElement>("[data-close-frame]");
    if (col && brief) {
      const style = getComputedStyle(col);
      if (style.overflowY === "auto" || style.overflowY === "scroll") {
        // Content coordinates: the brief's start, and the bottom of the first claim (worst first).
        const colTop = col.getBoundingClientRect().top - col.scrollTop;
        let top = brief.getBoundingClientRect().top - colTop - (parseFloat(style.paddingTop) || 0);
        const firstClaim = col.querySelector<HTMLElement>('[aria-label="Claims in the offer"] > li');
        if (firstClaim) {
          // If the brief and the first claim cannot both fit (a long brief on a 720 screen), the claim wins:
          // scroll just far enough that it sits fully above the bottom edge fade.
          const claimBottom = firstClaim.getBoundingClientRect().bottom - colTop;
          const visible = col.clientHeight - (parseFloat(style.paddingBottom) || 0) - EDGE_FADE_PX;
          if (claimBottom - top > visible) top = claimBottom - visible;
        }
        const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        col.scrollTo({ top: Math.max(0, Math.round(top)), behavior: reduce ? "auto" : "smooth" });
      }
    }
    const t = setTimeout(() => setFrameHold(false), FRAME_HOLD_MS);
    return () => clearTimeout(t);
  }, [frameHold]);
  // The paths list keeps its height when a caption gets shorter, so nothing under it jumps.
  const pathsCard = useRef<HTMLElement>(null);
  useGrowOnly(pathsCard, `${desktop}:${shortScreen}:${hasNews}`);

  // Space follows the moment: the map leads until the brief is ready, then the brief leads.
  const mapBasis = brief.ready ? (closeWide ? "lg:basis-[36%] lg:py-6" : "lg:basis-[38%] lg:py-10 lg:pl-2") : "lg:basis-[58%]";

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
        // Manager checks run no AI step yet: no strip, rather than "Starting…" forever.
        strip={showStrip ? <AiStrip steps={snapshot.aiSteps ?? []} /> : null}
        aside={
          brief.ready ? (
            // p-1 around a 48px button: the capsule rim sits 4px outside the button's orange edge (concentric, one line pair).
            <span className="glass inline-flex h-14 items-center gap-2 rounded-full p-1 pl-4">
              <DoneIndicator />
              <Link
                href={`/brief/${encodeURIComponent(checkId)}`}
                className={buttonClasses({ variant: "primary", size: "lg", className: "btn-primary-strong" })}
                target="_blank"
                rel="noopener"
              >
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

      <div className={STAGE}>
        {/* The map has no box: it sits straight on the field. Wide while the paths are the story, a calm side view once the brief is. */}
        <section aria-labelledby="map-h" className={cn(MAP_COL, mapBasis)}>
          <h2 id="map-h" className="sr-only">
            Network map
          </h2>
          <p className="sr-only">
            {mapSummary(
              mapPeople,
              live.map((r) => r.hops.map((h) => h.name)),
            )}
          </p>
          <div className="relative min-h-0 flex-1">
            <GraphMapLazy snapshot={snapshot} />
          </div>
          {/* The legend once the paths list has stepped aside (before that, each row's pill says the same). */}
          {brief.ready ? <MapLegend statuses={statuses} /> : null}
        </section>

        {/* The glass sheet: the warm paths until the brief is ready, then one news column, newest on top. */}
        <div className={SHEET}>
          <div ref={newsCol} className={cn(NEWS_COL, closeCompact && "gap-5", closeWide && "[@media(max-height:799px)]:gap-3 [@media(max-height:799px)]:p-4")}>
            {!brief.ready ? (
              <section ref={pathsCard} aria-labelledby="routes-h" className="flex shrink-0 flex-col gap-3">
                <h2 id="routes-h" className="text-caption font-semibold text-ink-muted">
                  Warm paths<span className="sr-only">, {live.length} live</span>
                </h2>
                <RoutesPanelBody snapshot={snapshot} now={now} variant={hasNews ? "compact" : "detailed"} />
                {!hasNews && snapshot.routes.length ? (
                  <p className="flex items-center gap-2 text-caption text-ink-subtle">
                    <Icon name="inbox" className="shrink-0" />
                    Answers show up here the moment someone taps Send.
                  </p>
                ) : null}
              </section>
            ) : null}

            {/*
              The close (desktop): once the offer check runs, the brief stays on screen as a compact list
              (one line per talking point, citations visible) right above the claims, so the payoff and
              the red flags read together without scrolling. Expand opens the full brief again.
              Share brief lives only in the header, once.
            */}
            {briefStarted && closeCompact ? (
              <section aria-labelledby="brief-compact-h" data-close-frame="" data-glide-hold={frameHold || undefined} className="flex shrink-0 flex-col gap-1">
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
                <BriefList brief={brief} anchors={anchors} sources={sources} pendingLines={3} density="compact" animate={false} />
              </section>
            ) : null}
            {briefStarted ? (
              <Panel
                id="brief-panel"
                // The frame target when the brief is expanded (the compact section is not rendered then).
                data-close-frame={closeCompact ? undefined : ""}
                data-glide-hold={!closeCompact && frameHold ? true : undefined}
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
                <div className="flex flex-col gap-5" aria-live="polite">
                  <BriefList brief={brief} anchors={anchors} sources={sources} pendingLines={3} removed={stripShowsDrops ? "hidden" : "list"} />
                  {/* Quiet next steps under the brief; the one primary action (Share brief) is in the header. */}
                  {brief.ready && (intro?.intro || showOfferBox) ? (
                    <div className="flex flex-wrap items-start gap-x-2 gap-y-3 border-t border-[color-mix(in_oklab,var(--ink)_10%,transparent)] pt-4">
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
                        <details className="group min-w-0 open:basis-full">
                          <summary className={cn(buttonClasses({ variant: "ghost" }), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                            <Icon name="mail" className="shrink-0" />
                            {`Intro request${intro.mutualName ? ` through ${intro.mutualName}` : ""}`}
                            <Icon name="chevronRight" className="shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
                          </summary>
                          <div className="plate mt-2 rounded-lg p-4">
                            <p className="text-body font-semibold text-ink">{intro.intro.subject}</p>
                            <p className="mt-1 whitespace-pre-line text-caption text-ink-muted text-pretty">{intro.intro.body}</p>
                          </div>
                        </details>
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
