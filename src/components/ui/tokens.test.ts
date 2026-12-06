import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { board, boardLabel, claimStatusColor, ease, graph, light, materials, motion, tieStrength } from "./tokens";

const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8").toLowerCase();

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** fg drawn at `alpha` over bg, composited in sRGB (what color-mix(c x%, transparent) does). */
function over(fg: string, alpha: number, bg: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  return (
    "#" +
    [1, 3, 5]
      .map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

/** The --tint percentage per theme, read from globals.css. */
const tints = [...css.matchAll(/--tint:\s*(\d+)%/g)].map((m) => Number(m[1]) / 100);
const lightTint = tints[0];
const darkTint = Math.max(...tints);

describe("design tokens", () => {
  it("mirrors every canvas colour in globals.css", () => {
    const all = [...Object.values(board.cat), ...Object.values(light.cat), board.bg, board.surface, board.ink, board.accent, light.bg, light.ink, light.accentText];
    for (const hex of all) expect(css, hex).toContain(hex);
  });

  it("mirrors motion durations in globals.css", () => {
    expect(css).toContain(`--dur-path: ${motion.duration.path}ms`);
    expect(css).toContain(`--dur-arrive: ${motion.duration.arrive}ms`);
    expect(css).toContain(`--stagger: ${motion.duration.stagger}ms`);
  });

  it("meets WCAG AA 4.5:1 for every board text colour on board surfaces", () => {
    const fgs = [board.ink, board.inkMuted, board.inkSubtle, board.accent, ...Object.values(board.cat)];
    for (const bg of [board.bg, board.surface, board.raised])
      for (const fg of fgs) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("meets WCAG AA 4.5:1 for light text colours on light surfaces", () => {
    const fgs = [light.ink, light.inkMuted, light.accentText, ...Object.values(light.cat)];
    for (const bg of [light.bg, light.surface])
      for (const fg of fgs) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("every hue reads as text on its own tint-bg pill (light, 4.5:1)", () => {
    expect(lightTint).toBeGreaterThan(0);
    const fgs = { ...light.cat, accentText: light.accentText };
    for (const bg of [light.bg, light.surface])
      for (const [name, fg] of Object.entries(fgs)) {
        const pill = over(fg, lightTint, bg);
        expect(contrast(fg, pill), `${name} ${fg} on tint over ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("every hue reads as text on its own tint-bg pill (board, 4.5:1)", () => {
    const fgs = { ...board.cat, accent: board.accent };
    for (const bg of [board.bg, board.surface, board.raised])
      for (const [name, fg] of Object.entries(fgs)) {
        const pill = over(fg, darkTint, bg);
        expect(contrast(fg, pill), `${name} ${fg} on tint over ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
  });

  it("danger text holds 4.5:1 on the contradicted flag-row wash (7 %)", () => {
    expect(contrast(light.ink, over(light.cat.red, 0.07, light.surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light.cat.red, over(light.cat.red, 0.07, light.surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(board.cat.red, over(board.cat.red, 0.07, board.surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(board.inkMuted, over(board.cat.red, 0.07, board.surface))).toBeGreaterThanOrEqual(4.5);
  });

  it("stacked tints inside a contradicted row (7 % wash, nested --tint 5 %) keep 4.5:1", () => {
    const nested = 0.05;
    for (const bg of [light.bg, light.surface]) {
      const row = over(light.cat.red, 0.07, bg);
      for (const [name, fg] of Object.entries({ ...light.cat, accentText: light.accentText }))
        expect(contrast(fg, over(fg, nested, row)), `light ${name} in red row over ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light.inkMuted, row)).toBeGreaterThanOrEqual(4.5);
    }
    for (const bg of [board.bg, board.surface, board.raised]) {
      const row = over(board.cat.red, 0.07, bg);
      for (const [name, fg] of Object.entries(board.cat))
        expect(contrast(fg, over(fg, nested, row)), `board ${name} in red row over ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("board secondary text reaches 7:1 for the projector", () => {
    for (const bg of [board.bg, board.surface, board.raised]) {
      expect(contrast(board.inkSubtle, bg), `ink-subtle on ${bg}`).toBeGreaterThanOrEqual(7);
      expect(contrast(board.inkMuted, bg), `ink-muted on ${bg}`).toBeGreaterThanOrEqual(7);
    }
  });

  it("board labels (status pills, chips, evidence, claim tags) reach 7:1 for the projector", () => {
    for (const hex of Object.values(boardLabel)) expect(css, hex).toContain(hex);
    for (const bg of [board.bg, board.surface, board.raised])
      for (const [name, fg] of Object.entries(boardLabel)) {
        expect(contrast(fg, bg), `${name} on ${bg}`).toBeGreaterThanOrEqual(7);
        expect(contrast(fg, over(fg, darkTint, bg)), `${name} on its tint over ${bg}`).toBeGreaterThanOrEqual(6.2);
        if (bg !== board.raised) expect(contrast(fg, over(fg, darkTint, bg)), `${name} on its tint over ${bg}`).toBeGreaterThanOrEqual(7);
      }
  });

  it("board avatar initials stay at 7:1 on the lifted label hues", () => {
    for (const hue of ["blue", "jade", "pink", "lilac", "sand", "cyan"] as const)
      expect(contrast(board.ink, over(boardLabel[hue], 0.24, board.raised)), `board ${hue}`).toBeGreaterThanOrEqual(7);
  });

  it("avatar initials (ink on a 24 % hue fill) reach 7:1", () => {
    for (const hue of ["blue", "jade", "pink", "lilac", "sand", "cyan"] as const) {
      expect(contrast(board.ink, over(board.cat[hue], 0.24, board.raised)), `board ${hue}`).toBeGreaterThanOrEqual(7);
      expect(contrast(light.ink, over(light.cat[hue], 0.24, light.surface)), `light ${hue}`).toBeGreaterThanOrEqual(7);
    }
  });

  it("the popover overlay separates from raised and keeps text contrast", () => {
    expect(css).toContain(`--overlay: ${board.overlay}`);
    expect(contrast(board.overlay, board.raised)).toBeGreaterThan(1.1);
    expect(contrast(board.ink, board.overlay)).toBeGreaterThanOrEqual(7);
    expect(contrast(board.inkSubtle, board.overlay)).toBeGreaterThanOrEqual(4.5);
  });

  it("never fades text with opacity (only disabled controls and decorative avatars/lines/meters)", () => {
    const dir = path.resolve(__dirname);
    const allowed = [/disabled:opacity-45/, /has-\[:disabled\]:opacity-50/, /status === "rerouted" && "opacity-60"/, /opacity: s <= steps \? 1 : 0\.5/];
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
      const src = readFileSync(path.join(dir, f), "utf8");
      for (const line of src.split(String.fromCharCode(10)).filter((l) => /opacity/.test(l)))
        expect(allowed.some((re) => re.test(line)), `${f}: ${line.trim()}`).toBe(true);
    }
  });

  it("arrive glow ends on the element's own background (no transparent end frame, not held after)", () => {
    const start = css.indexOf("@keyframes w-glow");
    const glow = css.slice(start, css.indexOf("@keyframes", start + 1));
    expect(glow).not.toContain("transparent");
    expect(glow).not.toMatch(/(^|\s)(100%|to)\s*\{/);
    const uses = css.match(/w-glow var\([^;]*;/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) {
      expect(u).toContain("backwards");
      expect(u).not.toMatch(/(both|forwards)/);
    }
  });

  it("stalled keyframe desaturates only (no opacity on stalled text)", () => {
    const stall = css.slice(css.indexOf("@keyframes w-stall"), css.indexOf("}", css.indexOf("to {", css.indexOf("@keyframes w-stall"))));
    expect(stall).not.toContain("opacity");
  });

  it("keeps graph strokes at >= 3:1 against the board background", () => {
    expect(contrast(board.lineStrong, board.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(board.cat.stalled, board.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(light.cat.stalled, light.bg)).toBeGreaterThanOrEqual(3);
  });

  it("projector map: every lit path stroke >= 3:1 at its alpha, labels >= 7:1 (AAA) on the board", () => {
    const e = graph.edge;
    for (const st of [e.pending, e.path, e.answered, e.stalled, e.rerouted]) {
      const alpha = "alpha" in st ? st.alpha : 1;
      expect(contrast(over(st.color, alpha, board.bg), board.bg), st.color).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(graph.label.color, graph.label.haloColor)).toBeGreaterThanOrEqual(7);
    expect(contrast(graph.label.mutedColor, graph.label.haloColor)).toBeGreaterThanOrEqual(7);
    expect(contrast(graph.label.leaderColor, board.bg)).toBeGreaterThanOrEqual(3);
    // The lit path must out-shout context: wider and brighter than a context edge.
    expect(e.pending.width).toBeGreaterThanOrEqual(e.context.width * 4);
  });

  describe("the brief: neutral, one alarm colour", () => {
    it("only Contradicted is red; Consistent and Unverified are the neutral grey", () => {
      expect(claimStatusColor.contradicted).toBe(board.cat.red);
      expect(claimStatusColor.consistent).toBe(board.cat.neutral);
      expect(claimStatusColor.unverified).toBe(board.cat.neutral);
      const semantic = css.slice(css.indexOf("/* claim status"), css.indexOf("/* evidence type */"));
      expect(semantic).toContain("--claim-contradicted: var(--cat-red)");
      expect(semantic).toContain("--claim-consistent: var(--cat-neutral)");
      expect(semantic).toContain("--claim-unverified: var(--cat-neutral)");
    });

    it("neutral pills and the red Contradicted pill read at AA on the brief (text 4.5:1 on their tint)", () => {
      const lightRed = light.cat.red;
      for (const [fg, bg] of [
        [boardLabel.neutral, board.bg],
        [boardLabel.red, board.bg],
        [boardLabel.neutral, board.surface],
        [boardLabel.red, board.surface],
        [light.cat.neutral, light.surface],
        [lightRed, light.surface],
      ] as const) {
        expect(contrast(fg, over(fg, darkTint, bg)), `${fg} pill over ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
      // Grey citation chips: ink-muted on its own tint, at rest; full ink on hover/focus.
      expect(contrast(board.inkMuted, over(board.inkMuted, darkTint, board.surface))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light.inkMuted, over(light.inkMuted, lightTint, light.surface))).toBeGreaterThanOrEqual(4.5);
    });

    it("no violet or blue light behind the brief: the board field keeps ember plus a warm neutral, the brief page is all warm neutral", () => {
      const boardBlock = css.slice(css.indexOf("/* projector label tier"), css.indexOf("@media (min-width: 1680px)"));
      expect(boardBlock).toContain("--field-2: rgb(232 214 190 / 0.06)");
      expect(boardBlock).toContain("--field-3: rgb(232 214 190 / 0.05)");
      for (const f of materials.board.fieldLights.slice(1)) expect(f.hex).toBe("#e8d6be");
      const neutral = css.slice(css.indexOf('[data-theme][data-field="neutral"]'));
      for (const n of [1, 2, 3]) expect(neutral.slice(0, neutral.indexOf("}"))).toContain(`--field-${n}: var(--field-warm)`);
      expect(css).toContain(`--field-warm: rgb(${materials.board.fieldWarm.rgb} / ${materials.board.fieldWarm.alpha})`);
      expect(css).toContain(`--field-warm: rgb(${materials.light.fieldWarm.rgb} / ${materials.light.fieldWarm.alpha})`);
      // The warm tint barely moves the page: text keeps 7:1 on the board and AA on light.
      for (const fg of [board.ink, board.inkMuted, board.inkSubtle])
        expect(contrast(fg, over(materials.board.fieldWarm.hex, materials.board.fieldWarm.alpha, board.bg))).toBeGreaterThanOrEqual(7);
      expect(contrast(light.inkMuted, over(materials.light.fieldWarm.hex, materials.light.fieldWarm.alpha, light.bg))).toBeGreaterThanOrEqual(4.5);
    });
  });

  describe("materials: glass, plates and the ambient field", () => {
    const b = materials.board;
    const l = materials.light;
    // Each field light at its peak over the page background: the brightest the field gets.
    const boardPeaks = [board.bg, ...b.fieldLights.map((f) => over(f.hex, f.alpha, board.bg))];
    const lightPeaks = [light.bg, ...l.fieldLights.map((f) => over(f.hex, f.alpha, light.bg))];
    // The glass scrim over every peak (blur averages the field, so a peak is the worst case), plus its sheen.
    const boardGlass = boardPeaks.flatMap((f) => {
      const g = over(b.glass.hex, b.glass.alpha, f);
      return [g, over("#ffffff", b.sheenAlpha, g)];
    });
    const boardText = { ink: board.ink, inkMuted: board.inkMuted, inkSubtle: board.inkSubtle, ...boardLabel };

    it("mirrors the material numbers in globals.css", () => {
      for (const f of [...b.fieldLights, ...l.fieldLights]) expect(css).toContain(`rgb(${f.rgb} / ${f.alpha})`);
      expect(css).toContain(`--glass-fill: rgb(${b.glass.rgb} / ${b.glass.alpha})`);
      expect(css).toContain(`--glass-fill: rgb(${l.glass.rgb} / ${l.glass.alpha})`);
      expect(css).toContain(`--glass-solid: ${b.glassSolid}`);
      expect(css).toContain(`--glass-solid: ${l.glassSolid}`);
      expect(css).toContain(`--plate: rgb(255 255 255 / ${b.plateAlpha})`);
      expect(css).toContain(`--plate: rgb(255 255 255 / ${l.plateAlpha})`);
      expect(css).toContain(`--scrim: rgb(${b.scrim.rgb} / ${b.scrim.alpha})`);
      expect(css).toContain(`rgb(255 255 255 / ${b.sheenAlpha})`);
    });

    it("board text on the glass sheet reaches 7:1 over every field light, and AA even over white", () => {
      for (const g of [...boardGlass, b.glassSolid])
        for (const [name, fg] of Object.entries(boardText)) {
          expect(contrast(fg, g), `${name} on glass ${g}`).toBeGreaterThanOrEqual(7);
          // Status pills and chips inside the sheet: the label on its own (sheet) tint.
          expect(contrast(fg, over(fg, b.sheetTint, g)), `${name} on its tint on glass ${g}`).toBeGreaterThanOrEqual(6.2);
        }
      const overWhite = over(b.glass.hex, b.glass.alpha, "#ffffff");
      expect(contrast(board.ink, overWhite)).toBeGreaterThanOrEqual(4.5);
    });

    it("board text on a plate on the glass (answer cards, chips) reaches 7:1", () => {
      for (const g of boardGlass) {
        const plate = over("#ffffff", b.plateAlpha, g);
        for (const [name, fg] of Object.entries(boardText)) {
          expect(contrast(fg, plate), `${name} on plate ${plate}`).toBeGreaterThanOrEqual(7);
          expect(contrast(fg, over(fg, b.sheetTint, plate)), `${name} on its tint on a plate ${plate}`).toBeGreaterThanOrEqual(6.2);
        }
      }
    });

    it("board text on the field: 7:1 on the bare background, and on the scrim over any light", () => {
      for (const [name, fg] of Object.entries(boardText)) {
        expect(contrast(fg, board.bg), `${name} on bg`).toBeGreaterThanOrEqual(7);
        for (const peak of boardPeaks) {
          const s = over(b.scrim.hex, b.scrim.alpha, peak);
          expect(contrast(fg, s), `${name} on scrim over ${peak}`).toBeGreaterThanOrEqual(7);
        }
      }
    });

    it("light text keeps AA on the light field, on plates, and on light glass over the field or mid grey", () => {
      const fgs = { ink: light.ink, inkMuted: light.inkMuted, accentText: light.accentText, ...light.cat };
      const backs = [
        ...lightPeaks,
        ...lightPeaks.map((f) => over("#ffffff", l.plateAlpha, f)),
        ...lightPeaks.map((f) => over(l.glass.hex, l.glass.alpha, f)),
        over(l.glass.hex, l.glass.alpha, "#808080"),
      ];
      for (const bg of backs)
        for (const [name, fg] of Object.entries(fgs)) expect(contrast(fg, bg), `${name} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    });

    it("map strokes hold 3:1 on the field (the canvas is see-through); labels keep their dark halo", () => {
      expect(graph.canvasBackground).toBe("rgba(0,0,0,0)");
      const e = graph.edge;
      for (const bg of boardPeaks)
        for (const st of [e.pending, e.path, e.answered, e.stalled, e.rerouted]) {
          const alpha = "alpha" in st ? st.alpha : 1;
          expect(contrast(over(st.color, alpha, bg), bg), `${st.color} on ${bg}`).toBeGreaterThanOrEqual(3);
        }
      expect(contrast(graph.label.color, graph.label.haloColor)).toBeGreaterThanOrEqual(7);
    });

    it("primary button: clear glass with orange text and edge, AA text over everything it sits on, solid fallback, no glow on dark", () => {
      // Light: clear white glass over the field's lights, light glass (the phone tray), white and mid grey.
      const lp = l.primary;
      expect(css).toContain(`--primary-fill: rgb(${lp.fill.rgb} / ${lp.fill.alpha})`);
      expect(css).toContain(`--primary-fill-hover: rgb(${lp.fill.rgb} / ${lp.hoverAlpha})`);
      expect(css).toContain(`--primary-ink: ${lp.ink}`);
      expect(css).toContain(`--primary-solid: ${lp.solid}`);
      const lightUnders = [...lightPeaks, ...lightPeaks.map((f) => over(l.glass.hex, l.glass.alpha, f)), "#ffffff", over(l.glass.hex, l.glass.alpha, "#808080")];
      for (const under of lightUnders)
        for (const a of [lp.fill.alpha, lp.hoverAlpha]) {
          const fill = over(lp.fill.hex, a, under);
          expect(contrast(lp.ink, fill), `light primary on ${fill}`).toBeGreaterThanOrEqual(4.5);
        }
      expect(contrast(lp.ink, lp.solid)).toBeGreaterThanOrEqual(4.5);
      // Dark and board: over the page, the glass sheet (each light) and the phone's dark field, with the top sheen.
      const bp = b.primary;
      expect(css).toContain(`--primary-fill: rgb(${bp.fill.rgb} / ${bp.fill.alpha})`);
      expect(css).toContain(`--primary-fill-hover: rgb(${bp.fill.rgb} / ${bp.hoverAlpha})`);
      expect(css).toContain(`--primary-ink: ${bp.ink}`);
      expect(css).toContain(`--primary-solid: ${bp.solid}`);
      const unders = [board.bg, "#0e1014", ...boardGlass, ...boardPeaks];
      for (const under of unders)
        for (const a of [bp.fill.alpha, bp.hoverAlpha]) {
          const fill = over(bp.fill.hex, a, under);
          for (const bg of [fill, over("#ffffff", bp.sheenAlpha, fill)])
            expect(contrast(bp.ink, bg), `dark primary on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      expect(contrast(bp.ink, bp.solid)).toBeGreaterThanOrEqual(4.5);
      // Clear glass in every theme (user, 2026-12-06): a white wash (smoked on dark), the orange lives in the text and the edge.
      expect(lp.fill.hex).toBe("#ffffff");
      expect(bp.fill.hex).toBe("#0e1014"); // smoked glass on dark
      expect(lp.fill.alpha).toBeLessThanOrEqual(0.5);
      expect(bp.fill.alpha).toBeLessThanOrEqual(0.5);
      expect(css).toContain(`--primary-edge: inset 0 0 0 1.5px ${lp.ink}`);
      expect(css).toContain(`--primary-edge: inset 0 0 0 1.5px ${bp.ink}`);
      // Dark edge: inset only (hairline + lit top), no outer glow that would out-shout the live ember.
      const darkEdge = css.slice(css.indexOf("--primary-edge: inset 0 0 0 1.5px #ffa86b")).split(";")[0];
      expect(darkEdge.length).toBeGreaterThan(20);
      expect(darkEdge.split("),").every((part) => part.includes("inset"))).toBe(true);
      // Reduced transparency swaps to the solid fill; more contrast drops the sheen for a 2px edge.
      const btn = css.slice(css.indexOf("@utility btn-primary"), css.indexOf("@utility liquid"));
      expect(btn).toContain("prefers-reduced-transparency: reduce");
      expect(btn).toContain("var(--primary-solid)");
      expect(btn).toContain("backdrop-filter: none");
      expect(btn).toContain("prefers-contrast: more");
      // No blur of its own (mostly on glass that already blurs; perf on the live board).
      expect(btn).not.toMatch(/backdrop-filter:\s*blur/);
      // Hover only on pointer devices (never sticks after a tap); more-contrast hover keeps the plain 2px edge.
      expect(btn.match(/@media \(hover: hover\)/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
      expect(btn).not.toMatch(/^\s{2}&:hover/m);
      const more = btn.slice(btn.indexOf("@media (prefers-contrast: more)"));
      expect(more).toContain("box-shadow: inset 0 0 0 2px var(--primary-ink-hover)");
      // The board's Share brief: a 2px edge through the extra-ring variables btn-primary reads.
      expect(btn).toContain("@utility btn-primary-strong");
      expect(btn).toContain("--primary-edge-extra: inset 0 0 0 2px var(--primary-ink)");
      // Hover stays AA: brighter (dark) or deeper (light) ink over the hover fill plus the ember wash.
      for (const [p, list] of [
        [lp, lightUnders],
        [bp, unders],
      ] as const) {
        expect(css).toContain(`--primary-ink-hover: ${p.inkHover}`);
        expect(css).toContain(`--primary-hover-wash: rgb(${p.hoverWash.rgb} / ${p.hoverWash.alpha})`);
        for (const under of list) {
          const bg = over(p.hoverWash.hex, p.hoverWash.alpha, over(p.fill.hex, p.hoverAlpha, under));
          expect(contrast(p.inkHover, bg), `primary hover on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("control edge (unpicked radio ring, input borders) holds 3:1 on a row over the dark field and on light", () => {
      expect(css).toContain(`--line-strong: ${board.controlLine}`);
      // Dark phone rows: plate-strong (white .08) over the page and over each field light's peak.
      const darkRows = [board.bg, "#0e1014", ...boardPeaks].map((f) => over("#ffffff", 0.08, f));
      for (const row of darkRows) expect(contrast(board.controlLine, row), `dark ring on ${row}`).toBeGreaterThanOrEqual(3);
      const lightRows = lightPeaks.map((f) => over("#ffffff", 0.85, f));
      // The light ring: the first --line-strong in globals.css (the light :root block).
      const lightRing = css.match(/--line-strong:\s*(#[0-9a-f]{6})/)![1];
      expect(lightRing).not.toBe(board.controlLine.toLowerCase());
      for (const row of lightRows) expect(contrast(lightRing, row), `light ring on ${row}`).toBeGreaterThanOrEqual(3);
    });

    it("plates: light ones carry a top-lit sheen; dark ones none, so board text keeps 7:1", () => {
      expect(css).toContain("--plate-sheen: linear-gradient(180deg, rgb(255 255 255 / 0.55)");
      expect(b.plateSheenAlpha).toBe(0);
      expect(css).toContain("--plate-sheen: none");
      for (const g of boardGlass) {
        const lit = over("#ffffff", b.plateSheenAlpha, over("#ffffff", b.plateAlpha, g));
        for (const [name, fg] of Object.entries(boardText)) expect(contrast(fg, lit), `${name} on lit plate ${lit}`).toBeGreaterThanOrEqual(7);
      }
    });

    it("glass has a solid fallback for reduced transparency and a real edge for more contrast", () => {
      const start = css.indexOf("@utility glass");
      const glass = css.slice(start, css.indexOf("@utility", start + 1));
      expect(glass).toContain("prefers-reduced-transparency: reduce");
      expect(glass).toContain("backdrop-filter: none");
      expect(glass).toContain("prefers-contrast: more");
      // Blur is never animated (GPU cost): no keyframe touches backdrop-filter.
      expect(css.match(/@keyframes[^@]*backdrop-filter/)).toBeNull();
      // The drifting field stops under reduced motion.
      const field = css.slice(css.indexOf("@utility field"), css.indexOf("@utility glass"));
      expect(field).toContain("prefers-reduced-motion: reduce");
    });
  });

  it("tie strength in words: strong >= 0.75, medium >= 0.45, else weak", () => {
    expect([1, 0.75, 0.74, 0.45, 0.44, 0.1].map(tieStrength)).toEqual(["strong", "strong", "medium", "medium", "weak", "weak"]);
  });

  it("accent button text is readable on the accent fill", () => {
    expect(contrast(board.accentInk, board.accent)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(board.accentInk, light.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it("ease() hits the endpoints and is monotonic", () => {
    expect(ease(motion.bezier.enter, 0)).toBe(0);
    expect(ease(motion.bezier.enter, 1)).toBe(1);
    let prev = 0;
    for (let t = 0.05; t < 1; t += 0.05) {
      const v = ease(motion.bezier.standard, t);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });
});
