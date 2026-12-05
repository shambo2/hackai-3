import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { LlmError } from "./errors";
import { ensureDbDir, formatCliError, runCli } from "./warm-cli";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
  process.exitCode = undefined;
});

describe("llm:warm CLI", () => {
  it("ensureDbDir creates a missing parent folder so SQLite can open the file", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "warm-cli-"));
    tmpDirs.push(root);
    const dbPath = path.join(root, "nested", "deeper", "app.db");
    ensureDbDir(dbPath);
    const db = new Database(dbPath);
    db.close();
    expect(fs.existsSync(dbPath)).toBe(true);
    expect(() => ensureDbDir(":memory:")).not.toThrow();
  });

  it("runCli turns any failure into one clean line and exit code 1", async () => {
    const lines: string[] = [];
    await runCli(async () => {
      throw new TypeError("Cannot open database because the directory does not exist\n    at Database (x.js:1:1)");
    }, (l) => lines.push(l));
    expect(lines).toEqual(["[llm:warm] failed: TypeError: Cannot open database because the directory does not exist"]);
    expect(process.exitCode).toBe(1);
  });

  it("runCli leaves the exit code alone on success", async () => {
    const lines: string[] = [];
    await runCli(async () => {}, (l) => lines.push(l));
    expect(lines).toEqual([]);
    expect(process.exitCode).toBeUndefined();
  });

  it("formatCliError never prints a key value, only the variable name", () => {
    const key = "sk-or-v1-" + "FAKE".repeat(10) // built at runtime so secret scanners stay quiet;
    const env = { OPENROUTER_API_KEY: key };
    const msg = formatCliError(new Error(`401 bad key ${key} (Authorization: Bearer ${key})`), env);
    expect(msg).not.toContain(key);
    expect(msg).not.toContain("thisIsAFakeKey");
    expect(formatCliError(new Error("leaked sk-abcdefghijklmnop"), {})).not.toContain("abcdefghijklmnop");
    const missing = formatCliError(new LlmError("config", "OPENROUTER_API_KEY is not set"), {});
    expect(missing).toContain("OPENROUTER_API_KEY");
    expect(missing.split("\n")).toHaveLength(1);
  });
});
