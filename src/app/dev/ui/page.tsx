import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { BRAND } from "@/config/brand";
import {
  AnswerCard,
  Avatar,
  BriefItem,
  BriefItemSkeleton,
  Button,
  Card,
  Chip,
  cn,
  CitationMark,
  Disclosure,
  EmptyState,
  ErrorState,
  EvidenceChip,
  Feed,
  FeedItem,
  FeedItemSkeleton,
  FlagRow,
  sortClaims,
  Icon,
  LiveIndicator,
  Panel,
  PathTrail,
  QuestionGroup,
  QuestionOption,
  SectionHeader,
  Select,
  Skeleton,
  SkeletonText,
  Stat,
  StatGroup,
  StatusPill,
  TextArea,
  TextField,
  Theme,
  TieBadge,
  Toast,
  iconNames,
  motion,
  type CitationSource,
  type ClaimStatus,
  type EvidenceType,
  type PathHop,
  type RouteStatus,
  type ThemeName,
  type TieType,
} from "@/components/ui";
import { AiStrip } from "@/components/board/AiStrip";
import { BriefList } from "@/components/brief/BriefList";
import type { AiStep, Brief } from "@/lib/api/contracts";
import { DismissibleToast, Replay } from "./Replay";
import { devUiEnabled } from "./gate";

export const metadata: Metadata = {
  title: "Style guide",
  robots: { index: false },
};

/* ---------- Sample data (invented names only) ---------- */

const AI_AT = "2026-01-01T12:00:00.000Z";
/** The strip after the offer check: mixed sources, one dropped line (the grounding step is code). */
const SAMPLE_AI_STEPS: AiStep[] = [
  { id: "s1", step: "parseTarget", source: "cache", summary: "Read “Lumen Skincare” as lumenskincare.example (brand), agency Glow Agency", details: [], at: AI_AT },
  {
    id: "s2",
    step: "matchEvidence",
    source: "cache",
    summary: "Matched 3 invoices to Lumen and Glow Agency",
    details: [
      { text: "Invoice: Lumen reel, $1,800", reason: "Same brand, paid in 58 days" },
      { text: "Invoice: Glow Agency, $900", reason: "The agency that runs Lumen's creator deals" },
      { text: "Invoice: Lumen story, $600", reason: "Same brand, older" },
    ],
    at: AI_AT,
  },
  { id: "s3", step: "designQuestions", source: "cache", summary: "Wrote 4 questions for the insider", details: [], at: AI_AT },
  { id: "s4", step: "synthesizeBrief", source: "demo", summary: "Drafted 4 brief lines from 3 answers and 4 records", details: [], at: AI_AT },
  { id: "s5", step: "grounding", source: "code", summary: "Removed 1 line, kept 3", details: [{ text: "Lumen usually pays bonuses for reels over 50K views.", reason: "No answer or record says this." }], at: AI_AT },
  { id: "s6", step: "checkOffer", source: "cache", summary: "Checked 6 claims in the offer", details: [], at: AI_AT },
];

/** A ready brief with one removed line, for the compact close at 1920 x 1080. */
const SAMPLE_BRIEF: Brief = {
  ready: true,
  items: [
    { id: "b1", kind: "ask_for", text: "Ask for $1,800; Lumen paid that on a recent invoice for 1 reel + 3 stories.", citations: [{ id: "ans_a", kind: "answer", label: "Sam's answer" }] },
    { id: "b2", kind: "avoid", text: "Go direct to Lumen, not Glow Agency: the agency paid 97 days late.", citations: [{ id: "ev_2", kind: "invoice", label: "Glow invoice" }] },
  ] as Brief["items"],
  droppedCount: 1,
  dropped: [{ kind: "ask_for", text: "Lumen usually pays bonuses for reels over 50K views.", reason: "no_source" }],
};

const src = {
  // Same shape as citationSource() in src/lib/server/views.ts: the label names the source, an answer's
  // author is a role (never the name again), and evidence names the creator who holds the record.
  a1: { id: "ans_7", kind: "answer", label: "Sam's answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", when: "2 min ago", excerpt: "Paid $1,800 for one reel, net-60. Ask for Dana, not the agency.", href: "#ans_7" },
  a2: { id: "ans_3", kind: "answer", label: "Rin's answer", author: "Insider at Lumen Skincare", authorPhrase: "an insider at Lumen Skincare", when: "3 wk ago", excerpt: "Agency paid 97 days late. Invoice the brand directly." },
  ev4: { id: "ev_14", kind: "invoice", label: "Invoice to Lumen Skincare", author: "Sam Okafor", when: "4 mo ago", excerpt: "Invoice to Lumen Skincare · $2,100 · 2 reels, paid in 58 days" },
  ev9: { id: "ev_9", kind: "email", label: "Email thread with Lumen Skincare", author: "Rin Takeda", when: "6 wk ago", excerpt: "12 messages with Dana (brand partnerships)" },
  ev2: { id: "ev_2", kind: "post", label: "Post for Lumen Skincare", author: "Sam Okafor", when: "5 mo ago", excerpt: "#ad reel for Lumen Glow Serum" },
} satisfies Record<string, CitationSource>;

