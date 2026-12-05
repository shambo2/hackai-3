/**
 * QA: the server-only boundary. No "use client" module may (transitively) import the DB,
 * the LLM layer's server entry points, src/lib/server, or node-only packages. Static scan
 * of import/export specifiers; resolves "@/..." and relative paths.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "..");
const EXTS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function specifiers(file: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const re = /(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;
  const out: string[] = [];
  for (const m of src.matchAll(re)) {
    // Type-only imports are erased; they cannot pull server code into the bundle.
    if (/^(?:import|export)\s+type\s/.test(m[0])) continue;
    out.push(m[1] ?? m[2]);
  }
  return out;
}

function resolveLocal(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of EXTS) if (fs.existsSync(base + ext)) return base + ext;
  return null;
}

const FORBIDDEN_LOCAL = [
  path.join(SRC, "lib", "db") + path.sep,
  path.join(SRC, "lib", "server") + path.sep,
  path.join(SRC, "lib", "llm", "index.ts"),
  path.join(SRC, "lib", "llm", "client.ts"),
  path.join(SRC, "lib", "llm", "config.ts"),
  path.join(SRC, "lib", "llm", "engine.ts"),
];
const FORBIDDEN_PKG = /^(server-only|better-sqlite3|openai|node:|fs$|path$|crypto$)/;

/** Returns every forbidden reach from `entry`, as "a -> b -> target". */
function violations(entry: string): string[] {
  const bad: string[] = [];
  const seen = new Set<string>();
  const stack: Array<{ file: string; trail: string[] }> = [{ file: entry, trail: [] }];
  while (stack.length) {
    const { file, trail } = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const here = [...trail, path.relative(SRC, file)];
    for (const spec of specifiers(file)) {
      if (FORBIDDEN_PKG.test(spec)) {
        bad.push([...here, spec].join(" -> "));
        continue;
      }
      const target = resolveLocal(file, spec);
      if (!target) continue;
      if (FORBIDDEN_LOCAL.some((f) => (f.endsWith(path.sep) ? target.startsWith(f) : target === f))) {
        bad.push([...here, path.relative(SRC, target)].join(" -> "));
        continue;
      }
      stack.push({ file: target, trail: here });
    }
  }
  return bad;
}

const clientFiles = walk(SRC).filter((f) => /^\s*["']use client["']/.test(fs.readFileSync(f, "utf8")));

describe("server-only boundary", () => {
  it("finds the client components (scanner sanity)", () => {
    expect(clientFiles.length).toBeGreaterThan(0);
  });

  it("the scanner does detect a server reach (positive control)", () => {
    expect(violations(path.join(SRC, "lib", "llm", "warm.ts")).length).toBeGreaterThan(0);
  });

  it.each(clientFiles.map((f) => [path.relative(SRC, f), f]))("%s imports no server module", (_rel, file) => {
    expect(violations(file)).toEqual([]);
  });

  it("guarded server entry points start with import \"server-only\"", () => {
    for (const rel of ["lib/db/index.ts", "lib/db/connection.ts", "lib/llm/index.ts", "lib/llm/client.ts", "lib/llm/config.ts", "lib/server/init.ts"]) {
      const first = fs.readFileSync(path.join(SRC, rel), "utf8").split("\n").find((l) => l.trim() && !l.trim().startsWith("//"));
      expect(first?.trim(), rel).toMatch(/^import ["']server-only["'];?$/);
    }
  });
});
