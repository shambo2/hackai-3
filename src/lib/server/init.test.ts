import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getLlmRuntime, resetLlmRuntime, SqliteLlmCache } from "@/lib/llm";
import { closeDb } from "@/lib/db/connection";
import { initServer, resetServerInitForTests } from "./init";

let dir: string;
const prevPath = process.env.DATABASE_PATH;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-init-"));
  process.env.DATABASE_PATH = path.join(dir, "app.db");
  closeDb();
  resetServerInitForTests();
  resetLlmRuntime();
});

afterEach(() => {
  closeDb();
  resetServerInitForTests();
  resetLlmRuntime();
  if (prevPath === undefined) delete process.env.DATABASE_PATH;
  else process.env.DATABASE_PATH = prevPath;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("initServer", () => {
  it("opens the DB and installs a SQLite LLM cache once", () => {
    const db = initServer();
    const cache = getLlmRuntime().cache;
    expect(cache).toBeInstanceOf(SqliteLlmCache);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='llm_cache'").all();
    expect(tables).toHaveLength(1);

    expect(initServer()).toBe(db);
    expect(getLlmRuntime().cache).toBe(cache); // idempotent: same instance
  });

  it("reinstalls the cache if the LLM runtime was reset (HMR)", () => {
    initServer();
    const cache = getLlmRuntime().cache;
    resetLlmRuntime();
    expect(getLlmRuntime().cache).not.toBe(cache);
    initServer();
    expect(getLlmRuntime().cache).toBe(cache);
  });
});
