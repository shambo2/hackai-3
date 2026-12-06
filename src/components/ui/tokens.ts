/**
 * Design tokens for code that cannot read CSS variables cheaply
 * (the SVG route map, Web Animations API). Mirrors
 * src/app/globals.css; tokens.test.ts keeps the hex values in sync.
 * Spec: docs/DESIGN.md.
 */

import type { RouteStatus } from "@/lib/api/enums";

export type { RouteStatus };
export type ClaimStatus = "consistent" | "contradicted" | "unverified";
export type EvidenceType = "email" | "invoice" | "post" | "answer" | "contract";
export type TieType = "shared_buyers" | "email" | "community" | "contact" | "met";
export type BriefKind = "ask_for" | "avoid" | "contact" | "opener" | "red_flag";
export type Tone = "neutral" | "accent" | "info" | "success" | "danger";

/** Board (projector) palette. Canvas code should use these. */
export const board = {
  bg: "#090b0f",
  surface: "#10131a",
  raised: "#171b23",
  /** Popovers: one step above raised so they separate on a projector. */
  overlay: "#222834",
  line: "#232833",
  /** Map strokes for nodes with no status (canvas). Quieter than the CSS control edge below, on purpose. */
  lineStrong: "#5a6475",
  /** CSS `--line-strong` on dark and board: control borders and the unpicked radio ring (>= 3:1 on a row). */
  controlLine: "#8590a2",
  ink: "#f2f4f7",
  inkMuted: "#b3bbc8",
  inkSubtle: "#b4bcc8",
  accent: "#ff8f45",
  accentInk: "#1a0d04",
  cat: {
    blue: "#7db4ff",
    jade: "#4fd69c",
    pink: "#f29bd4",
    lilac: "#b9a3ff",
    sand: "#e6c46b",
    cyan: "#5ed3de",
    red: "#ff7b72",
    neutral: "#a3acbb",
    stalled: "#8c93a0",
  },
} as const;

/**
 * Board label tier: the hues the board's HTML uses for status, chip and evidence labels
 * (globals.css [data-theme="board"]). Lifted from board.cat so every label reads at >= 7:1 on
 * a projector; jade, sand and cyan already did. The map canvas keeps board.cat (strokes 3:1).
 */
export const boardLabel = {
  ...board.cat,
  blue: "#87baff",
  pink: "#f29cd4",
  lilac: "#c0acff",
  red: "#ff9d91",
  neutral: "#b1b8c5",
  stalled: "#b2b8c1",
  /** Forwarded route label (ember family). */
  accentText: "#ffa061",
} as const;

/** Light mobile palette (for OG images, QR, emails). */
export const light = {
  bg: "#f6f5f2",
  surface: "#ffffff",
  ink: "#15171c",
  inkMuted: "#4f5663",
  accent: "#f07a2a",
  accentText: "#a8460b",
  cat: {
    blue: "#1b59b8",
    jade: "#096b44",
    pink: "#a63a7f",
    lilac: "#6448cc",
    sand: "#7f5c0e",
    cyan: "#08687a",
    red: "#a8282a",
    neutral: "#5a6372",
    stalled: "#5e646e",
  },
} as const;

/**
 * Materials (globals.css "Materials", docs/DESIGN.md). The numbers the contrast tests use:
 * the field's two lights (colour + peak alpha over bg), the glass scrim (fill + alpha) and the
 * plate alpha (white on dark, over whatever is under it). Keep in sync with globals.css.
 */
