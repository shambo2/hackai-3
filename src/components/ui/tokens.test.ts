import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { board, ease, light, motion } from "./tokens";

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

  it("keeps graph strokes at >= 3:1 against the board background", () => {
    expect(contrast(board.lineStrong, board.bg)).toBeGreaterThanOrEqual(3);
    expect(contrast(board.cat.stalled, board.bg)).toBeGreaterThanOrEqual(3);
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
