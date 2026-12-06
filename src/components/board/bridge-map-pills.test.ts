/**
 * QA (fix/bridge-map): Answered pills are ember like the map. The pill still tells Answered from
 * Forwarded by its icon and word (never colour alone), and the map's brand line stays faint for
 * asked-only paths.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { board, routeStatusColor, routeStatusLabel } from "@/components/ui";
import { StatusPill } from "@/components/ui/StatusPill";
import { strokeFor } from "./graph-style";

const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");

function decls(name: string): string[] {
  const re = new RegExp(`${name}\\s*:\\s*([^;]+);`, "g");
  return [...css.matchAll(re)].map((m) => m[1].trim());
}

describe("Answered pill is ember (bridge map)", () => {
  it("every --route-answered declaration is var(--accent-text), same as --route-forwarded, never jade", () => {
    const ans = decls("--route-answered");
    expect(ans.length).toBeGreaterThan(0);
    for (const v of ans) expect(v).toBe("var(--accent-text)");
    for (const v of decls("--route-forwarded")) expect(v).toBe("var(--accent-text)");
    expect(ans.join(" ")).not.toMatch(/jade/);
  });

  it("routeStatusColor.answered is the board accent, not jade", () => {
    expect(routeStatusColor.answered).toBe(board.accent);
    expect(routeStatusColor.answered).not.toBe(board.cat.jade);
  });

  it("Answered and Forwarded pills share the colour but differ by word and icon", () => {
    const a = renderToStaticMarkup(h(StatusPill, { status: "answered" }));
    const f = renderToStaticMarkup(h(StatusPill, { status: "forwarded" }));
    expect(a).toContain("var(--route-answered)");
    expect(f).toContain("var(--route-forwarded)");
    expect(routeStatusLabel.answered).not.toBe(routeStatusLabel.forwarded);
    expect(a).toContain(routeStatusLabel.answered);
    expect(f).toContain(routeStatusLabel.forwarded);
    // Icon markup differs (strip the status-specific attributes and words first).
    const strip = (s: string) =>
      s.replace(/data-status="[^"]*"/g, "").replace(/var\(--route-[a-z]+\)/g, "").replace(routeStatusLabel.answered, "").replace(routeStatusLabel.forwarded, "");
    expect(strip(a)).not.toBe(strip(f));
  });
});

describe("brand line (insider's record) on the bridge map", () => {
  it("is faint (0.35) for pending, idle and rerouted; 0.6 for forwarded, answered, stalled; never a gradient", () => {
    for (const s of ["pending", "rerouted"] as const) expect(strokeFor(s, "brand", false).alpha).toBe(0.35);
    expect(strokeFor("forwarded", "brand", true).alpha).toBe(0.35); // closed + open = idle
    for (const s of ["forwarded", "answered", "stalled"] as const) expect(strokeFor(s, "brand", false).alpha).toBe(0.6);
    for (const s of ["pending", "forwarded", "answered", "stalled", "rerouted"] as const)
      expect(strokeFor(s, "brand", false)).toMatchObject({ gradient: false, dash: "2 7", width: 2 });
  });

  it("a closed board quiets open hops but keeps answered lit with the gradient", () => {
    expect(strokeFor("pending", "hop", true)).toMatchObject({ dash: "2 7", gradient: false });
    expect(strokeFor("forwarded", "hop", true)).toMatchObject({ dash: "2 7", gradient: false, glow: false });
    expect(strokeFor("answered", "hop", true)).toMatchObject({ gradient: true, dash: undefined });
  });
});
