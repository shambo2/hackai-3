# Design system

Owner: ui-designer. Tokens live in `src/app/globals.css`, primitives in `src/components/ui/` (import from `@/components/ui`), the canvas mirror in `src/components/ui/tokens.ts`. The living style guide is **`/dev/ui`** (always on in `next dev`; a real 404 in production builds unless `ENABLE_DEV_UI=true` is set at `next build` time). The product name comes from `BRAND` in `src/config/brand.ts`; never type it.

## Concept

**Glass over a quiet field.** The page is a dark field lit by three soft lights (ember plus two faint warm-neutral lights on the board; the brief page is all warm neutral) that drift very slowly. The network map sits straight on the field, with no box around it. One slab of frosted glass holds everything you read: the paths, then the answers, then the brief and the offer check. The header controls (Live, Done + Share brief, the AI strip) are small glass capsules that float above the content. Ember still means one thing: *live*.

Three principles:

1. **One focal point at a time.** The map, then the newest answer, then the stall, then the brief. Older answers fold to one line; the "why" of every path but the best one hides behind a tap. If two things shout, one of them is wrong.
2. **Status is shape + word + colour.** Stalled is dashed and says "Stalled"; contradicted has an X and says "Contradicted". The projector can wash out colour; the words survive.
3. **Read from the back row.** 18 px floor on the board, tabular numbers, 7:1 text on the glass over every light (tested). Glass is never bare blur under text: a tinted scrim is part of the material.

Fewer boxes: groups inside the glass are set apart by space and one quiet sentence-case label, never by a box inside a box or an uppercase eyebrow. A titled panel may add one hairline under its title (`--divider`), never a full border.

The voice of the brief is editorial: talking-point openers and quoted answers use a serif (Instrument Serif), so a cited quote reads like a quote, not like UI.

## References

What I took from each, and why. Patterns and principles only; no branding or assets copied.