const hopsLive: PathHop[] = [
  { id: "me", name: "Ava Moreau", role: "You", tie: "community", tieWeight: 0.72 },
  { id: "judge-a", name: "Judge A", role: "Mutual", tie: "shared_buyers", tieWeight: 0.61 },
  { id: "sam", name: "Sam Okafor", role: "Insider" },
];
const hopsAnswered: PathHop[] = [
  { id: "me", name: "Ava Moreau", role: "You", tie: "met", tieWeight: 0.8 },
  { id: "rin", name: "Rin Takeda", role: "Insider" },
];
const hopsStalled: PathHop[] = [
  { id: "me", name: "Ava Moreau", role: "You", tie: "email", tieWeight: 0.44 },
  { id: "leo", name: "Leo Brandt", role: "Mutual", tie: "contact", tieWeight: 0.5 },
  { id: "noor", name: "Noor Haddad", role: "Insider" },
];
const hopsReroute: PathHop[] = [
  { id: "me", name: "Ava Moreau", role: "You", tie: "community", tieWeight: 0.66 },
  { id: "kai", name: "Kai Mendes", role: "Mutual", tie: "met", tieWeight: 0.7 },
  { id: "maya", name: "Maya Lindqvist", role: "Insider" },
];

/* Overflow stress: 40 chars with emoji, 38 chars with no spaces. Keep these. */
const LONG_SPACED = "Alexandria Konstantinopoulou-Whitfield 🌞";
const LONG_UNBROKEN = "Maximiliana_DeLaCruzVillanueva_Studios";
const hopsLong: PathHop[] = [
  { id: "me", name: "Ava Moreau", role: "You", tie: "community", tieWeight: 0.72 },
  { id: "long-a", name: LONG_SPACED, role: "Mutual", tie: "shared_buyers", tieWeight: 0.61 },
  { id: "long-b", name: LONG_UNBROKEN, role: "Insider" },
];

const routeStatuses: RouteStatus[] = ["pending", "forwarded", "answered", "stalled", "rerouted"];
const claimStatuses: ClaimStatus[] = ["consistent", "contradicted", "unverified"];
const evidenceTypes: EvidenceType[] = ["email", "invoice", "post", "answer"];
const tieTypes: TieType[] = ["shared_buyers", "email", "community", "contact", "met"];

/* ---------- Layout helpers ---------- */

