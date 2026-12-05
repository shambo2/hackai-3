# Design system

Owner: ui-designer. Tokens live in `src/app/globals.css`, primitives in `src/components/ui/` (import from `@/components/ui`), the canvas mirror in `src/components/ui/tokens.ts`. The living style guide is **`/dev/ui`**. The product name comes from `BRAND` in `src/config/brand.ts`; never type it.

## Concept

**One warm line through a dark room.** The board is quiet graphite, like a city map at night. The only warm colour is ember, and it means one thing: *live*. The warm path lights up in ember, the answer that just arrived glows in ember for 1.2 s, and the one-tap button on a judge's phone is ember. Everything else (status, evidence, tie type) uses six muted hues of equal lightness, always with an icon and a word.

Three principles:

1. **One focal point per screen.** Ember marks it. If two things are ember, one of them is wrong.
2. **Status is shape + word + colour.** Stalled is dashed and says "Stalled"; contradicted has an X and says "Contradicted". The projector can wash out colour; the words survive.
3. **Read from the back row.** 18 px floor on the board, tabular numbers, high-contrast ink. The key number on each panel ($1,800, 60 days) is the largest text in it.

The voice of the brief is editorial: talking-point openers and quoted answers use a serif (Instrument Serif), so a cited quote reads like a quote, not like UI.

## References

What I took from each, and why. Patterns and principles only; no branding or assets copied.

