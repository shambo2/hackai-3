import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, type Db } from "./open";

/** Opens a migrated SQLite DB in a fresh temp folder. Call cleanup() in afterEach. */
export function openTempDb(): { db: Db; file: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "witness-db-"));
  const file = path.join(dir, "test.db");
  const db = openDb(file);
  return {
    db,
    file,
    cleanup: () => {
      if (db.open) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Seeds an OLDER schema (built by hand from MIGRATIONS up to some version) with the brand
 * network as it was before the managers feature: only creators with network "brands" and rows
 * that touch them, only the columns that schema has. For migration-upgrade tests.
 */
export function seedLegacy(db: import("better-sqlite3").Database, data: import("./seed-data").SeedData): void {
  const keepCreators = new Set(data.creators.filter((c) => c.network === "brands").map((c) => c.id));
  const keepBrands = new Set(data.brands.filter((b) => b.kind !== "manager").map((b) => b.id));
  const checks = data.checks.filter((c) => keepCreators.has(c.requester_id) && keepBrands.has(c.brand_id));
  const keepChecks = new Set(checks.map((c) => c.id));
  const routes = data.routes.filter((r) => keepChecks.has(r.check_id));
  const keepRoutes = new Set(routes.map((r) => r.id));
  let tok = 0;
  const tables: [string, Record<string, unknown>[]][] = [
    ["creators", data.creators.filter((c) => keepCreators.has(c.id)) as unknown as Record<string, unknown>[]],
    [
      "brands",
      [...data.brands]
        .filter((b) => keepBrands.has(b.id))
        .sort((a, b) => Number(a.parent_brand_id !== null) - Number(b.parent_brand_id !== null)) as unknown as Record<string, unknown>[],
    ],
    ["evidence", data.evidence.filter((e) => keepCreators.has(e.creator_id) && keepBrands.has(e.brand_id)) as unknown as Record<string, unknown>[]],
    ["ties", data.ties.filter((t) => keepCreators.has(t.a_id) && keepCreators.has(t.b_id)) as unknown as Record<string, unknown>[]],
    ["checks", checks as unknown as Record<string, unknown>[]],
    [
      "routes",
      routes.map((r) => ({ ...r, path_json: JSON.stringify(r.path), token_mutual: `legacy_m_${++tok}`, token_insider: `legacy_i_${tok}`, deadline_at: null })),
    ],
    ["answers", data.answers.filter((a) => keepRoutes.has(a.route_id)) as unknown as Record<string, unknown>[]],
  ];
  db.transaction(() => {
    for (const [table, rows] of tables) {
      const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
      const ins = db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => `@${c}`).join(", ")})`);
      for (const r of rows) ins.run(Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
    }
  })();
}