function Specimen({ title, note, children, className }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-caption font-semibold text-ink">{title}</h3>
        {note ? <p className="text-micro text-ink-subtle">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Swatch({ name, cssVar }: { name: string; cssVar: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="size-10 shrink-0 rounded-full shadow-[var(--specular-soft)]" style={{ background: `var(${cssVar})` }} />
      <span className="min-w-0">
        <span className="block truncate text-caption font-semibold text-ink">{name}</span>
        <span className="block truncate font-mono text-micro text-ink-subtle">{cssVar}</span>
      </span>
    </div>
  );
}

/* ---------- Board composition (the 1:00-3:30 demo moments) ---------- */

function BoardShowcase() {
  return (
    <div className="flex flex-col gap-6">
      {/* Board top bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-caption font-medium text-ink-subtle">Lumen Skincare · paid reel deal</p>
          <h2 className="mt-1 text-display font-semibold text-ink text-balance">3 insiders, 3 warm paths</h2>
        </div>
        <div className="flex items-center gap-4">
          {/* The one LIVE on this screen, in a floating capsule. */}
          <span className="plate inline-flex h-11 items-center rounded-full px-4">
            <LiveIndicator state="live" />
          </span>
          <Button variant="secondary" size="md" iconStart="refresh">
            Replay
          </Button>
        </div>
      </div>

      <StatGroup className="sm:grid-cols-4">
        <Stat label="Insiders found" value="3" hint="from 9 evidence items" />
        <Stat label="Typical rate" value="$1,800" hint="2 answers, 1 invoice" />
        <Stat label="Days to pay" value="60" unit="days" hint="one report of 97" tone="danger" qualifier={{ icon: "clock", label: "late" }} />
        <Stat label="Answers" value="2" unit="of 3" hint="1 rerouted" />
      </StatGroup>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel
          tone="plain"
          titleSize="xs"
          title="Warm paths (on the field, no box)"
          headingId="routes-h"
          aside={<StatusPill status="forwarded" label="1 in flight" />}
        >
          <Replay label="Replay path light-up">
            <ul className="flex flex-col">
              <li className="pb-5">
                <PathTrail hops={hopsLive} status="forwarded" caption="Strength 0.44 · 2 hops" />
              </li>
              <li className="py-5">
                <PathTrail hops={hopsAnswered} status="answered" caption="Strength 0.80 · 1 hop" />
              </li>
              <li className="py-5">
                <PathTrail hops={hopsStalled} status="stalled" caption="No reply in 45 s" />
              </li>
              <li className="py-5">
                <PathTrail hops={hopsReroute} status="pending" caption="Rerouted from Noor Haddad · strength 0.46" />
              </li>
              <li className="pt-5">
                <PathTrail hops={hopsLong} status="answered" caption="Long-name stress test" />
              </li>
            </ul>
          </Replay>
        </Panel>

        <Card tone="glass" padding="lg" className="self-start">
        <Panel tone="plain" titleSize="xs" title="Answers (inside the glass sheet)" headingId="feed-h">
          <Replay label="Replay arrival">
            <Feed label="Answers arriving">
              {/* tie.added: a network event, so an icon tile instead of an avatar. */}
              <FeedItem name="New connection" icon="link" time="now" fresh index={1} total={5}>
                <p className="text-body text-ink text-pretty">You and Ravi Menon share 15 buyers.</p>
              </FeedItem>
              <FeedItem name="Sam Okafor" seed="sam" action="answered via Judge A" time="now" fresh index={2} total={5}>
                <AnswerCard
                  id="ans_7"
                  answerId="ans_7"
                  rate="$1,800"
                  daysToPay={60}
                  daysToPayLabel="46-75 days (net-60)"
                  contact="Dana"
                  again="yes"
                  note="Ask for Dana, not the agency."
                  author="Sam Okafor"
                  via="Judge A"
                />
              </FeedItem>
              <FeedItem name="Noor Haddad" seed="noor" action="route stalled, rerouting to Maya" time="18s" status="stalled" index={3} total={5} />
              <FeedItem name={LONG_UNBROKEN} seed="long-b" action="answered via Kai Mendes" time="2m" index={4} total={5}>
                <AnswerCard answerId="ans_12" rate="$2,100" daysToPay={58} contact={LONG_SPACED} again="unsure" />
              </FeedItem>
              <FeedItem name="Rin Takeda" seed="rin" action="answered" time="3 wk" index={5} total={5}>
                <p className="font-serif text-lead leading-snug text-ink">&ldquo;Agency paid 97 days late.&rdquo;</p>
              </FeedItem>
            </Feed>
          </Replay>
        </Panel>
        </Card>
      </div>

      {/* The close: one glass sheet, the brief on top, the offer check under it, space between. */}
      <Card tone="glass" padding="lg" className="grid grid-cols-[minmax(0,1fr)] gap-10 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <Panel tone="plain" title="Your brief" headingId="brief-h" aside={<Chip color="var(--success)" icon="shield">All cited</Chip>}>
          <Replay label="Replay brief">
            <ol className="flex flex-col gap-1">
              <BriefItem kind="opener" index={0} citations={[src.a1]}>
                Judge A suggested I reach out. Sam worked with your team on the Glow Serum launch.
              </BriefItem>
              <BriefItem kind="ask_for" index={1} citations={[src.a1, src.ev4]}>
                Ask for $1,800 to $2,100 per reel; that is what creators your size were paid.
              </BriefItem>
              <BriefItem kind="contact" index={2} citations={[src.a1, src.ev9]}>
                Go to Dana in brand partnerships, not Glow Agency.
              </BriefItem>
              <BriefItem kind="avoid" index={3} citations={[src.a2]}>
                Do not accept net-90 through the agency; one insider was paid 97 days late.
              </BriefItem>
            </ol>
          </Replay>
        </Panel>

        <Panel tone="plain" titleSize="xs" title="Offer check" headingId="flags-h" aside={<Chip icon="flag" fit>2 flags</Chip>}>
          <Replay label="Replay flags">
            <ul className="flex flex-col gap-2">
              <FlagRow index={0} claim="Payment within 30 days of posting" status="contradicted" reason="Two insiders report 60 and 97 days." citations={[src.a1, src.a2]} />
              <FlagRow index={1} claim="Send a $49 onboarding fee to secure the slot" status="contradicted" reason="No insider was asked to pay. Pay-to-play is a known scam pattern." citations={[src.ev9]} />
              <FlagRow index={2} claim="Contract comes from Lumen's legal team" status="unverified" reason="No evidence either way yet." />
              <FlagRow index={3} claim="Usage rights limited to 30 days" status="consistent" reason="Matches the 2 reels Sam invoiced." citations={[src.ev4]} />
            </ul>
          </Replay>
        </Panel>
      </Card>
    </div>
  );
}

/* ---------- Materials ---------- */

/** The three layers, back to front: the field, one glass sheet, plates on the glass. */
function MaterialsShowcase() {
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Card tone="glass" padding="lg" className="flex flex-col gap-6">
        <SectionHeader title="Glass sheet" description="tone=glass. Blur 28 px + saturate 180 % over the field, under a tinted scrim that already meets the text contrast floor. One per screen, large and still." />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card tone="default" padding="md">
            <p className="text-caption font-semibold text-ink">Plate</p>
            <p className="text-caption text-ink-muted">tone=default. A fill and a rim of light, no blur. Use on glass.</p>
          </Card>
          <Card tone="raised" padding="md">
            <p className="text-caption font-semibold text-ink">Raised plate</p>
            <p className="text-caption text-ink-muted">tone=raised. A plate on a plate.</p>
          </Card>
          <Card tone="sunken" padding="md">
            <p className="text-caption font-semibold text-ink">Well</p>
            <p className="text-caption text-ink-muted">tone=sunken. Recessed: a quoted draft.</p>
          </Card>
          <Card tone="focus" padding="md">
            <p className="text-caption font-semibold text-ink">Focus plate</p>
            <p className="text-caption text-ink-muted">tone=focus. A warm rim. One per screen.</p>
          </Card>
        </div>
        <Panel tone="plain" title="Titled panel" headingId="mat-titled-h">
          <p className="text-caption text-ink-muted">A title with one hairline under it (--divider). The quiet xs label below has none.</p>
        </Panel>
        <Panel tone="plain" titleSize="xs" title="Plain group" headingId="mat-plain-h">
          <p className="text-caption text-ink-muted">tone=plain. No box: space and one quiet label do the grouping.</p>
        </Panel>
      </Card>
      <div className="flex flex-col gap-4">
        <Specimen title="Fallbacks" note="prefers-reduced-transparency, prefers-contrast">
          <div className="flex flex-col gap-3">
            <div className="rounded-xl p-5" style={{ background: "var(--glass-solid)", boxShadow: "var(--glass-shadow)" }}>
              <p className="text-caption font-semibold text-ink">Reduced transparency</p>
              <p className="text-caption text-ink-muted">The same sheet as a solid tinted surface. No blur.</p>
            </div>
            <div className="rounded-xl p-5" style={{ background: "var(--glass-solid)", boxShadow: "inset 0 0 0 1px var(--line-strong)" }}>
              <p className="text-caption font-semibold text-ink">More contrast</p>
              <p className="text-caption text-ink-muted">A real edge replaces the rim of light; the field lights go.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span
                className="inline-flex h-11 items-center rounded-full px-5 text-caption font-semibold"
                style={{ background: "var(--primary-solid)", color: "var(--primary-ink)", boxShadow: "var(--primary-edge)" }}
              >
                Primary, solid
              </span>
              <span className="text-caption text-ink-muted">The clear glass primary under reduced transparency.</span>
            </div>
          </div>
        </Specimen>
        <Specimen title="Capsules" note="chrome floats over content">
          <div className="flex flex-wrap items-center gap-3">
            <span className="plate inline-flex h-11 items-center rounded-full px-4">
              <LiveIndicator state="live" />
            </span>
            <Button size="md">Share brief</Button>
            <Button size="md" variant="secondary" iconStart="shield">
              Paste an offer
            </Button>
          </div>
        </Specimen>
        <Specimen title="Board close" note="the one primary: lg, 2px edge; Done stays quiet">
          <span className="glass inline-flex h-14 items-center gap-2 rounded-full p-1 pl-4">
            <span className="inline-flex items-center gap-2 px-2 text-caption font-medium text-ink-muted">
              <Icon name="check" className="shrink-0 text-success" />
              Done
            </span>
            <Button size="lg" iconEnd="arrowRight" className="btn-primary-strong">
              Share brief
            </Button>
          </span>
        </Specimen>
      </div>
    </div>
  );
}

/* ---------- Primitive matrix (rendered in every theme) ---------- */

function PrimitiveMatrix({ ns }: { ns: string }) {
  return (
    <div className="gap-10 lg:columns-2 [&>*]:mb-10 [&>*]:break-inside-avoid">
      <Specimen title="Button" note="variants, sizes, states">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button size="sm" iconStart="send">Small</Button>
          <Button size="md" iconEnd="arrowRight">Medium</Button>
          <Button size="lg">Large</Button>
          <Button loading loadingLabel="Sending">Send</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="mt-3 flex max-w-sm flex-col gap-2">
          <Button size="tap" iconEnd="forwarded">Forward to Sam</Button>
          <Button size="tap" variant="secondary">Not now</Button>
          <Button size="tap" loading loadingLabel="Sending answer">Send</Button>
        </div>
      </Specimen>

      <Specimen title="StatusPill" note="route and claim status, icon + label">
        <div className="flex flex-wrap gap-2">
          {routeStatuses.map((s) => (
            <StatusPill key={s} status={s} />
          ))}
          <StatusPill status="forwarded" live label="Live" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {claimStatuses.map((s) => (
            <StatusPill key={s} kind="claim" status={s} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusPill status="answered" size="sm" />
          <StatusPill status="answered" size="md" />
          <StatusPill status="answered" size="lg" />
        </div>
      </Specimen>

      <Specimen title="EvidenceChip" note="type, detail, age, strength meter, id">
        <div className="flex flex-wrap gap-2">
          {evidenceTypes.map((t, i) => (
            <EvidenceChip key={t} type={t} ageDays={[42, 120, 150, 3][i]} score={[0.55, 0.95, 0.3, 0.7][i]} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <EvidenceChip type="invoice" detail="$2,100 · paid in 58d" ageDays={120} score={0.9} evidenceId="ev_14" />
          <EvidenceChip type="email" detail="12 messages · lumenskin.co" size="sm" ageDays={40} />
        </div>
      </Specimen>

      <Specimen title="TieBadge and Chip" note="5 tie types; tie strength in words (>= 0.75 strong, >= 0.45 medium, else weak), never a percentage; generic chip">
        <div className="flex flex-wrap gap-2">
          {tieTypes.map((t) => (
            <TieBadge key={t} type={t} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <TieBadge type="met" weight={0.92} size="md" />
          <TieBadge type="shared_buyers" weight={0.61} size="md" />
          <TieBadge type="contact" weight={0.3} size="md" />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Chip icon="shield" color="var(--success)">All cited</Chip>
          <Chip icon="clock" color="var(--ink-muted)" variant="outline">45 s deadline</Chip>
          <Chip color="var(--accent-text)" icon="sparkle">Warmest</Chip>
        </div>
      </Specimen>

      <Specimen title="Avatar" note="initials, deterministic colour, rings">
        <div className="flex flex-wrap items-center gap-3">
          {["Ava Moreau", "Sam Okafor", "Rin Takeda", "Noor Haddad", "Kai Mendes", "Maya Lindqvist", "Leo Brandt"].map((n) => (
            <Avatar key={n} name={n} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <Avatar name="Ava Moreau" size="sm" />
          <Avatar name="Ava Moreau" size="md" ring="you" />
          <Avatar name="Sam Okafor" size="lg" ring="live" />
          <Avatar name="Judge B" size="xl" ring="live" />
        </div>
      </Specimen>

      <Specimen title="CitationMark" note="tap or click opens (tap again closes); mouse hover and keyboard focus preview; Esc or outside tap closes">
        <p className="text-body text-ink text-pretty">
          Lumen paid $1,800 for a single reel
          <CitationMark source={src.a1} index={1} />
          and invoices cleared in about 58 days
          <CitationMark source={src.ev4} index={2} />. One agency deal ran 97 days
          <CitationMark source={src.a2} index={3} />.
        </p>
        <p className="mt-2 text-caption text-ink-muted">
          Email and post sources:
          <CitationMark source={src.ev9} />
          <CitationMark source={src.ev2} />
        </p>
      </Specimen>

      <Specimen title="Stat" note="tabular numerals; tones; loading; empty">
        <StatGroup>
          <Stat label="Rate" value="$1,800" tone="accent" />
          <Stat label="Days to pay" value="97" unit="days" tone="danger" qualifier={{ icon: "clock", label: "late" }} />
          <Stat label="Path strength" value="0.44" size="md" hint="2 hops" />
          <Stat label="Answers" loading />
          <Stat label="Contact" emptyText="Not yet" />
          <Stat label="Would work again" value="2/3" tone="success" size="md" />
        </StatGroup>
      </Specimen>

      <Specimen title="LiveIndicator" note="SSE connection states">
        <div className="flex flex-wrap gap-6">
          <LiveIndicator state="live" />
          <LiveIndicator state="connecting" />
          <LiveIndicator state="offline" />
          <LiveIndicator state="replay" />
        </div>
      </Specimen>

      <Specimen title="Feed and AnswerCard" note="fresh, normal, stalled, loading; late only past stated net-N (else 75 d)">
        <Feed label="Sample feed">
          <FeedItem name="Sam Okafor" seed="sam" action="answered via Judge A" time="now" fresh>
            <AnswerCard answerId="ans_7" rate="$1,800" daysToPay={60} daysToPayLabel="46-75 days (net-60)" contact="Dana" again="yes" author="Sam Okafor" />
          </FeedItem>
          <FeedItem name="Judge A" action="forwarded your ask" time="40s" status="forwarded" />
          <FeedItem name="Noor Haddad" seed="noor" action="did not reply in 45 s" time="1m" status="stalled" />
          <FeedItemSkeleton />
        </Feed>
        <AnswerCard answerId="ans_9" loading className="mt-3" />
        <AnswerCard answerId="ans_3" rate="$1,200" daysToPay={97} contact="Glow Agency" again="no" redFlags="paid late" className="mt-3" />
      </Specimen>

      <Specimen title="BriefItem and FlagRow" note="kinds, citations, loading">
        <ol className="flex flex-col gap-1">
          <BriefItem kind="ask_for" citations={[src.a1]} animate={false}>
            Ask for $1,800 per reel.
          </BriefItem>
          <BriefItem kind="red_flag" citations={[src.a2]} animate={false}>
            Agency invoices have run 97 days.
          </BriefItem>
          <BriefItemSkeleton />
        </ol>
        <ul className="mt-3 flex flex-col gap-2">
          <FlagRow claim="Pay a $49 fee to secure the slot" status="contradicted" reason="Pay-to-play pattern." citations={[src.ev9]} animate={false} />
          <FlagRow claim="Brand owns the content forever" status="unverified" animate={false} />
        </ul>
      </Specimen>

      <Specimen title="AI strip" note="one line, never wraps (short labels below 1400 px). Each step is a popover: tap or click toggles, keyboard focus opens, mouse hover previews, Esc or a tap outside closes">
        <AiStrip steps={SAMPLE_AI_STEPS} />
        <div className="mt-3">
          <AiStrip steps={[]} />
        </div>
      </Specimen>

      <Specimen title="The close: compact brief + compact claims" note="Desktop board once the offer check runs: talking points one line each (36 px) above the claims (40 px), worst first; a contradicted claim leads with a topic tag and its reason (Sender · …); tap any line for the full text. Removed lines live in the AI strip (Dropped 1 line with no source)">
        <div className="mb-3">
          <BriefList brief={SAMPLE_BRIEF} density="compact" animate={false} />
        </div>
        <ul className="mb-3 flex flex-col gap-0.5" aria-label="Talking points (compact specimen)">
          <BriefItem kind="ask_for" density="compact" animate={false} citations={[src.a1, src.ev4]}>
            Ask for $1,800; Lumen paid that on a recent invoice for 1 reel + 3 stories.
          </BriefItem>
          <BriefItem kind="avoid" density="compact" animate={false} citations={[src.a2]}>
            Go direct to Lumen, not Glow Agency: the agency paid 97 days late.
          </BriefItem>
          <BriefItem kind="contact" density="compact" animate={false} citations={[src.a1]}>
            Ask for Dana in brand partnerships.
          </BriefItem>
        </ul>
        <ul className="flex flex-col gap-0.5">
          {sortClaims([
            { claim: "Usage rights limited to 30 days", status: "consistent" as const, reason: "Matches the 2 reels Sam invoiced.", citations: [src.ev4] },
            { claim: "Sender is Lumen's official partner, writing from lumen-skincare-partners.example", status: "contradicted" as const, reason: "Lumen's real site is lumenskincare.example; the sender's domain is 9 days old.", citations: [src.ev9] },
            { claim: "Pays $2,500 for one reel", status: "unverified" as const, reason: "Insiders reported $1,800.", citations: [src.a1] },
            { claim: "A $149 starter-kit fee is required upfront", status: "contradicted" as const, reason: "Lumen never charges creators; paying first is a known scam pattern.", citations: [src.a1, src.a2] },
            { claim: "Offer expires in 24 hours", status: "unverified" as const, reason: "Pressure tactic; no evidence either way." },
            { claim: "Paid net-15", status: "contradicted" as const, reason: "Insiders were paid in 58 and 97 days.", citations: [src.a2] },
          ]).map((f, i) => (
            <FlagRow key={i} index={i} density="compact" animate={false} {...f} />
          ))}
        </ul>
      </Specimen>

      <Specimen title="QuestionOption" note="one tap, 56px rows, native radios">
        <QuestionGroup legend="What did they pay per reel?" step="Question 1 of 5">
          <QuestionOption name={`rate-${ns}`} value="lt1k" label="Under $1,000" />
          <QuestionOption name={`rate-${ns}`} value="1-2k" label="$1,000 to $2,000" hint="Most creators your size" defaultChecked />
          <QuestionOption name={`rate-${ns}`} value="gt2k" label="Over $2,000" />
          <QuestionOption name={`rate-${ns}`} value="na" label="Prefer not to say" disabled />
          <QuestionOption name={`rate-${ns}`} value="long" label="partnerships.longteamname@brightline-example.test" hint="A long unbroken label wraps" />
        </QuestionGroup>
        <QuestionGroup className="mt-6" legend="Any red flags?" description="Pick all that apply." error="Pick at least one, or None.">
          <QuestionOption multiple name={`flags-${ns}`} value="late" label="Paid late" />
          <QuestionOption multiple name={`flags-${ns}`} value="none" label="None" />
        </QuestionGroup>
      </Specimen>

      <Specimen title="Long names" note="40 chars + emoji, 38 chars unbroken: truncate + title, never scroll">
        <div className="flex flex-col gap-5">
          <PathTrail hops={hopsLong} status="forwarded" orientation="horizontal" animate={false} caption="horizontal" />
          <PathTrail hops={hopsLong} status="stalled" orientation="vertical" animate={false} caption="vertical" />
          <Feed label="Long-name feed">
            <FeedItem name={LONG_SPACED} seed="long-a" action="answered via Judge A" time="now">
              <AnswerCard answerId="ans_12" rate="$1,800" daysToPay={60} contact={LONG_UNBROKEN} again="yes" author={LONG_SPACED} via="Judge A" />
            </FeedItem>
            <FeedItem name={LONG_UNBROKEN} seed="long-b" action="did not reply in 45 s" time="12m" status="stalled" />
          </Feed>
          <div className="flex max-w-[14rem] flex-col gap-2">
            <TieBadge type="shared_buyers" weight={0.61} size="md" />
            <Chip icon="users" trailing="3">{LONG_UNBROKEN}</Chip>
          </div>
        </div>
      </Specimen>

      <Specimen title="TextField, TextArea, Select" note="48px controls (lg 56px); label, hint, error, counter">
        <div className="flex flex-col gap-5">
          <TextField id={`${ns}-brand`} label="Which brand do you want to reach?" placeholder="e.g. Lumen Skincare" hint="A brand or an agency. Name or website." size="lg" />
          <TextField id={`${ns}-goal`} label="Your goal" defaultValue="Paid reel, net-30" maxLength={40} showCount optional />
          <TextField id={`${ns}-err`} label="Admin secret" type="password" defaultValue="nope" error="That secret didn't work." />
          <TextField id={`${ns}-dis`} label="Disabled" defaultValue="Read only for now" disabled />
          <TextArea
            id={`${ns}-note`}
            label="Anything else?"
            optional
            defaultValue="Ask for Dana, not the agency. Invoice the brand directly."
            maxLength={60}
            showCount="near"
            hint="Shown to the creator, not the brand."
          />
          <TextArea id={`${ns}-offer`} label="Paste the offer you got" placeholder="Paste the email or DM here" error="Paste at least one sentence." />
          <Select
            id={`${ns}-speed`}
            label="Replay speed"
            defaultValue="2"
            options={[1, 2, 4, 8].map((n) => ({ value: String(n), label: `${n}×` }))}
            wrapperClassName="max-w-40"
          />
          <Select id={`${ns}-pick`} label="Tie type" placeholder="Pick one" defaultValue="" options={tieTypes.map((t) => ({ value: t, label: t.replace("_", " ") }))} error="Pick a tie type." />
        </div>
      </Specimen>

      <Specimen title="Disclosure" note="native details; 48px summary; chevron turns">
        <div className="flex flex-col gap-3">
          <Disclosure summary="See the message they get">
            <p className="text-caption text-ink-muted">Hi Sam, a creator I trust is about to work with Lumen Skincare.</p>
          </Disclosure>
          <Disclosure summary="Open by default" defaultOpen>
            <p className="text-caption text-ink-muted">Content sits under a hairline.</p>
          </Disclosure>
        </div>
      </Specimen>

      <Specimen title="Skeleton" note="loading placeholders (shimmer off with reduced motion)">
        <div className="flex items-center gap-3">
          <Skeleton shape="circle" width={44} height={44} />
          <SkeletonText lines={2} className="flex-1" />
        </div>
        <Skeleton className="mt-3" height={96} />
        <div className="mt-3 flex gap-2">
          <Skeleton shape="pill" width={96} height={32} />
          <Skeleton shape="pill" width={120} height={32} />
        </div>
      </Specimen>

      <Specimen title="EmptyState" note="say what will appear and how">
        <EmptyState
          icon="users"
          title="No insiders yet"
          description="We look for email threads, invoices and paid posts that mention the brand."
          action={<Button variant="secondary" iconStart="refresh">Search again</Button>}
        />
        <EmptyState size="sm" className="mt-3" icon="inbox" title="Answers will land here" description="Usually within a minute of the forward." />
      </Specimen>

      <Specimen title="ErrorState" note="block and inline">
        <ErrorState
          title="Lost the live connection"
          description="The board keeps what it has. New answers will appear once it reconnects."
          action={<Button variant="secondary" iconStart="refresh">Reconnect</Button>}
          icon="wifiOff"
          code="sse_disconnected"
        />
        <ErrorState className="mt-3" layout="inline" title="Could not send your answer" description="Check your signal and try again." action={<Button size="md" variant="secondary">Retry</Button>} />
      </Specimen>

      <Specimen title="Toast" note="tones; dismissible">
        <div className="flex flex-col gap-2">
          <Toast tone="success" title="Answer received" description="Sam Okafor answered via Judge A." />
          <Toast tone="accent" title="Rerouted" description="Noor did not reply. Asking Maya through Kai." />
          <Toast tone="danger" title="Could not forward" description="The link expired." action={<Button size="sm" variant="secondary">Get a new link</Button>} />
          <DismissibleToast tone="info" title="Forwarded" description="Judge A passed your ask to Sam." />
        </div>
      </Specimen>

      <Specimen title="Icons" note="one set, 24px grid, 2px stroke">
        <div className="grid grid-cols-6 gap-3 text-ink-muted sm:grid-cols-9">
          {iconNames.map((n) => (
            <span key={n} title={n} className="flex aspect-square items-center justify-center plate rounded-md">
              <Icon name={n} size={22} label={n} />
            </span>
          ))}
        </div>
      </Specimen>
    </div>
  );
}

/* ---------- Mobile composition (/f and /a) ---------- */

function PhoneFrame({ theme, label }: { theme: ThemeName; label: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption font-medium text-ink-subtle">{label}</p>
      <Theme
        theme={theme}
        className="field w-full max-w-[375px] overflow-hidden rounded-[36px] shadow-3"
      >
        <div className="flex flex-col gap-5 px-4 pb-6 pt-5">
          <div className="flex items-center justify-between">
            <span className="text-caption font-semibold text-ink-subtle">{BRAND.name}</span>
            <span className="tabular text-micro text-ink-subtle">1 of 2</span>
          </div>
          <div>
            <h3 className="font-serif text-display text-ink text-balance">Can you pass this to Sam?</h3>
            <p className="mt-2 text-body text-ink-muted text-pretty">
              Ava is asking about a Lumen Skincare deal. Sam worked with them. One tap forwards it; Sam answers in under a minute.
            </p>
          </div>
          <Card tone="sunken" padding="sm">
            <PathTrail hops={hopsLive} status="forwarded" orientation="vertical" showStatus={false} />
          </Card>
          <div className="flex flex-col gap-2">
            <Button size="tap" iconEnd="forwarded">Forward to Sam</Button>
            <Button size="tap" variant="ghost">Not now</Button>
          </div>
          <QuestionGroup legend="How fast did they pay?" step="Question 2 of 5">
            <QuestionOption name={`days-${theme}`} value="30" label="Within 30 days" />
            <QuestionOption name={`days-${theme}`} value="60" label="31 to 60 days" defaultChecked />
            <QuestionOption name={`days-${theme}`} value="90" label="More than 60 days" />
          </QuestionGroup>
          <Button size="tap" loading loadingLabel="Sending answer">Send</Button>
          <ErrorState layout="inline" title="Not sent" description="No signal. We kept your answer." action={<Button size="md" variant="secondary">Retry</Button>} />
          <Toast tone="success" title="Thanks, Sam" description="Ava gets your answer now. Nothing else to do." />
        </div>
      </Theme>
    </div>
  );
}

/* ---------- Tokens ---------- */

const typeClass = {
  hero: "text-hero",
  display: "text-display",
  title: "text-title",
  lead: "text-lead",
  body: "text-body",
  caption: "text-caption",
  micro: "text-micro",
} as const;

function TokenSheet() {
  const groups: Array<[string, Array<[string, string]>]> = [
    ["Surface and ink", [["bg", "--bg"], ["surface", "--surface"], ["raised", "--raised"], ["sunken", "--sunken"], ["line", "--line"], ["line-strong", "--line-strong"], ["ink", "--ink"], ["ink-muted", "--ink-muted"], ["ink-subtle", "--ink-subtle"]]],
    ["Live accent", [["accent", "--accent"], ["accent-text", "--accent-text"], ["accent-soft", "--accent-soft"], ["focus", "--focus"]]],
    ["Route status", routeStatuses.map((s) => [s, `--route-${s}`])],
    ["Claim status", claimStatuses.map((s) => [s, `--claim-${s}`])],
    ["Evidence type", evidenceTypes.map((s) => [s, `--evidence-${s}`])],
    ["Tie type", tieTypes.map((s) => [s.replace("_", " "), `--tie-${s.replace("_", "-")}`])],
  ];
  return (
    <div className="grid grid-cols-1 gap-8 md:grid-cols-2 xl:grid-cols-3">
      {groups.map(([title, items]) => (
        <Specimen key={title} title={title}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {items.map(([n, v]) => (
              <Swatch key={v} name={n} cssVar={v} />
            ))}
          </div>
        </Specimen>
      ))}
      <Specimen title="Type scale" note="board floor 18px, mobile floor 16px" className="md:col-span-2 xl:col-span-2">
        <div className="flex flex-col gap-2">
          {(["hero", "display", "title", "lead", "body", "caption", "micro"] as const).map((t) => (
            <div key={t} className="flex items-baseline gap-4">
              <span className="w-20 shrink-0 font-mono text-micro text-ink-subtle">{t}</span>
              <span className={cn(typeClass[t], "min-w-0 truncate font-semibold text-ink")}>Paid $1,800, net-60</span>
            </div>
          ))}
          <div className="flex items-baseline gap-4">
            <span className="w-20 shrink-0 font-mono text-micro text-ink-subtle">serif</span>
            <span className="min-w-0 truncate font-serif text-display text-ink">&ldquo;Ask for Dana.&rdquo;</span>
          </div>
          <div className="flex items-baseline gap-4">
            <span className="w-20 shrink-0 font-mono text-micro text-ink-subtle">mono</span>
            <span className="min-w-0 truncate font-mono text-body text-ink-muted">ans_7 · ev_14</span>
          </div>
        </div>
      </Specimen>
      <Specimen title="Motion" note="ms; reduced motion keeps colour, drops travel">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-caption">
          {Object.entries(motion.duration).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-muted">{k}</dt>
              <dd className="tabular text-right font-mono text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      </Specimen>
    </div>
  );
}

/* ---------- Page ---------- */

/**
 * 404 in production unless ENABLE_DEV_UI=true. The check runs during
 * prerendering on purpose: with Cache Components a request-time notFound()
 * (after connection()) streams the not-found UI with status 200, whereas a
 * prerender-time one is a real 404 and the style guide is never built into
 * the output. So ENABLE_DEV_UI must be set when running `next build`.
 * `next dev` (ui-reviewer) is always enabled.
 */
export default function StyleGuidePage() {
  if (!devUiEnabled()) notFound();
  return <StyleGuide />;
}

function StyleGuide() {
  return (
    <Theme theme="board" root>
      <div className="mx-auto flex max-w-[1760px] flex-col gap-16 px-4 py-10 sm:px-8 lg:px-12">
        <header className="flex flex-col gap-4">
          <p className="text-caption font-medium text-ink-subtle">{BRAND.name} · Design system</p>
          <h1 className="max-w-[22ch] text-hero font-semibold tracking-[-0.035em] text-ink text-balance">Glass over a quiet field.</h1>
          <p className="max-w-[60ch] text-lead text-ink-muted text-pretty">
            The map sits on the field. One glass sheet holds what you read. Ember means live and nothing else; status is always icon
            plus word plus colour.
          </p>
          <nav aria-label="Sections" className="flex flex-wrap gap-2">
            {[
              ["#board", "Board"],
              ["#materials", "Materials"],
              ["#primitives", "Primitives"],
              ["#mobile", "Mobile"],
              ["#light", "Light matrix"],
              ["#tokens", "Tokens"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="plate inline-flex h-11 items-center rounded-full px-4 text-caption font-semibold text-ink-muted hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
        </header>

        <section id="board" aria-labelledby="board-h" className="flex flex-col gap-6 scroll-mt-6">
          <SectionHeader id="board-h" eyebrow="Board theme · projector" title="The live board" description="Demo moments 1:00 to 4:00: paths, arrival, stall and reroute, cited brief, red flags." size="md" />
          <BoardShowcase />
        </section>

        <section id="materials" aria-labelledby="materials-h" className="flex flex-col gap-6 scroll-mt-6">
          <SectionHeader id="materials-h" eyebrow="Board theme" title="Materials" description="Field, glass, plate. No borders: edges are light." size="md" />
          <MaterialsShowcase />
          <Theme theme="light" className="field rounded-xl p-6 sm:p-8">
            <SectionHeader eyebrow="Light theme" title="Materials" size="sm" className="mb-6" />
            <MaterialsShowcase />
          </Theme>
        </section>

        <section id="primitives" aria-labelledby="prim-h" className="flex flex-col gap-6 scroll-mt-6">
          <SectionHeader id="prim-h" eyebrow="Board theme" title="Primitives and states" size="md" />
          <PrimitiveMatrix ns="board" />
        </section>

        <section id="mobile" aria-labelledby="mobile-h" className="flex flex-col gap-6 scroll-mt-6">
          <SectionHeader id="mobile-h" eyebrow="Mobile theme · 375 px" title="Forward and answer pages" description="Light by default, dark follows the phone. One focal action in the thumb zone." size="md" />
          <div className="grid justify-items-center gap-10 md:grid-cols-2 md:justify-items-start">
            <PhoneFrame theme="light" label="Light" />
            <PhoneFrame theme="dark" label="Dark" />
          </div>
        </section>

        <section id="light" aria-labelledby="light-h" className="scroll-mt-6">
          <Theme theme="light" className="field -mx-4 rounded-none px-4 py-10 sm:-mx-8 sm:rounded-xl sm:px-8 lg:-mx-12 lg:px-12">
            <SectionHeader id="light-h" eyebrow="Light theme" title="Primitives and states" size="md" className="mb-6" />
            <PrimitiveMatrix ns="light" />
          </Theme>
        </section>

        <section id="tokens" aria-labelledby="tokens-h" className="flex flex-col gap-6 scroll-mt-6">
          <SectionHeader id="tokens-h" eyebrow="Board theme" title="Tokens" size="md" />
          <TokenSheet />
          <Theme theme="light" className="rounded-xl p-6">
            <SectionHeader eyebrow="Light theme" title="Tokens" size="sm" className="mb-6" />
            <TokenSheet />
          </Theme>
        </section>
      </div>
    </Theme>
  );
}
