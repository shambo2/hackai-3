import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { cacheKey, canonicalJson, MemoryLlmCache, SqliteLlmCache } from "./cache";

describe("cache key", () => {
  it("is independent of object key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } })).toBe(
      canonicalJson({ a: { c: [3, { e: 2, f: 1 }], d: 2 }, b: 1 }),
    );
    expect(cacheKey("x", "m", "v1", { a: 1, b: 2 })).toBe(cacheKey("x", "m", "v1", { b: 2, a: 1 }));
  });

  it("changes with call, model, prompt version and input", () => {
    const k = cacheKey("x", "m", "v1", { a: 1 });
    expect(cacheKey("y", "m", "v1", { a: 1 })).not.toBe(k);
    expect(cacheKey("x", "m2", "v1", { a: 1 })).not.toBe(k);
    expect(cacheKey("x", "m", "v2", { a: 1 })).not.toBe(k);
    expect(cacheKey("x", "m", "v1", { a: 2 })).not.toBe(k);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("MemoryLlmCache", () => {
  it("round-trips values and isolates them from mutation", async () => {
    const c = new MemoryLlmCache();
    const v = { items: [1] };
    await c.set("k", v);
    v.items.push(2);
    expect(await c.get("k")).toEqual({ items: [1] });
    expect(await c.get("missing")).toBeUndefined();
  });
});

describe("SqliteLlmCache", () => {
  it("creates the table, stores and upserts values", async () => {
    const db = new Database(":memory:");
    const c = new SqliteLlmCache(db);
    await c.set("k1", { a: 1 }, { call: "parseTarget", model: "m" });
    expect(await c.get("k1")).toEqual({ a: 1 });
    await c.set("k1", { a: 2 }, { call: "parseTarget", model: "m" });
    expect(await c.get("k1")).toEqual({ a: 2 });
    expect(await c.get("nope")).toBeUndefined();
    const row = db.prepare("SELECT call, model, created_at FROM llm_cache WHERE key = 'k1'").get() as {
      call: string;
      model: string;
      created_at: string;
    };
    expect(row.call).toBe("parseTarget");
    expect(row.model).toBe("m");
    expect(row.created_at).toMatch(/^\d{4}-/);
    // a second instance on the same db must not fail (CREATE TABLE IF NOT EXISTS)
    expect(() => new SqliteLlmCache(db)).not.toThrow();
    db.close();
  });
});