export const materials = {
  board: {
    /** Peak colour of each field light (the gradient centre, its brightest point). */
    fieldLights: [
      { rgb: "255 122 48", hex: "#ff7a30", alpha: 0.25 },
      // Board only: the shared dark theme's violet and blue lights become a faint warm neutral.
      { rgb: "232 214 190", hex: "#e8d6be", alpha: 0.06 },
      { rgb: "232 214 190", hex: "#e8d6be", alpha: 0.05 },
    ],
    /** The brief page's only tint (data-field="neutral"): every light is this warm neutral. */
    fieldWarm: { rgb: "232 214 190", hex: "#e8d6be", alpha: 0.06 },
    glass: { rgb: "14 16 22", hex: "#0e1016", alpha: 0.68 },
    glassSolid: "#14161d",
    /**
     * Primary button: clear glass (fill alpha, hover alpha), its orange text and edge, and the
     * reduced-transparency fill. Hover (pointer devices): brighter ink and an ember wash over the fill.
     */
    primary: {
      fill: { rgb: "14 16 20", hex: "#0e1014", alpha: 0.35 },
      hoverAlpha: 0.5,
      ink: "#ffa86b",
      inkHover: "#ffc29a",
      hoverWash: { rgb: "255 168 107", hex: "#ffa86b", alpha: 0.08 },
      solid: "#1c1f26",
      sheenAlpha: 0.06,
    },
    /** Dark plates get no sheen fill (text on plates holds 7:1 with no headroom); light comes from the 1px top edge. */
    plateSheenAlpha: 0,
    /** White sheen at the glass's top-left corner (its brightest point). */
    sheenAlpha: 0.035,
    /** Plate on the glass (answer cards, chips): white at this alpha. */
    plateAlpha: 0.04,
    /** Status pills and chips inside the glass sheet use this tint (the sheet sets --tint). */
    sheetTint: 0.07,
    /** Text on the bare field over a light sits on this scrim (the paths list under the map). */
    scrim: { rgb: "9 11 15", hex: "#090b0f", alpha: 0.72 },
  },
  light: {
    fieldLights: [
      { rgb: "255 140 70", hex: "#ff8c46", alpha: 0.22 },
      { rgb: "160 130 255", hex: "#a082ff", alpha: 0.18 },
      { rgb: "90 160 255", hex: "#5aa0ff", alpha: 0.2 },
    ],
    glass: { rgb: "255 255 255", hex: "#ffffff", alpha: 0.78 },
    glassSolid: "#fbfbfc",
    /** Primary button: clear glass with orange text and edge; solid fill for reduced transparency. */
    primary: {
      fill: { rgb: "255 255 255", hex: "#ffffff", alpha: 0.4 },
      hoverAlpha: 0.6,
      ink: "#b83c0a",
      inkHover: "#a8380a",
      hoverWash: { rgb: "184 60 10", hex: "#b83c0a", alpha: 0.05 },
      solid: "#ffffff",
    },
    /** Plate (answer rows, options) on the field: white at this alpha. */
    plateAlpha: 0.62,
    fieldWarm: { rgb: "196 178 150", hex: "#c4b296", alpha: 0.16 },
  },
} as const;

/**
 * The Bridge mark's ember (the logo's lit half of the arc): light at you, deep at the brand.
 * The route map draws answered paths and the brand disc with it, so a lit route reads as the logo.
 */
export const ember = {
  light: "#ffc08f",
  mid: "#ff8f45",
  deep: "#d8561c",
  /** The brand's soft halo: mid ember at this alpha in the centre, fading to 0. */
  haloAlpha: 0.55,
} as const;

/** Map only: a path that is asked but not passed on yet. A faint warm neutral, not ember. */
export const mapWarmNeutral = "#c9b8a3";

/** Route status colours on the map (SVG). The status pills keep routeStatusColor (icon + word). */
export const mapStatusColor: Record<RouteStatus | "idle", string> = {
  pending: mapWarmNeutral,
  forwarded: ember.mid,
  answered: ember.mid,
  stalled: board.cat.stalled,
  rerouted: board.cat.cyan,
  idle: board.cat.neutral,
};

export const routeStatusColor: Record<RouteStatus, string> = {
  pending: board.cat.neutral,
  forwarded: board.accent,
  answered: board.cat.jade,
  stalled: board.cat.stalled,
  rerouted: board.cat.cyan,
};