| Source | Adopted |
| --- | --- |
| [Linear: How we redesigned the Linear UI](https://linear.app/now/how-we-redesigned-the-linear-ui) | Build themes from a few inputs (base, accent, contrast) and derive surface elevations as small lightness steps rather than shadows on dark. Our dark scale is bg → surface → raised in ~3-4% lightness steps. |
| [Stripe: Designing accessible color systems](https://stripe.com/blog/accessible-color-systems) | Pick categorical hues at matched perceptual lightness so no status looks louder than another, and check contrast per hue. Our six `--cat-*` hues all land between 7:1 and 11:1 on the board and 4.9-6.3:1 on light. |
| [Matthew Ström: Generating color palettes](https://matthewstrom.com/writing/generating-color-palettes/) | Treat contrast as a token property you test, not eyeball. `tokens.test.ts` asserts every text colour against every surface. |
| [Vercel Geist](https://vercel.com/geist) | Geist Sans/Mono as a neutral, highly legible UI face with tabular figures; mono for IDs (citations). |
| [W3C: Understanding 2.5.8 Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) | 24 px is the AA floor; we exceed it (44 px everywhere on mobile, 56 px for one-tap) and give small inline targets (citation marks, sm buttons) an invisible hit-area overlay. |
| [W3C: What's new in WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) | Focus must not be obscured: a 3 px focus ring with offset, never removed. |
| [Apple: UI design tips](https://developer.apple.com/design/tips) | 44 × 44 pt minimum control size on phones; one primary action per screen, at the bottom where the thumb is. |
| [Material Design motion (easing and duration)](https://m1.material.io/motion/duration-easing.html) and M3 emphasized curves | Enter with an emphasized decelerate curve `(0.05, 0.7, 0.1, 1)`, exit with accelerate `(0.3, 0, 0.8, 0.15)`; short durations for small elements, longer for travel across the screen. |
| [Ten simple rules for network visualization (PLOS, 2019)](https://visdesignlab.tugraz.at/papers/2019_plos_10-rules-network-vis.pdf) | Labels are a first-class design element, dense graphs need de-emphasis of context, and edge attributes are shown on demand. Hence: only path nodes are labelled by default, context fades to 22 %. |
| [EuroVis 2023: edge details in focus+context](https://diglib.eg.org/bitstream/handle/10.1111/cgf14831/v42i3pp297-309_cgf14831.pdf) | Show edge detail (tie type, weight) only on the focused path, as badges, rather than colouring every edge. |
| [UF/IFAS: projected presentation guidelines](https://edis.ifas.ufl.edu/publication/WC104) and [UW DO-IT](https://www.washington.edu/doit/node/4406) | Light text on dark reads best in a dim room; 20 pt+ for projected text; rehearse in the room. Board body is 20-22 px, floor 18 px. |
| [Beautiful.ai: presentation font size](https://www.beautiful.ai/blog/what-font-size-is-best-for-presentations) | Below ~18 pt becomes hard to read on projectors; key messages 36 pt+. Board `display` is 48-56 px. |

## Themes

Set with `<Theme theme="…" root>` around each page (it paints `bg` and fills the viewport).

| Theme | Used on | Notes |
| --- | --- | --- |
| `board` | `/check/[id]`, `/brief/[id]`, `/admin` | Always dark. Deeper background, projector type scale. |
| `auto` | `/`, `/f/[token]`, `/a/[token]`, `/join` | Light by default; dark when the phone is in dark mode. |
| `light`, `dark` | Forced variants (style guide, screenshots) | |

## Colour tokens

Tailwind classes are `bg-*`, `text-*`, `border-*` with the names below (e.g. `bg-surface`, `text-ink-muted`, `text-route-stalled`). CSS variables are the same names with `--` (e.g. `var(--route-stalled)`).

### Surfaces and ink

| Token | Board | Dark | Light | Use |
| --- | --- | --- | --- | --- |
| `bg` | `#090b0f` | `#0e1014` | `#f6f5f2` | Page |
| `surface` | `#10131a` | `#161920` | `#ffffff` | Cards, panels |
| `raised` | `#171b23` | `#1e222a` | `#ffffff` | Nested cards, popovers |
| `sunken` | `#06080b` | `#0b0d10` | `#eeece7` | Wells, inputs |
| `line` | `#232833` | `#262b34` | `#e2dfd8` | Hairlines (decorative) |
| `line-strong` | `#5a6475` | `#5a6475` | `#80868f` | Control borders, graph node strokes (≥ 3:1) |
| `ink` | `#f2f4f7` | `#f2f4f7` | `#15171c` | Primary text |
| `ink-muted` | `#b3bbc8` | `#b3bbc8` | `#4f5663` | Secondary text |
| `ink-subtle` | `#8c95a5` | `#9098a7` | `#5f6673` | Meta, labels (still ≥ 4.5:1) |
| `accent` | `#ff8f45` | `#ff8f45` | `#f07a2a` | **Live / warm path only.** Fill with `accent-ink` text |
| `accent-ink` | `#1a0d04` | | | Text on accent fill (6.8-8.4:1) |
| `accent-text` | `#ff8f45` | | `#a8460b` | Accent as text on light |
| `accent-soft` | ember 14-16 % | | | Selected rows, arrival glow |
| `focus` | `#7db4ff` | | `#1d5fc2` | Focus ring |

### Categorical hues (base for all semantic colours)

| `--cat-*` | Board/dark | Light |
| --- | --- | --- |
| blue | `#7db4ff` | `#1d5fc2` |
| jade | `#4fd69c` | `#0b7a4e` |
| pink | `#f29bd4` | `#a63a7f` |
| lilac | `#b9a3ff` | `#6448cc` |
| sand | `#e6c46b` | `#8a6410` |
| cyan | `#5ed3de` | `#0a7480` |
| red | `#ff7b72` | `#c0302e` |
| neutral | `#a3acbb` | `#5a6372` |
| stalled | `#8c93a0` | `#656b76` |

### Semantic mappings

| Group | Token → hue | Icon | Shape cue |
| --- | --- | --- | --- |
| Route `pending` | `route-pending` → neutral | dashed circle | path drawn in ember, thin |
| Route `forwarded` | `route-forwarded` → blue | arrow | path ember, thick, glow, pill pulses |
| Route `answered` | `route-answered` → jade | check-circle | path solid jade |
| Route `stalled` | `route-stalled` → stalled grey | pause | **dashed** path + dashed pill, desaturated |
| Route `rerouted` | `route-rerouted` → cyan | detour arrow | dotted path at 50-60 % opacity (the replaced route) |
| Claim `consistent` | `claim-consistent` → jade | check | left bar |
| Claim `contradicted` | `claim-contradicted` → red | X | left bar + red-tinted row |
| Claim `unverified` | `claim-unverified` → neutral | ? | left bar |
| Evidence `email` / `invoice` / `post` / `answer` | blue / jade / pink / lilac | mail / receipt / post / speech | label always printed |
| Tie `shared_buyers` / `email` / `community` / `contact` / `met` | jade / blue / pink / lilac / sand | users / mail / radio / link / spark | outline badge with label |
| Feedback `success` / `danger` / `info` | jade / red / blue | | |

Colours repeat across groups on purpose (invoice and answered are both jade: money arrived). They never meet in one component without an icon and a label.

**Contrast (tested in `src/components/ui/tokens.test.ts`):** every text colour ≥ 4.5:1 on `bg`, `surface` and `raised` in board and light; `line-strong` and stalled strokes ≥ 3:1 on the board background; accent fill text 6.8:1+.

## Type

Fonts via `next/font/google` (self-hosted at build; no network at demo time): **Geist** (`font-sans`, UI), **Geist Mono** (`font-mono`, IDs and citations), **Instrument Serif** (`font-serif`, brief opener, quoted answers, mobile page headline, display only, never below `lead`).

| Class | Board (≥1680 px) | Board (1280-1679 px) | Mobile | Use |
| --- | --- | --- | --- | --- |
| `text-hero` | 88 | 72 | 44 | One per page at most |
| `text-display` | 56 | 48 | 34 | Board headline, mobile question headline (serif) |
| `text-title` | 38 | 32 | 26 | Panel key numbers, question legend |
| `text-lead` | 28 | 24 | 20 | Panel titles, quotes |
| `text-body` | 22 | 20 | 17 | Default |
| `text-caption` | 20 | 18 | 16 | Secondary text, chips |
| `text-micro` | 18 | 18 | 14 | Uppercase eyebrows and IDs only, never sentences |

- Add `tabular` to any number that updates (rates, days, strengths, timers). `Stat`, `AnswerCard` and pills already do.
- Eyebrows: `text-micro font-semibold uppercase tracking-[0.12em] text-ink-subtle`.
- Use `text-balance` on headings and `text-pretty` on paragraphs.

## Spacing, radius, elevation

- **Spacing:** Tailwind 4 px grid. Board panels `p-5`, gaps `gap-6`; page gutters `px-12` at 1920, `px-8` at 1280, `px-4` on phones. Mobile vertical rhythm `gap-5`.
- **Radius:** `rounded-xs` 4 (citation marks), `rounded-sm` 6 (chips), `rounded-md` 10 (inputs, small cards), `rounded-lg` 14 (cards, panels, tap buttons), `rounded-xl` 20, `rounded-full` (pills, avatars).
- **Elevation:** on dark, elevation is a lighter surface (`surface` → `raised`) plus a hairline; shadows are only for floating layers. `shadow-1` resting cards, `shadow-2` raised/focal, `shadow-3` popovers and toasts.
- **Focal card:** `Card tone="focus"` (ember hairline). One per screen.

## Motion

All durations are CSS variables (`--dur-*`) and exported in `motion` from `@/components/ui` for canvas code; `ease(motion.bezier.enter, t)` evaluates the curves for canvas tweens.

| Moment | Class / token | Spec |
| --- | --- | --- |
| Path lights up | `motion-grow` (HTML), `motion-draw` (SVG with `pathLength="100"`), canvas: `--dur-path` | 600 ms per hop, `ease-draw (0.65,0,0.35,1)`; each hop starts 60 % into the previous (`--i`). Ember with 14 px glow. |
| Answer arrives | `motion-arrive` (FeedItem/AnswerCard `fresh`) | Slide up 14 px + fade, 420 ms `ease-enter`; then ember tint + 3 px ember left bar fade out over 1200 ms. Avatar gets the live ring. |
| Route stalls | `motion-stall` | 400 ms to 15 % saturation, 72 % opacity; path turns dashed grey, pill turns dashed "Stalled". |
| Reroute | — | Stalled path stays dashed, then after `--dur-reroute-delay` (250 ms) the new path draws in ember (`motion-grow`). The old route's pill becomes "Rerouted" (cyan, dotted, 60 % opacity). |
| Brief line appears | `motion-stagger` + `style={{"--i": n}}` | 420 ms fade-up 8 px, `ease-enter`, 90 ms stagger. BriefItem and FlagRow do this by default. |
| Live dot | `motion-pulse` | 1.8 s ring pulse in currentColor. Only the in-flight route and the connection indicator. |
| Toast / popover in | `motion-toast` | 280 ms, `ease-enter`. |

Tokens: `--dur-instant 120`, `--dur-fast 180`, `--dur-base 280`, `--dur-slow 420`, `--dur-path 600`, `--dur-arrive 1200`, `--dur-stall 400`, `--dur-reroute-delay 250`, `--stagger 90` (ms). Easings: `ease-standard (0.2,0,0,1)`, `ease-enter (0.05,0.7,0.1,1)`, `ease-exit (0.3,0,0.8,0.15)`, `ease-draw (0.65,0,0.35,1)`.

**`prefers-reduced-motion: reduce`:** no travel, no loops. Paths appear fully drawn, list items appear without stagger, pulses and shimmer stop. The arrival highlight still fades (colour, not motion) so the new answer is findable. Stall still changes colour and dash. In canvas code, check `prefersReducedMotion()` and skip tweens and particles.

## Graph view (react-force-graph-2d)

Import `graph`, `routeStatusColor`, `tieColor`, `motion`, `ease` from `@/components/ui`.

- **Canvas:** `backgroundColor={graph.background}`. Fill the map panel; no border inside it.
- **Nodes** (`nodeCanvasObject`): circle with `graph.node.fill`, 1.5 px `line-strong` stroke. Radius: context 5, person on a path 7, insider 10, requester 12 (`graph.node.radius`). Requester filled `ink`. Insiders get a 2.5 px ember ring. Optional: initials inside insider/requester nodes at 11 px bold.
- **Labels:** only for requester, mutuals and insiders on a drawn path, plus the hovered node. 18 px Geist semibold **in screen pixels** (`font = 600 ${18 / globalScale}px …`), `ink`, with a 4 px `bg` halo (`strokeText` first) so labels read over edges. Context labels only when zoom ≥ 1.6.
- **Edges:** context edges `#2a303b`, 1 px. Path edges by route status: pending/forwarded ember 4 px with a 12 px `shadowBlur` glow; answered jade 4 px; stalled grey 2.5 px `linkLineDash={[8,8]}`; rerouted cyan 2 px dotted at 50 % alpha. Tie type is **not** encoded in edge colour; show it as a `TieBadge` in the route list or a hover tooltip.
- **Focus + context:** when a path is highlighted, everything not on a path drops to alpha 0.22 (`graph.focus.dimAlpha`).
- **Light-up:** animate a 0→1 progress per path over `motion.duration.path` per hop with `ease(motion.bezier.draw, t)`; draw the partial segment. `linkDirectionalParticles` (2 particles, 4 px, ember, speed 0.012) only on the in-flight (forwarded) route.
- **Stall → reroute:** on `stalled`, tween the path colour to grey and switch to dash over 400 ms; wait 250 ms; draw the new path.
- **Performance:** ~40 nodes and ~120 links is light. Set `cooldownTicks={80}` and freeze the layout after first settle (`d3AlphaMin`) so the map does not drift during the demo; call `zoomToFit(400, 80)` once. Avoid `shadowBlur` on more than the 3 path edges.

## Primitives (`@/components/ui`)

Server-component safe unless marked *client*.

| Primitive | Key props | States |
| --- | --- | --- |
| `Theme` | `theme: board/auto/light/dark`, `root` | |
| `Button`, `buttonClasses()` | `variant: primary/secondary/ghost/danger`, `size: sm/md/lg/tap`, `loading`, `loadingLabel`, `iconStart`, `iconEnd`, `fullWidth` | hover, active, focus, disabled, loading. `tap` = 56 px full-width one-tap. Use `buttonClasses()` on `next/link`. |
| `Card` | `tone: default/raised/sunken/focus`, `padding`, `as` | |
| `Panel` | `title`, `eyebrow`, `aside`, `headingId` | (compose Skeleton/Empty/Error inside) |
| `SectionHeader` | `title`, `eyebrow`, `description`, `aside`, `level`, `size` | |
| `Chip` | `color` (a CSS var), `icon`, `size`, `variant: tint/outline` | |
| `EvidenceChip` | `type`, `ageDays`, `score 0..1`, `detail`, `evidenceId`, `size` | strength meter (4 bars) |
| `TieBadge` | `type`, `weight`, `size` | |
| `StatusPill` | `status` (route) or `kind="claim"` + `status`, `size`, `label`, `live` | all 5 route + 3 claim states |
| `Avatar` | `name`, `seed`, `size: sm/md/lg/xl`, `ring: none/live/you`, `decorative` | deterministic hue from FNV hash |
| `CitationMark` *client* | `source: {id, kind, author?, excerpt?, when?, href?}`, `index` | hover/focus/tap opens, Escape/outside closes, stays in viewport |
| `PathTrail` | `hops[] {id,name,role,tie,tieWeight}`, `status`, `orientation: responsive/horizontal/vertical`, `animate`, `caption` | all 5 route states |
| `Feed`, `FeedItem`, `FeedItemSkeleton` | `name`, `action`, `time`, `status`, `fresh`, `children` | fresh, stalled, loading |
| `AnswerCard` | `answerId`, `id?`, `rate`, `daysToPay`, `contact`, `again`, `redFlags`, `note`, `author`, `via`, `fresh`, `loading` | late pay (> 45 d) turns red |
| `BriefItem`, `BriefItemSkeleton` | `kind`, `citations[]` (required, F9), `index`, `animate` | |
| `FlagRow` | `claim`, `status`, `reason`, `citations`, `index` | |
| `QuestionOption`, `QuestionGroup` | native radio/checkbox props + `label`, `hint`, `multiple`; group `legend`, `step`, `error` | checked, focus, disabled, error |
| `Stat`, `StatGroup` | `label`, `value`, `unit`, `hint`, `tone`, `size`, `loading`, `emptyText` | |
| `Skeleton`, `SkeletonText` | `shape`, `width`, `height`, `lines` | |
| `EmptyState` | `title`, `description`, `icon`, `action`, `size` | |
| `ErrorState` | `title`, `description`, `action`, `code`, `layout: block/inline` | `role="alert"` |
| `Toast`, `ToastViewport`, `LiveRegion` | tone, title, description, action, `onDismiss` (client callers); viewport `placement: bottom/top-right` | |
| `LiveIndicator` | `state: live/connecting/offline/replay`, `label` | |
| `Icon` | `name` (see `iconNames`), `size`, `label` | one set, 24 px grid, 2 px stroke |

## Page layouts

### Board `/check/[id]` at 1920 × 1080 (projector)

```
┌──────────────────────────────────────────────────────────────────────────────┐ px-12
│ CHECK · LUMEN SKINCARE · PAID REEL DEAL                        ● LIVE  [Replay]│
│ 3 insiders, 3 warm paths                       (text-display)                  │
├──────────────────────────────────────────────┬───────────────────────────────┤
│                                              │ ROUTES                        │
│                 NETWORK MAP                  │ PathTrail × 3 (horizontal)    │
│           (force graph, 7 of 12 cols)        │ evidence chips under each     │
│     warm paths in ember, context at 22 %     │                               │
│                                              ├───────────────────────────────┤
│                                              │ ANSWERS (Feed, newest first)  │
│                                              │ AnswerCard fresh → glow       │
├───────────────┬───────────────┬──────────────┴──┬────────────────────────────┤
│ Stat rate     │ Stat days     │ Stat answers    │ Stat insiders              │
└───────────────┴───────────────┴─────────────────┴────────────────────────────┘
```

- Grid: `grid-cols-12 gap-6`, map `col-span-7 row-span-2`, routes and feed `col-span-5`. The stats strip may sit on top instead if the map needs height; keep the map ≥ 560 px tall.
- At 3:00 the **brief replaces the routes panel** (same slot, `Card tone="focus"`), so the eye does not travel. At 3:30 the offer check (FlagRows) replaces the feed. One focal point at a time.
- The map is the focal point at 1:00-1:45, the feed at 1:45-2:30, the stalled route at 2:30, the brief at 3:00, the flags at 3:30. Use ember only on the current one.

### Board at 1280 × 720

Same grid with `px-8 gap-4`, map `col-span-7`, right column scrolls internally (`min-h-0 overflow-auto`). Hide the stats strip's `hint` lines. Type drops to the 1280 column above (still ≥ 18 px).

### Mobile `/f/[token]`, `/a/[token]`, `/join` at 375 × 667

```
┌───────────────────────────┐ px-4, safe-area aware
│ BRAND           1 of 2    │ eyebrow + step
│ Can you pass this to Sam? │ serif display, ≤ 3 lines
│ one-sentence context      │ body, ink-muted
│ ┌───────────────────────┐ │
│ │ PathTrail (vertical)  │ │ Card tone="sunken"
│ └───────────────────────┘ │
│                           │
│ [ Forward to Sam   →    ] │ Button size="tap" (56 px), bottom third
│ [ Not now               ] │ ghost tap
└───────────────────────────┘
```

- `/a`: one `QuestionGroup` per screen or all 4-5 stacked (each option 56 px), sticky bottom `Button size="tap"` "Send" with `pb-[env(safe-area-inset-bottom)]`.
- Success: replace the form with a `Toast tone="success"`-style card and a one-line "Nothing else to do".
- `/join`: two big slot cards (Judge A / Judge B) as `QuestionOption`-style tap rows.

## Accessibility rules

- WCAG 2.2 AA: text ≥ 4.5:1, large text and graph strokes ≥ 3:1 (tested).
- Targets: ≥ 44 × 44 px on mobile; one-tap actions 56 px. `Button size="sm"` and `CitationMark` carry an invisible hit-area overlay.
- Never colour alone: every status is icon + word + colour, stalled is also dashed.
- Focus: 3 px `focus` ring, 2 px offset, never removed.
- Live updates: wrap the feed in `Feed` (`role="feed"`), announce arrivals with `LiveRegion` ("Sam answered: $1,800, net-60"); toasts sit in `ToastViewport` (polite).
- Reduced motion respected everywhere (see Motion).
- Avatars next to a printed name are `decorative`.

## Do / don't

| Do | Don't |
| --- | --- |
| Use ember only for live: the warm path, the fresh answer, the primary tap | Use ember for headings, decoration, or a second CTA |
| Print the status word next to every colour | Rely on red/green alone |
| Make the key number the biggest text in its panel | Put three equally loud numbers in one card |
| Use `font-serif` for quotes and the opener | Use serif for UI labels, numbers or anything under `lead` |
| Cite every brief line with `CitationMark`s | Render a brief line without citations |
| Keep the board layout fixed; swap panel content in place | Animate layout shifts or scroll the board during the demo |
| Use `tabular` on numbers that change | Let live numbers jitter width |
| Use tokens (`text-route-stalled`, `var(--evidence-invoice)`) | Write hex values or Tailwind palette colours (`text-orange-500`) in pages |
| Import the name from `BRAND` | Type the product name |
| Use `lucide`-style `Icon` names from the set | Mix icon sets or add emoji |