| Source | Adopted |
| --- | --- |
| [Apple HIG: Materials](https://developer.apple.com/design/human-interface-guidelines/materials) | Glass belongs to the layer that floats above content (controls, sheets), not to the content itself; no glass on glass, use fills on top of glass. Hence: the map is bare, one glass sheet, plates (fills) inside it. Reduce Transparency and Increase Contrast must be honoured: `glass` has a solid fallback and a real edge. |
| [WWDC25: Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) | Lensing and a light rim define the edge instead of a border; tint only the primary action; clear glass needs a dimming layer for legibility. Hence the bevelled gradient rim, ember only on Share brief, and the scrim alpha set by the contrast test, not by eye. Springy, gel-like motion on press and on entrances. |
| [Apple HIG: Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) (polish pass, 2026-12-06) | The *tinted* style: a translucent wash of the accent with accent-coloured text, kept for the one action that matters, 44 pt minimum. The user asked (2026-12-06) for clear glass with the strength in the outline and the letters: a light glass wash, a 1.5 px strong orange edge and strong orange text. |
| apple.com product and checkout pages; iOS Settings grouped lists; Apple Pay / Wallet sheets (polish pass) | Grouped inset lists: one rounded card, rows split by hairlines that start at the text, the picked row tinted with a filled check. Hence `QuestionGroup` renders its options as one grouped card. Sheets end with a centred check that pops once; hence the phone success badge (`motion-pop`). |
| [Vercel Geist: Materials](https://vercel.com/geist/materials) (polish pass) | A small set of named surface levels with fixed radius and lift, so cards differ by level, not by one-off styles. Hence one plate recipe (`--plate-shadow`, `--plate-sheen`) shared by every card, and the outer hairline on glass. |
| linear.app and stripe.com dashboards (polish pass) | Cards defined by layered hairlines (a lit inner edge plus a low-alpha outer line) rather than heavy shadows, and panel headers set off by a hairline. Hence the `--divider` token, the hairline under `Panel` titles and under the /connect source-card header, and hairlines between route rows. |
| arc.net (polish pass) | Soft, top-lit surfaces on a warm field; light from above, not drop shadows. Hence the light plates' top sheen (white 55 % fading by mid-card). We skipped grain/noise: on a projector it reads as compression artefacts. |
| [WWDC25: Get to know the new design system](https://developer.apple.com/videos/play/wwdc2025/356/) | Larger, concentric corner radii, capsule controls, and a calmer layout with fewer containers. Hence 20-36 px radii, capsule buttons and pills, and the removed panel boxes. |
| [Liquid Glass on the web: backdrop-filter recipes](https://www.buildmvpfast.com/blog/liquid-glass-css-backdrop-filter-recipes-2026) | Blur 12-30 px with saturate 140-200 %, a brighter top rim, a solid fallback under `@supports`, `-webkit-` values hard-coded, never animate the blur, at most a few glass layers per view, no glass on data-dense content. Hence blur 28 + saturate 180 % on the sheet and capsules only. |
| [LogRocket: Liquid glass effects in CSS and SVG](https://blog.logrocket.com/how-create-liquid-glass-effects-css-and-svg/) | Refraction needs an SVG displacement filter that only Chromium runs and that costs a lot; we skip it and fake the bevel with a gradient ring (`mask-composite`) and an inner top glow. |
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
| [yFiles: automatic label placement](https://docs.yworks.com/yfiles-html/dguide/label_placement/) | Generic labeling after a fixed layout: each label gets a set of candidate positions and a cost model picks one, without moving nodes. Our `placeLabels` does the same: 8 near + 8 far (leader-line) candidates, deterministic, the layout never moves. |
| [Mapbox: optimize map label placement](https://docs.mapbox.com/help/dive-deeper/optimize-map-label-placement.md) | Variable anchors (below, above, right, left) and priority order, so the important labels claim space first. We place you, the brand, insiders, then the people between. |
| [NetPanorama (arXiv 2310.18902)](https://arxiv.org/pdf/2310.18902) | Resolve label overlap by importance instead of drawing everything. On a projector we go further: only the story is labelled; everyone else is a dot named on hover. |
| [Cambridge Intelligence: graph visualization techniques](https://cambridge-intelligence.com/graph-visualization-techniques/) | Too many labels turn a graph into a word search; filter to what matters and let colour plus a legend carry the rest. Hence no tie labels on edges and a status legend under the map. |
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
| `raised` | `#171b23` | `#1e222a` | `#ffffff` | Nested cards (AnswerCard) |
| `overlay` | `#222834` | `#282d37` | `#ffffff` | Popovers (CitationMark): one step above `raised`, with a `line-strong` border, so a popover separates from the card under it on a projector |
| `sunken` | `#06080b` | `#0b0d10` | `#eeece7` | Wells, inputs |
| `line` | `#232833` | `#262b34` | `#e2dfd8` | Hairlines (decorative) |
| `line-strong` | `#8590a2` | `#8590a2` | `#80868f` | Control borders and the unpicked radio ring (≥ 3:1 on a row, over every field light). The map canvas keeps `#5a6475` (`board.lineStrong`) for status-less node strokes. |
| `ink` | `#f2f4f7` | `#f2f4f7` | `#15171c` | Primary text |
| `ink-muted` | `#b3bbc8` | `#b3bbc8` | `#4f5663` | Secondary text |
| `ink-subtle` | `#b4bcc8` | `#9098a7` | `#5f6673` | Meta, labels. Board ≥ 7:1 on bg, surface, raised and on the glass over every field light; elsewhere ≥ 4.5:1 |
| `accent` | `#ff8f45` | `#ff8f45` | `#f07a2a` | **Live / warm path only.** Fill with `accent-ink` text |
| `accent-ink` | `#1a0d04` | | | Text on accent fill (6.8-8.4:1) |
| `accent-text` | `#ff8f45` | | `#a8460b` | Accent as text on light |
| `accent-soft` | ember 14-16 % | | | Selected rows, arrival glow |
| `focus` | `#7db4ff` | | `#1b59b8` | Focus ring |

### Categorical hues (base for all semantic colours)

| `--cat-*` | Board (HTML labels) | Dark mobile, map canvas | Light |
| --- | --- | --- | --- |
| blue | `#87baff` | `#7db4ff` | `#1b59b8` |
| jade | `#4fd69c` | `#4fd69c` | `#096b44` |
| pink | `#f29cd4` | `#f29bd4` | `#a63a7f` |
| lilac | `#c0acff` | `#b9a3ff` | `#6448cc` |
| sand | `#e6c46b` | `#e6c46b` | `#7f5c0e` |
| cyan | `#5ed3de` | `#5ed3de` | `#08687a` |
| red | `#ff9d91` | `#ff7b72` | `#a8282a` |
| neutral | `#b1b8c5` | `#a3acbb` | `#5a6372` |
| stalled | `#b2b8c1` | `#8c93a0` | `#5e646e` |
| `accent-text` | `#ffa061` | `#ff8f45` | `#a8460b` |

**Projector label tier (board):** `[data-theme="board"]` lifts the hues that fell short so every status pill, chip, evidence and claim label is ≥ 7:1 on `bg`, `surface` and `raised`, ≥ 7:1 on its own tint pill over `bg`/`surface` (≥ 6.2:1 over `raised`). Jade, sand and cyan already were. Mirror: `boardLabel` in `tokens.ts`. The map canvas keeps the dark hues (`board.cat`): strokes only need 3:1 and the lit path must stay the brightest thing. Stalled and pending are both light grey on the board; the dashed pill outline, the pause icon and the word tell them apart (never colour alone).

### Semantic mappings

| Group | Token → hue | Icon | Shape cue |
| --- | --- | --- | --- |
| Route `pending` | `route-pending` → neutral | dashed circle | map: path 4 px warm neutral `#c9b8a3` at 60 %; route-list trail 2.5 px at 60 %; **no glow** |
| Route `forwarded` | `route-forwarded` → `accent-text` (ember family) | arrow | path ember 6 px with glow (the only glowing line), ember pill that pulses, ember ring on the insider: one colour for the focal state |
| Route `answered` | `route-answered` → ember (`accent-text`; told from Forwarded by its check icon and word) | check-circle | map: solid ember 8 px, light to deep (`ember`), people filled ember |
| Route `stalled` | `route-stalled` → stalled grey | pause | path 4 px grey, **[10, 8] dashes**; dashed pill. Pill, names and caption stay full strength; only avatars and the line desaturate (no opacity on text) |
| Route `rerouted` | `route-rerouted` → cyan | detour arrow | dotted 3 px path; line and avatars at 60 % (decorative only), text full strength |
| Claim `consistent` | `claim-consistent` → neutral | check | pill with the word; row same as every other row |
| Claim `contradicted` | `claim-contradicted` → red | X | red pill with the word; **the row itself stays neutral** (no wash) |
| Claim `unverified` | `claim-unverified` → neutral | ? | pill with the word |
| Evidence `email` / `invoice` / `post` / `answer` | blue / jade / pink / lilac | mail / receipt / post / speech | label always printed |
| Tie `shared_buyers` / `email` / `community` / `contact` / `met` | jade / blue / pink / lilac / sand | users / mail / radio / link / spark | outline badge with label |
| Feedback `success` / `danger` / `info` | jade / red / blue | | |

Colours repeat across groups on purpose (answered shares the ember family with forwarded, told apart by icon and word, and on the map by glow and moving dots against a thicker gradient line). They never meet in one component without an icon and a label.

**Contrast (tested in `src/components/ui/tokens.test.ts`):** every text colour ≥ 4.5:1 on `bg`, `surface` and `raised` in board and light; **every hue ≥ 4.5:1 on its own `tint-bg` pill** (light `--tint` 9 %, board 14 %, composited over each surface); **stacked tints**: a contradicted `FlagRow` washes 7 % red and sets `[--tint:5%]` so the pill and citations nested inside it stay ≥ 4.5:1 (every hue tested on 5 % over the red row); board `ink-subtle`/`ink-muted` ≥ 7:1; avatar initials (ink on a 24 % hue fill) ≥ 7:1; popover `overlay` text; `line-strong` and stalled strokes ≥ 3:1; accent fill text 6.8:1+. A source scan fails the build if `opacity` is applied anywhere except disabled controls and decorative avatars/lines/meters. Ember (`accent`) is 2.6:1 on light, so ember **text** always uses `accent-text` (`LiveIndicator` does).

## Materials

Three layers, back to front. Utilities live in `globals.css` ("Materials"); the numbers the contrast tests use are mirrored in `materials` in `tokens.ts`.

| Layer | Utility / tone | What it is | Rules |
| --- | --- | --- | --- |
| Field | `field` (every `Theme root` paints it) | `bg` plus three radial lights on a `::before` that drifts (`w-drift`, 40 s, stops under reduced motion, hidden under `prefers-contrast: more`). Board peaks: ember `rgb(255 122 48 / .25)` at 70 % 74 %; the other two (96 % 30 %, 22 % 56 %) are a faint warm neutral `rgb(232 214 190 / .06 / .05)` on the board (no violet or blue behind the brief). The dark phone theme keeps violet and blue. The brief page sets `data-field="neutral"`: all three lights become `--field-warm` (board `rgb(232 214 190 / .06)`, light `rgb(196 178 150 / .16)`). | Lights sit behind the glass sheet and the map, not under the header text or the paths list (both read on near-bare `bg`). Canvas is see-through (`graph.canvasBackground`). |
| Bridge field | start, connect and phone roots (`[data-theme-root]` with theme light/auto/dark and no `data-field`) | Replaces the three lights there: one ember glow low centre (`rgb(255 140 70 / .16)` light, `rgb(255 122 48 / .22)` dark, at or below the field-1 peak) and the logo arc scaled up into four faint nested arcs (ink or white at .04-.10), one lit in ember ending at a dot left of the content column. Static (no drift), fixed to the viewport so tall pages do not stretch it. Below 1024 px, and on /connect (`data-arcs="off"`, its wide sections would sit over the arcs): the glow only. Brand art hexes (BrandMark, the field's data-URI SVGs, public/brand): ember gradient `#ffc08f` → `#ff8f45` → `#d8561c`, halo `#ff8f45` .55 → 0, track `currentColor` at .5. Hidden under `prefers-contrast: more`. | The board, the brief and /managers keep the field above. |
| Glass | `glass`, `Card tone="glass"` | Scrim `--glass-fill` (board `rgb(14 16 22 / .68)`, light `rgb(255 255 255 / .78)`), `backdrop-filter: blur(28px) saturate(180%)`, a top-left sheen (`--glass-sheen`, 3.5 % white on the board), a gradient rim of light drawn with `::before` + `mask-composite`, an inner top glow and a deep shadow. | Few, large, static surfaces: the board's sheet, the header capsules, the AI strip, popovers, toasts, the phone action tray, the home form. Never on the map canvas, never on chips, never glass on glass. Blur is never animated. Fallbacks: `prefers-reduced-transparency` → solid `--glass-solid`; `prefers-contrast: more` → solid fill + `line-strong` edge; no `backdrop-filter` support → solid. |
| Plate | `plate`, `plate-strong`, `Card tone="default"/"raised"` | Translucent fill (board 4 % / 8 % white) + a fainter rim. No blur. Layered edge (`--plate-shadow`): a 1 px lit top edge inside, a low-alpha hairline outside (light `rgb(20 24 32 / .06)`, dark `rgb(0 0 0 / .3)`), and on light a soft lift. Light plates also carry a top sheen (`--plate-sheen`, white 55 % to 0 by 55 %); dark plates have none, so board text keeps 7:1 (tested). | What sits on the glass: answer cards, chips, secondary buttons, the grouped answer list, source cards. |
| Well | `well`, `Card tone="sunken"` | Recessed fill + inner shadow. | Quoted drafts (intro request), empty-state icon. |
| Focus | `plate-focus`, `Card tone="focus"` | Plate with a warm 1.5 px rim and a warm shadow. | One per screen at most. |
| Scrim | `scrim` | Dark (or white) 72 % fill + rim, no blur. | Text that must sit on the field over a light. |
| None | `Card tone="plain"`, `Panel tone="plain"` | No box. | Groups inside a glass sheet. |
| Primary | `btn-primary` (`Button variant="primary"`) | Clear glass with a strong orange edge and orange text (user, 2026-12-06). Light: `rgb(255 255 255 / .4)` wash (hover `.6`), `#b83c0a` text and 1.5 px edge (hover: `#a8380a` text, 2 px `#a8380a` edge, a 5 % ember wash), a white top sheen and a small warm lift. Dark and board: smoked glass `rgb(14 16 20 / .35)` (hover `.5`), `#ffa86b` text and 1.5 px edge (hover: brighter `#ffc29a` text, 2 px `#ffb27f` edge, an 8 % ember wash), a lit top edge, inset only (no glow). No backdrop blur of its own: mostly it sits on glass that already blurs (tray, header capsule, home form), on /connect on the plain page; less paint on the live board. Hover rules only under `@media (hover: hover)`, so nothing sticks after a tap. Press squashes (`liquid`). Reduced transparency: solid `--primary-solid` (light `#ffffff`, dark `#1c1f26`). More contrast: no sheen, 2 px edge in the text colour, the same plain edge on hover. `btn-primary-strong` (the board's Share brief only): a 2 px edge, 2.5 px on hover, via `--primary-edge-extra`. | One per screen (Find insiders, Forward, Send, Share brief). Secondary is a neutral plate with ink text; ghost is text only. |
| Divider | `border-divider` (`--divider`, ink at 10 %) | A hairline. | Under `Panel` titles (not the quiet "xs" label), under the /connect source-card header, between route rows, between grouped answer rows (inset from the left by 16 px). |

**Contrast (tested in `tokens.test.ts`):** every board text colour and label hue reaches 7:1 on the glass scrim over each light's peak (with the sheen), on a plate on that glass, and on the solid fallback; pills inside the sheet use `--tint: 7%` so their labels keep 6.2:1; board ink is still 4.5:1 on the glass over pure white. Light text keeps 4.5:1 on the light field, on plates, and on light glass over the field or a mid-grey backdrop. Map strokes keep 3:1 over each light. To get there the board `ink-subtle` moved from `#a6aebb` to `#b4bcc8`.

**Primary button contrast (tested):** the orange text is at least 4.5:1 on the glass over every light-field peak, light glass, white and glass over mid grey (light), and over the board bg, the dark phone field, the glass and each light's bare peak with the top sheen (dark), at rest and on hover; also on the solid fallbacks.

**Performance:** blur sits on one large sheet plus 2-4 small capsules. The field drift is a compositor transform on one layer, but it makes the browser re-blur the sheet every frame. If the venue laptop stutters, turn on reduced motion in the OS (the drift stops, the board stays the same) before the demo.

## Type

Fonts via `next/font/google` (self-hosted at build; no network at demo time): **Geist** (`font-sans`, UI), **Geist Mono** (`font-mono`, IDs and citations), **Instrument Serif** (`font-serif`, brief opener, quoted answers, mobile page headline, display only, never below `lead`).

| Class | Board (≥1680 px) | Board (1280-1679 px) | Mobile | Use |
| --- | --- | --- | --- | --- |
| `text-hero` | 88 | 72 | 44 | One per page at most |
| `text-display` | 72 | 56 | 34 | Board headline (tracking -0.03em), mobile question headline (serif) |
| `text-title` | 38 | 32 | 26 | Panel key numbers, question legend |
| `text-lead` | 28 | 24 | 20 | Panel titles, quotes |
| `text-body` | 22 | 20 | 17 | Default |
| `text-caption` | 20 | 18 | 16 | Secondary text, chips |
| `text-micro` | 18 | 18 | 14 | IDs and dense meta only, never sentences |
| `--fs-cite` | 18 | 18 | 14 | Citation digits (`CitationMark`), never relative to the sentence |

The mobile scale is set explicitly on `[data-theme="light"]`, `"dark"` and `"auto"`, so a light or dark subtree nested inside the board never inherits the projector sizes.

- **Key numbers never truncate.** `Stat` values and `AnswerCard` rate/days are `whitespace-nowrap`; only free text ("Ask for" contact, names, tie labels) truncates, always with a `title`. `AnswerCard` is a container query: two numbers side by side with "Ask for" on its own row below 26 rem, three columns `auto auto minmax(0,1fr)` above.
- Names truncate (`min-w-0 truncate` + `title`); times and weights are `shrink-0`. `/dev/ui` keeps a 40-char-with-emoji and a 38-char unbroken name in the board and the matrix as permanent overflow tests.
- Add `tabular` to any number that updates (rates, days, strengths, timers). `Stat`, `AnswerCard` and pills already do.
- Context lines and group labels are sentence case: `text-caption font-medium text-ink-subtle` (context) or `SectionHeader size="xs"` (a label inside a sheet). No uppercase tracked eyebrows anywhere.
- Use `text-balance` on headings and `text-pretty` on paragraphs.

## Spacing, radius, elevation

- **Spacing:** Tailwind 4 px grid. Board gutters `px-8` (`px-12` at ≥ 1680 px), grid gap `gap-5` (`gap-8`), sheet padding `p-5` (`p-7`), groups inside the sheet `gap-7` (`gap-5` at the close). Mobile `px-4`, rhythm `gap-5`.
- **Radius:** `rounded-xs` 6, `rounded-sm` 10, `rounded-md` 14 (inputs), `rounded-lg` 20 (plates, answer cards, claim rows), `rounded-xl` 28 (glass cards, the map skeleton), `rounded-2xl` 36 (the board sheet), `rounded-full` (every button, pill, chip, capsule).
- **Elevation:** depth is layering, not borders: field → glass (deep soft shadow) → plates. Popovers and toasts are glass.
- **Focal card:** `Card tone="focus"` (warm rim). One per screen.

## Motion

All durations are CSS variables (`--dur-*`) and exported in `motion` from `@/components/ui` for canvas code; `ease(motion.bezier.enter, t)` evaluates the curves for canvas tweens.

| Moment | Class / token | Spec |
| --- | --- | --- |
| Path lights up | `motion-grow` (HTML), `motion-draw` (SVG with `pathLength="100"`), canvas: `--dur-path` | 600 ms per hop, `ease-draw (0.65,0,0.35,1)`; each hop starts 60 % into the previous (`--i`). Reveals with `clip-path: inset()`, never `scale`, so dashes keep their real length while drawing. Glow only when forwarded. |
| Answer arrives | `motion-arrive` (FeedItem/AnswerCard `fresh`) | Slide up 14 px + fade, 520 ms spring; then ember tint + 3 px ember left bar fade out over 1200 ms. Avatar gets the live ring. |
| Route stalls | `motion-stall` (avatars and line only) | 400 ms to 10 % saturation, **no opacity change**; path becomes 4 px grey [10, 8] dashes, pill turns dashed "Stalled" at full `--route-stalled`. |
| Reroute | — | Stalled path stays dashed, then after `--dur-reroute-delay` (250 ms) the new path draws in ember (`motion-grow`). The old route's pill becomes "Rerouted" (cyan, full strength); its dotted line and avatars drop to 60 %. |
| Brief line appears | `motion-stagger` + `style={{"--i": n}}` | 520 ms spring fade-up 8 px, 140 ms stagger. BriefItem and FlagRow do this by default. |
| Live dot | `motion-pulse` | 1.8 s ring pulse in currentColor. Only the in-flight route and the connection indicator (live and connecting). Never Tailwind `animate-pulse`: it ignores reduced motion. |
| Toast / popover in | `motion-toast` | 520 ms `--ease-spring` (a `linear()` spring with about 2 % overshoot): rise 10 px and scale from 0.96. |
| Glass sheet settles in | `motion-sheet` | On a board phase change the sheet is a new element (keyed): fade + scale from 0.985 + 6 px rise, 520 ms spring. Never blur. |
| Liquid press | `liquid` (every `Button`, join slot links) | Press squashes to 0.95 with a brightness lift in 120 ms, then springs back over 520 ms. |
| Field drift | `field::before` (`w-drift`) | 40 s alternate, translate ±1.5 % and scale to 1.06. Off under reduced motion. |
| News lands on top (board) | `useScrollGlide(columnRef)` | The news column absorbs the jump in its scroll offset in the same frame, then smooth-scrolls back to the top: older panels and answers glide down, the new one slides in from above. Scroll is not layout shift, so the planned phase changes stop counting toward CLS (0.4-0.5 before, 0.02-0.04 after at 1280/1440/1920). Anchors: the column's children and `[data-glide-anchor]` (every `FeedItem`). Reduced motion: the scroll back is instant. The temporary spacer goes when the glide reaches the top, when the viewer scrolls, taps or types in the column, after a backstop timeout (1.5 s, 0.8 s without `scrollend`), or on unmount; a newer jump cancels the older glide first. |
| Card under a flexible neighbour | `useGrowOnly(ref, phase)` | Grows, never shrinks back within a phase (the warm-paths card under the map: a shorter caption keeps the card's height, so the card and the map never jump). |
| Skeleton slots | key skeletons by slot (`sk${items.length + i}`) | A landing line replaces its own skeleton; the skeletons below stay put. |
| Phase change that swaps a column | `key` the column by phase | The board's right column is keyed `paths`/`news`: when news opens it is a new column whose panels enter, not the old one jumping 2/12 sideways. |

Tokens: `--dur-spring 520` with `--ease-spring` (CSS `linear()` spring), `--dur-instant 120`, `--dur-fast 180`, `--dur-base 280`, `--dur-slow 420`, `--dur-path 600`, `--dur-arrive 1200`, `--dur-stall 400`, `--dur-reroute-delay 250`, `--stagger 140` (ms). Easings: `ease-standard (0.2,0,0,1)`, `ease-enter (0.05,0.7,0.1,1)`, `ease-exit (0.3,0,0.8,0.15)`, `ease-draw (0.65,0,0.35,1)`.

**`prefers-reduced-motion: reduce`:** no travel, no loops. Paths appear fully drawn, list items appear without stagger, pulses and shimmer stop. The arrival highlight still fades (colour, not motion) so the new answer is findable. Stall still changes colour and dash. In canvas code, check `prefersReducedMotion()` and skip tweens and particles.

## Graph view (route map, SVG)

Import `graph`, `mapStatusColor`, `motion` from `@/components/ui`. Code: `src/components/board/GraphMap.tsx` + `graph-style.ts` (`routeLayout`, `placeNodes`, `edgePath`).

- **Layout:** fixed and computed, never simulated (nothing drifts). Columns left to right: you, the people between by hop, the insiders, the brand. One lane per route, in the routes-list order (a reroute replacement right after the route it replaced; a route that shares a person sits next to it, the shared person between the two lanes), so route lines never cross. You and the brand sit on the middle lane. Lanes spread evenly up to 190 px apart (150 px in the calm side view).
- **Who is drawn:** only people on a route (including a closed, rerouted one: muted `ink-subtle` name, dotted ring and line, no opacity on the group) and the brand. No background network.
- **Nodes:** superseded by the bridge-map Nodes line below (you 19, insiders 16, people between 13, brand 21 px radius, scale x1.2 on the wide map).
- **Labels:** every drawn node is named, 19 px semibold (scaled like the nodes), `ink` with a 5 px `bg` halo. You are named to the left of your dot (so your name never lines up with a first-hop name beside it), the people between above, the insiders below, the brand above when a person shares the middle lane and below when it does not, so neighbouring names never touch.
- **Edges (bridge map):** drawn like the logo. Route colours come from `mapStatusColor`, not the pills: pending a faint warm neutral `#c9b8a3` 4 px at 60 % (asked, not passed on); forwarded ember 6 px, the only glowing line, with two light-ember moving dots; answered solid ember 8 px painted with the logo gradient (`#ffc08f` → `#ff8f45` → `#d8561c`, left to right), no dots; stalled grey 4 px dashed `10 8`; rerouted cyan 2.5 px dotted at 60 %. No jade on the map. Once the brief is ready an open path goes quiet (grey, dotted). Every line sits on a 4 px `bg` casing. You fan out with an early bend and run flat into the first person; insiders run flat out and bend late into the brand, as a thin dotted line in the route's colour. Tie type is **not** in the line; the route list shows it as a `TieBadge`.
- **Nodes (bridge map):** you a white disc; people dark discs with a ring in their route's colour, filled ember once their route is answered; the brand an ember disc in a soft ember halo (`#ff8f45` at 55 % fading to 0), like the logo's right end.
- **Motion:** a new path draws in left to right over `motion.duration.path` (first paint staggered by hop). On a reroute, people glide to their new rows (`motion.duration.path`), then the new path draws in after `rerouteDelay`. A status change fades the colour over `motion.duration.stall`. Reduced motion: no glide, no draw-in, no moving dots.
- **Legend:** once the routes list has stepped aside (brief ready), a small key in the bottom-left corner of the map: a line sample drawn with the map's own stroke (`strokeFor`) and its name, one per kind of line on the map (Answered, Stalled, Rerouted, and "No answer" for an open path gone quiet). Caption size, `ink-muted`. Before that each route row's pill is the legend.

## Primitives (`@/components/ui`)

Server-component safe unless marked *client*.

| Primitive | Key props | States |
| --- | --- | --- |
| `Theme` | `theme: board/auto/light/dark`, `root` | |
| `Button`, `buttonClasses()` | `variant: primary/secondary/ghost/danger`, `size: sm/md/lg/tap`, `loading`, `loadingLabel`, `iconStart`, `iconEnd`, `fullWidth` | hover, active, focus, disabled, loading. `tap` = 56 px full-width one-tap. Use `buttonClasses()` on `next/link`. |
| `Card` | `tone: glass/default/raised/sunken/focus/plain`, `padding`, `as` | see Materials |
| `Panel` | `title`, `eyebrow`, `aside`, `headingId`, `tone` (plate by default, `plain` inside a glass sheet), `titleSize` | (compose Skeleton/Empty/Error inside) |
| `SectionHeader` | `title`, `eyebrow` (sentence case context line), `description`, `aside`, `level`, `size: xs/sm/md/lg` (`xs` = quiet label inside a sheet) | |
| `Chip` | `color` (a CSS var), `icon`, `size`, `variant: tint/outline`, `trailing` (never truncated) | |
| `EvidenceChip` | `type`, `ageDays`, `score 0..1`, `detail`, `evidenceId`, `size` | strength meter (4 bars) |
| `TieBadge` | `type`, `weight`, `size` | label truncates (title holds the full text), weight never does (`Chip trailing`) |
| `StatusPill` | `status` (route) or `kind="claim"` + `status`, `size`, `label`, `live` | all 5 route + 3 claim states |
| `Avatar` | `name`, `seed`, `size: sm/md/lg/xl`, `ring: none/live/you`, `decorative` | deterministic hue from FNV hash, shown as a 24 % fill + hairline; initials in `ink` (≥ 7:1) |
| `CitationMark` *client* | `source: {id, kind, author?, excerpt?, when?, href?}`, `index` | Floating UI. Tap/click/Enter opens; a second explicit tap closes; mouse hover (pointerType mouse only, `safePolygon`) and keyboard focus-visible preview; outside pointerdown or Escape closes. Card is portalled to `<body>` (never trapped under later panels), copies the trigger's `data-theme`, flips/shifts inside a 12 px gutter, always `font-sans not-italic`. Hit area ≥ 44 × 44 px; digits `--fs-cite`. `role="dialog"` when `href` is set, else `tooltip`. |
| `PathTrail` | `hops[] {id,name,role,tie,tieWeight}`, `status`, `orientation: responsive/horizontal/vertical`, `animate`, `caption` | all 5 route states. The figure is an `@container`. **responsive** = stacked below a 30 rem trail width, horizontal above (container, not viewport). **Horizontal:** hops spread `justify-between` in `--hop`-wide columns (5 / 6.5 / 9.5 rem at < 22 / ≥ 22 / ≥ 40 rem); connectors are drawn centre to centre, absolutely, behind the avatars, so they never detach; tie badges get their own row under the names, centred between the two hops they join, sized to content (**the tie label never truncates on the board**); with 3+ links the badges alternate between two rows. Below a 26 rem trail the badge shows icon + weight and keeps the label for screen readers and in `title`. Names truncate with `title`. **Vertical:** hop, line + badge, hop. |
| `Feed`, `FeedItem`, `FeedItemSkeleton` | `name`, `action?`, `icon?`, `time`, `status`, `fresh`, `children` | fresh, stalled, loading, network event. `icon` puts a 36 px info-tinted icon tile where the avatar goes (same footprint): the board's "New connection" entry (`tie.added`, icon `link`, body "You and Ravi Menon share 15 buyers.") uses it, `fresh` for its first 5 s, and glides in like any other news. |
| `AnswerCard` | `answerId?` (data attribute only, never shown), `id?`, `rate`, `daysToPay`, `daysToPayLabel`, `contact`, `again`, `redFlags`, `note`, `author`, `via`, `fresh`, `loading` | **late = slower than the stated terms**: `isLatePayment(days, label)` parses net-N from `daysToPayLabel` ("46-75 days (net-60)") and flags `days > N`; with no terms it flags `days > LATE_FALLBACK_DAYS` (75). Late turns red **and** prints an alert icon + "late"; on-terms pay prints a muted "on net-60". Net-60 paid in 60 d is on time (the brand kept its word); the agency's 97 d is late. Numbers never truncate |
| `BriefItem`, `BriefItemSkeleton` | `kind`, `citations[]` (required, F9), `index`, `animate` | |
| `FlagRow` | `claim`, `status`, `reason`, `citations`, `index`, `density`, `tag?` | `density="compact"`: a 40 px row: pill in a fixed 9.5 rem column, then for a **contradicted** claim a 1-3 word topic tag (semibold, `claimTag(claim)` unless `tag` is passed: Sender, Upfront fee, Pay terms, Rate, Approval, Deadline, Exclusivity, Usage rights, else the claim's first two words), a muted " · " and its reason (why), **wrapping to two lines** (`line-clamp-2`, never cut at one), otherwise the claim on one line, truncated with a `title`; citations right. The line is a native `<details>` summary (36 px, above the 24 px AA floor; board only): tap for the claim and reason in full. Claims always sort by `sortClaims`: contradicted, unverified, consistent. |
| `BriefItem` compact | `density="compact"` | Kind icon + label (grey `ink-muted` caption, no kind colour) in a fixed column, text **wraps to two lines** (`line-clamp-2`, tap for full), citation marks right. 36 px when the line fits on one. |
| `useScrollGlide`, `useGrowOnly` *client* | a ref (+ phase) | Layout-shift tools, see Motion. |
| `AiStrip` (board) *client* | `steps` | One line, never wraps; long labels shorten below 1400 px ("Drafted N lines" stays whole: it fits at 1280 with ≥ 88 px spare, even with "(demo)"); clipped on the board, swipes sideways below lg. Each step is a Floating UI popover (non-modal dialog, same model as `CitationMark`): tap/click toggles, keyboard focus opens, mouse hover previews, Esc or a tap outside closes; one open at a time; a card opened by pointer and closed with Esc blurs its step, so no keyboard ring stays behind; a card opened from the keyboard (Tab, Enter or Space) and closed with Esc or its close button puts focus back on its step, never on `<body>`; the card shows the summary, the source in words and the model's reasons. The grounding step ("Dropped N lines with no source") is semibold full-strength `ink` with a red (`danger`) shield icon, so it stands out from the muted steps without sharing Share brief's orange; its card lists the struck-through lines, each labelled "removed: no source". Plain small text: no capsule, steps underline only on hover or while open, `·` between steps, the full header width. No `title` tooltips. |

**The close (board, desktop):** once the offer check runs, the brief stays on screen as a compact card ("Your brief", Expand) directly above a compact "Offer check" card; claims are compact at every desktop height. Below 1000 px tall the pasted offer text is dropped from the card (the claims quote it; full text on the heading's hover). Share brief appears once, in the header. Removed lines always read "removed: no source"; they show in the AI strip's "Dropped 1 line with no source" card, not in the brief. All 3 talking points and all 6 claims fit without scrolling at 1280 × 720, 1440 × 900 and 1920 × 1080, with the brief lines and contradicted reasons wrapping to two lines, not cut. Below 1000 px tall the close gives the brief + claims column 8 of 12 columns and the finished map 4 (one focal point: the brief). Below 800 px tall (1280 × 720) it also frees about 100 px: headline at `text-title`, the stage subline and the "Offer check" label become screen-reader only (each claim's pill already names its check), the two cards sit `gap-2` apart, and Expand overlaps its row by `-my-1.5` (its 44 px hit area stays).
| `TextField`, `TextArea` | native input/textarea props + `id`, `label`, `labelClassName`, `hint`, `error`, `optional`, `showCount: true/"near"`, `maxLength`, `wrapperClassName`; TextField `size: md (48 px) / lg (56 px)` | hint, error (alert icon + text, `role="alert"`, `aria-invalid`), disabled, counter (`n / max`, counts `value` or `defaultValue`; `"near"` shows from 80 %; bold at the limit). Ids: `${id}-hint`, `${id}-error`, `${id}-count`, wired into `aria-describedby` |
| `Select` | native select props + same field props, `options[] {value,label,disabled}`, `placeholder`, `size` | native picker on phones; chevron icon; error, disabled |
| `Disclosure` | `summary`, `children`, `defaultOpen` | native `<details>`; 48 px summary; chevron right turns down (rotation skipped with reduced motion) |
| `QuestionOption`, `QuestionGroup` | native radio/checkbox props + `label`, `hint`, `multiple`; group `legend`, `step`, `error` | checked, focus, disabled, error. The group renders its options as one grouped card (`plate-strong`, `rounded-xl`); each option is a 56 px row with an inset hairline above it. Press = a brief ink highlight (no bounce); checked = `accent-soft` row + a check filled in `--primary-ink` (light `#b83c0a`, 5.9:1 on white; dark `#ffa86b`), the tick in `--primary-solid`. Long unbroken labels (an email address) wrap anywhere (`[overflow-wrap:anywhere]`, `min-w-0` on the fieldset), so the card never grows past 375 px. Focus ring is drawn inside the row (the card clips). |
| `Stat`, `StatGroup` | `label`, `value`, `unit`, `hint`, `tone`, `qualifier: {icon, label}`, `size`, `loading`, `emptyText` | `tone="danger"`/`"success"` needs a `qualifier` (e.g. clock + "late"); value never truncates |
| `Skeleton`, `SkeletonText` | `shape`, `width`, `height`, `lines` | |
| `EmptyState` | `title`, `description`, `icon`, `action`, `size` | |
| `ErrorState` | `title`, `description`, `action`, `code`, `layout: block/inline` | `role="alert"` |
| `Toast`, `ToastViewport`, `LiveRegion` | tone, title, description, action, `onDismiss` (client callers); viewport `placement: bottom/top-right` | |
| `LiveIndicator` | `state: live/connecting/offline/replay`, `label` | **one per screen**, in the page header; text in `accent-text`, dot in `accent` |
| `Icon` | `name` (see `iconNames`), `size`, `label` | one set, 24 px grid, 2 px stroke |

## Page layouts

### Board `/check/[id]` at 1920 × 1080 (the projector: design here first)

```
 field: dark, three soft lights drifting behind the sheet and the map
 Lumen Skincare · paid reel deal                                  (● Live)   glass capsule
 1 answer in, 2 still on the way          (display 72, tracking -0.03em)
 Each ask goes through someone they know. One tap to answer.
 ( AI: Read the brand → Matched 4 records → Wrote 4 questions )      glass capsule, one line
                                            ╭──────────────────────────────────────╮
   NETWORK MAP, no box                      │ Answers                               │  glass sheet,
   (see-through canvas on the field)        │ (JB) Judge B answered via Judge A now │  hugs its content,
   warm paths in ember                      │   ╭ plate ──────────────────────────╮ │  scrolls inside
                                            │   │ Paid $1,800   Days to pay 60d   │ │  (hidden bar,
                                            │   ╰─────────────────────────────────╯ │  bottom edge fades)
                                            │ (TO) Tessa …   $2,100 · 58d to pay › │  older answers fold
                                            ╰──────────────────────────────────────╯
 (Answered) Judge B via Judge A  Judge B answered      paths list under the map, bare
 (Pending)  Noor Haddad via Maya Lindqvist
```

- **Update 2026-12-06 (board redesign; the sketch above is the older layout):** the header is a title, one subtitle (brand · goal · next step) and the AI strip as plain small text across the full width. Space follows the moment: until the brief is ready the map column is 58 % wide and the sheet beside it holds "Warm paths" (detailed before any news, compact rows once news arrives) above the news; once the brief is ready the map steps back to 38 % (36 % at a short-screen close) with more padding and the brief sheet leads. The widths glide (`flex-basis`, `--dur-slow`), instant under reduced motion. Removed lines live in the AI strip's "Dropped 1 line with no source" step (ink text, red shield); the brief shows only kept lines. Under the brief, Paste an offer and the intro request are quiet ghost actions; Share brief in the header is the one primary button.
- Before any news: the sheet holds "Warm paths": the best open path shows its why (tie badges, two records); the others fold it behind "Why this path".
- Once news arrives: the paths become compact rows at the top of the sheet, then the news, newest first. Only the newest answer is open; older ones fold to "$1,800 · 60d to pay ›".
- The close: Done + Share brief in one glass capsule (`p-1`, so its rim runs 4 px outside the button, concentric). Share brief is the one strong thing: `size="lg"` (48 px, body text) + `btn-primary-strong` (2 px edge). Done is quiet: `ink-muted` text, only the check icon green; the pasted offer text goes (the claims quote it; full text on the "Offer check" label's hover). The sheet holds "Your brief" (compact lines, Expand) and "Offer check" (compact claims, worst first); answers sit below the fold. Paths still open when the brief is ready draw quiet (grey, dotted, no particles).
- Verified with real-shaped data (5 brief lines, 7 claims): everything visible at 1920 × 1080, last claim at y = 984 in a sheet ending at 1056.
- The stall headline holds 4.5 s before the next one replaces it.

### Board at 1440 × 900 and 1280 × 720

1440 is a secondary check and should look the same, a little denser. 1280 × 720 is a must-not-break fallback: the close takes 8/12 for the sheet, the headline drops to `text-title`, and with real-shaped data the brief and claims scroll inside the sheet (no page overflow, nothing cut).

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
- Success: replace the form with a centred glass card: a 64 px success badge that pops in once (`motion-pop`: spring scale, then one soft ring, ~0.9 s, off under reduced motion), the serif title and a one-line "Nothing else to do". Waiting and closed use the same card without the pop. The pop runs only on the form-to-success step (`PhoneMessage pop`); reopening a done link shows the badge still.
- Action tray: one glass capsule, `p-1` and radius 32 px (the 56 px pill's 28 + 4), so the tray rim and the button's orange edge read as one concentric pair.
- `/join`: two big slot cards (Judge A / Judge B) as `QuestionOption`-style tap rows.

## Accessibility rules

- WCAG 2.2 AA: text ≥ 4.5:1, large text and graph strokes ≥ 3:1 (tested).
- Targets: ≥ 44 × 44 px on mobile; one-tap actions 56 px. `Button size="sm"` and `CitationMark` carry a centred `::after` hit area of at least 44 × 44 px. On mobile themes use `size="md"` (44 px box) for Retry and other secondary actions; `sm` is for the board only.
- Never colour alone: every status is icon + word + colour, stalled is also dashed.
- Focus: `--focus-width` 3 px `focus` ring, `--focus-offset` 2 px, in px (never em), never removed. (The Playwright browser used for review reports any 3 px outline as 2.4 px, and 2 px as 1.6 px, even for a plain inline `outline: 3px`. That is a quirk of that browser, not of these tokens or display scaling; the CSS is 3 / 2 px.)
- Live updates: wrap the feed in `Feed` (`role="feed"`), announce arrivals with `LiveRegion` ("Sam answered: $1,800, net-60"); toasts sit in `ToastViewport` (polite).
- Reduced motion respected everywhere (see Motion).
- Avatars next to a printed name are `decorative`.

## Do / don't

| Do | Don't |
| --- | --- |
| Put one glass sheet per screen and plates on it | Stack glass on glass, blur chips, or blur over the map canvas |
| Let space and one sentence-case label group things inside the sheet | Add a box, a border or an uppercase eyebrow to a group |
| Keep readable text on the scrim of the glass or on bare `bg` | Put small text straight on a field light |
| Use ember only for live: the forwarded path, the fresh answer, the primary tap | Use ember for headings, eyebrows, stats, decoration, a second LIVE, or a second CTA |
| Pair every tone with an icon and a word (clock icon + "late" next to "60 days") | Let red numbers carry meaning alone |
| Fade only decorative parts (avatars, lines) | Put `opacity` on any text, including stalled routes |
| Print the status word next to every colour | Rely on red/green alone |
| Make the key number the biggest text in its panel | Put three equally loud numbers in one card |
| Use `font-serif` for quotes and the opener | Use serif for UI labels, numbers or anything under `lead` |
| Cite every brief line with `CitationMark`s | Render a brief line without citations |
| Keep the brief neutral: kind labels ("Ask for", "Avoid", "Contact") as a grey `ink-muted` caption with a grey icon; citation chips grey (`ink-muted`, brighten to `ink` on hover/focus/open) | Give brief kinds, citation chips or claim rows a category colour (green, blue, lilac, pink, orange) |
| Use red for exactly two things in the brief: the Contradicted pill and the "removed: no source" line | Tint a whole contradicted row red, or colour Consistent green |
| Keep the board layout fixed; swap panel content in place; let planned phase changes glide (`useScrollGlide`, `useGrowOnly`, slot-keyed skeletons) | Let a panel jump; animate `height`/`top` (that is still layout shift); scroll the whole page during the demo |
| Name people in an AnswerCard footer (author via mutual) in the body face | Show raw ids (`ans_7`) or monospace in any user-facing text |
| Use `tabular` on numbers that change | Let live numbers jitter width |
| Use tokens (`text-route-stalled`, `var(--evidence-invoice)`) | Write hex values or Tailwind palette colours (`text-orange-500`) in pages |
| Import the name from `BRAND` | Type the product name |
| Use `lucide`-style `Icon` names from the set | Mix icon sets or add emoji |