/** One alarm colour: only Contradicted is red; Consistent and Unverified are neutral (icon + word tell them apart). */
export const claimStatusColor: Record<ClaimStatus, string> = {
  consistent: board.cat.neutral,
  contradicted: board.cat.red,
  unverified: board.cat.neutral,
};

export const evidenceColor: Record<EvidenceType, string> = {
  email: board.cat.blue,
  invoice: board.cat.jade,
  post: board.cat.pink,
  answer: board.cat.lilac,
  // Managers feature: neutral grey (icon + "Contract" label tell it apart; no new hue).
  contract: board.cat.neutral,
};

export const tieColor: Record<TieType, string> = {
  shared_buyers: board.cat.jade,
  email: board.cat.blue,
  community: board.cat.pink,
  contact: board.cat.lilac,
  met: board.cat.sand,
};

/** Human labels. Never show a status by colour alone. */
export const routeStatusLabel: Record<RouteStatus, string> = {
  pending: "Pending",
  forwarded: "Forwarded",
  answered: "Answered",
  stalled: "Stalled",
  rerouted: "Rerouted",
};
export const claimStatusLabel: Record<ClaimStatus, string> = {
  consistent: "Consistent",
  contradicted: "Contradicted",
  unverified: "Unverified",
};
export const evidenceLabel: Record<EvidenceType, string> = {
  email: "Email",
  invoice: "Invoice",
  post: "Paid post",
  answer: "Answer",
  contract: "Contract",
};
export const tieLabel: Record<TieType, string> = {
  shared_buyers: "Shared buyers",
  email: "Emailed",
  community: "Community",
  contact: "Contact",
  met: "Met in person",
};
/** Tie strength in plain words (the board never shows raw tie weights). */
export type TieStrength = "strong" | "medium" | "weak";
export const tieStrengthLabel: Record<TieStrength, string> = { strong: "strong tie", medium: "medium tie", weak: "weak tie" };
/** Weight 0..1 to a word: >= 0.75 strong (met, emailed often), >= 0.45 medium, else weak. */
export function tieStrength(weight: number): TieStrength {
  return weight >= 0.75 ? "strong" : weight >= 0.45 ? "medium" : "weak";
}
export const briefKindLabel: Record<BriefKind, string> = {
  ask_for: "Ask for",
  avoid: "Avoid",
  contact: "Contact",
  opener: "Opener",
  red_flag: "Red flag",
};

/** Motion. Durations in ms; easings as CSS strings and as bezier tuples. */
export const motion = {
  duration: {
    instant: 120,
    fast: 180,
    base: 280,
    slow: 420,
    path: 600,
    arrive: 1200,
    stall: 400,
    rerouteDelay: 250,
    stagger: 140,
  },
  easing: {
    standard: "cubic-bezier(0.2, 0, 0, 1)",
    enter: "cubic-bezier(0.05, 0.7, 0.1, 1)",
    exit: "cubic-bezier(0.3, 0, 0.8, 0.15)",
    draw: "cubic-bezier(0.65, 0, 0.35, 1)",
  },
  bezier: {
    standard: [0.2, 0, 0, 1],
    enter: [0.05, 0.7, 0.1, 1],
    exit: [0.3, 0, 0.8, 0.15],
    draw: [0.65, 0, 0.35, 1],
  },
} as const;

/** Evaluate a cubic-bezier easing at t in [0,1] (for canvas tweens). */
export function ease(curve: readonly [number, number, number, number], t: number): number {
  const [x1, y1, x2, y2] = curve;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Solve x(s) = t with Newton steps, then return y(s).
  let s = t;
  for (let i = 0; i < 8; i++) {
    const x = 3 * (1 - s) ** 2 * s * x1 + 3 * (1 - s) * s ** 2 * x2 + s ** 3 - t;
    const dx = 3 * (1 - s) ** 2 * x1 + 6 * (1 - s) * s * (x2 - x1) + 3 * s ** 2 * (1 - x2);
    if (Math.abs(dx) < 1e-6) break;
    s = Math.min(1, Math.max(0, s - x / dx));
  }
  return 3 * (1 - s) ** 2 * s * y1 + 3 * (1 - s) * s ** 2 * y2 + s ** 3;
}

/** True when the user asked for reduced motion. Safe on the server (false). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Graph styling for the board's SVG route map (src/components/board/GraphMap.tsx).
 * Sizes are screen pixels. Some fields (fit, node radius, leader lines) date from
 * the earlier force-layout canvas and are no longer read by the map.
 */
export const graph = {
  background: board.bg,
  /** The canvas is see-through: the map sits straight on the ambient field, no box around it. */
  canvasBackground: "rgba(0,0,0,0)",
  node: {
    radius: { context: 5, person: 7, insider: 10, requester: 12 },
    fill: board.raised,
    stroke: board.lineStrong,
    strokeWidth: 1.5,
    requesterFill: board.ink,
    insiderRing: board.accent,
    insiderRingWidth: 2.5,
    /** Nodes grow with zoom up to this scale, then hold their screen size (no giant discs when the camera fits a small cast). */
    maxScale: 1.4,
  },
  /** Camera: fit the named cast with label-sized padding (screen px) on every phase change. */
  fit: {
    minZoom: 0.4,
    maxZoom: 3,
    /** Screen px beyond a label on the left/right; a third of it above/below. */
    margin: 16,
    /** Screen px kept clear: the route-status legend sits along the bottom-left of the map panel. */
    inset: { top: 8, right: 8, bottom: 56, left: 8 },
  },
  label: {
    font: "600 18px var(--font-sans-face), system-ui, sans-serif",
    fontFallback: "600 18px system-ui, sans-serif",
    size: 18,
    color: board.ink,
    mutedColor: board.inkMuted,
    haloColor: board.bg,
    haloWidth: 4,
    offsetY: 8,
    /** Screen px a label keeps clear of any other node's disc and ring (no name touching a neighbour). */
    clearance: 6,
    /** Hairline from a node to a label that had to move away from it (collision avoidance). */
    leaderColor: board.lineStrong,
    leaderWidth: 1.5,
  },
  edge: {
    context: { color: "#2a303b", width: 1 },
    /** Pending (asked, not passed on yet): a faint warm neutral, 4 px, no glow. Ember is kept for paths that move. */
    pending: { color: mapWarmNeutral, width: 4, alpha: 0.6 },
    /** Forwarded (in flight): ember, the only line that glows, with moving dots. */
    path: { color: ember.mid, width: 6, glow: 14 },
    /** Answered: the lit half of the bridge. Solid ember (light to deep, left to right), the thickest line, no dots. */
    answered: { color: ember.mid, width: 8, gradient: [ember.light, ember.mid, ember.deep] as const },
    /** Stalled: full-strength grey, 4 px, long dashes, so it reads at 5 m. */
    stalled: { color: board.cat.stalled, width: 4, dash: [10, 8] as number[] },
    rerouted: { color: board.cat.cyan, width: 2, dash: [2, 8] as number[], alpha: 0.6 },
    /** A path still open when the brief is ready: no longer needed, so it goes quiet (thin, grey, dotted). */
    idle: { color: board.cat.neutral, width: 2, dash: [2, 6] as number[], alpha: 0.6 },
    /** Light ember dots on the ember line, so they read as moving, not as part of the stroke. */
    particle: { color: ember.light, width: 4, speed: 0.012, count: 2 },
    /** Dark casing drawn under every lit path so it separates from crossing context edges. */
    casing: { color: board.bg, extra: 4 },
  },
  focus: {
    /** Non-path nodes and edges fade to this alpha when a path is focused. */
    dimAlpha: 0.18,
    hoverRing: board.ink,
  },
} as const;
