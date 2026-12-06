import type Database from "better-sqlite3";

// Numbered, append-only migrations. Never edit a shipped migration; add a new one.
// Applied version is tracked in PRAGMA user_version, so running twice is a no-op.

export interface Migration {
  version: number;
  name: string;
  sql: string;
  /**
   * Run with PRAGMA foreign_keys = OFF (table rebuilds of FK parents: a DROP with FKs on would
   * cascade-delete child rows). PRAGMA foreign_key_check must come back empty before commit.
   */
  foreignKeysOff?: boolean;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    sql: `
CREATE TABLE creators (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  handle    TEXT NOT NULL UNIQUE,
  niche     TEXT NOT NULL CHECK (niche IN ('beauty','fitness','food','tech')),
  followers INTEGER NOT NULL CHECK (followers >= 0),
  city      TEXT NOT NULL,
  is_judge  INTEGER NOT NULL DEFAULT 0 CHECK (is_judge IN (0,1)),
  token     TEXT UNIQUE
);

CREATE TABLE brands (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  domain          TEXT NOT NULL UNIQUE,
  kind            TEXT NOT NULL CHECK (kind IN ('brand','agency')),
  parent_brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  CHECK (parent_brand_id IS NULL OR parent_brand_id <> id)
);
CREATE INDEX idx_brands_parent ON brands(parent_brand_id);

CREATE TABLE evidence (
  id          TEXT PRIMARY KEY,
  creator_id  TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  brand_id    TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('email','invoice','post','answer')),
  detail      TEXT NOT NULL,
  first_at    TEXT NOT NULL,
  last_at     TEXT NOT NULL,
  amount_usd  REAL,
  days_to_pay INTEGER CHECK (days_to_pay IS NULL OR days_to_pay >= 0),
  weight      REAL NOT NULL CHECK (weight >= 0)
);
CREATE INDEX idx_evidence_brand ON evidence(brand_id);
CREATE INDEX idx_evidence_creator ON evidence(creator_id);

CREATE TABLE ties (
  id     TEXT PRIMARY KEY,
  a_id   TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  b_id   TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  type   TEXT NOT NULL CHECK (type IN ('shared_buyers','email','community','contact','met')),
  weight REAL NOT NULL CHECK (weight > 0 AND weight <= 1),
  detail TEXT NOT NULL,
  CHECK (a_id < b_id)
);
CREATE UNIQUE INDEX idx_ties_pair ON ties(a_id, b_id);
CREATE INDEX idx_ties_a ON ties(a_id);
CREATE INDEX idx_ties_b ON ties(b_id);

CREATE TABLE checks (
  id           TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES creators(id),
  brand_id     TEXT NOT NULL REFERENCES brands(id),
  goal         TEXT NOT NULL,
  offer_text   TEXT,
  status       TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','complete','failed')),
  created_at   TEXT NOT NULL
);

CREATE TABLE routes (
  id            TEXT PRIMARY KEY,
  check_id      TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  insider_id    TEXT NOT NULL REFERENCES creators(id),
  path_json     TEXT NOT NULL,
  score         REAL NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','forwarded','answered','stalled','rerouted')),
  token_mutual  TEXT NOT NULL UNIQUE,
  token_insider TEXT NOT NULL UNIQUE,
  deadline_at   TEXT
);
CREATE INDEX idx_routes_check ON routes(check_id);
CREATE INDEX idx_routes_due ON routes(status, deadline_at);

CREATE TABLE answers (
  id          TEXT PRIMARY KEY,
  route_id    TEXT NOT NULL UNIQUE REFERENCES routes(id) ON DELETE CASCADE,
  rate_range  TEXT,
  days_to_pay INTEGER CHECK (days_to_pay IS NULL OR days_to_pay >= 0),
  contact     TEXT,
  again       TEXT NOT NULL CHECK (again IN ('yes','no','unsure')),
  red_flags   TEXT,
  note        TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE brief_items (
  id             TEXT PRIMARY KEY,
  check_id       TEXT NOT NULL REFERENCES checks(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('ask_for','avoid','contact','opener','red_flag')),
  text           TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_brief_items_check ON brief_items(check_id);

CREATE TABLE events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  check_id     TEXT REFERENCES checks(id) ON DELETE CASCADE,
  ts           TEXT NOT NULL,
  type         TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_events_check_id ON events(check_id, id);
`,
  },
  {
    // One-tap answers send a label ("46-75 days (net-60)"). Keep the label verbatim and
    // store the parsed number in days_to_pay (see parseDaysToPayOption, docs/DECISIONS.md).
    version: 2,
    name: "answers_days_to_pay_label",
    sql: `ALTER TABLE answers ADD COLUMN days_to_pay_label TEXT;`,
  },
  {
    // F9 at the DB layer: a brief item must cite at least one id. SQLite cannot add a CHECK
    // to an existing table without a rebuild, so BEFORE INSERT/UPDATE triggers enforce
    // "citations_json is a non-empty JSON array of strings". Existing rows are untouched;
    // the triggers drop with the table on reset. Id existence is checked in insertBriefItem.
    version: 3,
    name: "brief_items_require_citations",
    sql: `
CREATE TRIGGER trg_brief_items_citations_insert
BEFORE INSERT ON brief_items
WHEN NOT (
  json_valid(NEW.citations_json)
  AND json_type(NEW.citations_json) = 'array'
  AND json_array_length(NEW.citations_json) > 0
  AND NOT EXISTS (SELECT 1 FROM json_each(NEW.citations_json) WHERE type <> 'text' OR trim(value) = '')
)
BEGIN
  SELECT RAISE(ABORT, 'brief_items.citations_json must be a non-empty JSON array of ids');
END;

CREATE TRIGGER trg_brief_items_citations_update
BEFORE UPDATE OF citations_json ON brief_items
WHEN NOT (
  json_valid(NEW.citations_json)
  AND json_type(NEW.citations_json) = 'array'
  AND json_array_length(NEW.citations_json) > 0
  AND NOT EXISTS (SELECT 1 FROM json_each(NEW.citations_json) WHERE type <> 'text' OR trim(value) = '')
)
BEGIN
  SELECT RAISE(ABORT, 'brief_items.citations_json must be a non-empty JSON array of ids');
END;
`,
  },
  {
    // Small key/value store for server state that must survive a restart, e.g. the ACTIVE
    // check (newest created through POST /api/checks with a presenter session) that judges' phones
    // follow. Dropped and recreated by reset, so a reset clears it.
    version: 4,
    name: "app_state",
    sql: `CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  },
  {
    // Block 3: "Would you work with them again?" is optional on /a (the one required tap is the
    // rate). answers.again becomes nullable; the CHECK on its values stays. SQLite cannot drop
    // NOT NULL in place, so rebuild the table (nothing has a foreign key to answers).
    version: 5,
    name: "answers_again_optional",
    sql: `
CREATE TABLE answers_v5 (
  id                TEXT PRIMARY KEY,
  route_id          TEXT NOT NULL UNIQUE REFERENCES routes(id) ON DELETE CASCADE,
  rate_range        TEXT,
  days_to_pay       INTEGER CHECK (days_to_pay IS NULL OR days_to_pay >= 0),
  contact           TEXT,
  again             TEXT CHECK (again IS NULL OR again IN ('yes','no','unsure')),
  red_flags         TEXT,
  note              TEXT,
  created_at        TEXT NOT NULL,
  days_to_pay_label TEXT
);
INSERT INTO answers_v5 (id, route_id, rate_range, days_to_pay, contact, again, red_flags, note, created_at, days_to_pay_label)
  SELECT id, route_id, rate_range, days_to_pay, contact, again, red_flags, note, created_at, days_to_pay_label FROM answers;
DROP TABLE answers;
ALTER TABLE answers_v5 RENAME TO answers;
`,
  },
  {
    // F14: hashed buyer lists. Only HMAC-SHA256(EMAIL_HASH_SALT, lower(trim(email))) as 64
    // lowercase hex is stored; raw emails never reach the DB. One row per (creator, buyer).
    version: 6,
    name: "customers",
    sql: `
CREATE TABLE customers (
  creator_id TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  email_hash TEXT NOT NULL CHECK (length(email_hash) = 64 AND email_hash NOT GLOB '*[^0-9a-f]*'),
  first_seen TEXT NOT NULL,
  PRIMARY KEY (creator_id, email_hash)
) WITHOUT ROWID;
CREATE INDEX idx_customers_hash ON customers(email_hash, creator_id);
`,
  },
  {
    // Managers feature (docs/DECISIONS.md). A talent manager is a brands row with kind 'manager'
    // (no parent); a signed agreement is 'contract' evidence; managerships link creator ->
    // manager. Manager answers get their own one-tap columns. creators.network keeps the
    // manager-world subgraph off brand boards. CHECK changes need a rebuild of brands and
    // evidence (12-step ALTER procedure, FKs off; ids, values and row order preserved).
    version: 7,
    name: "managers",
    foreignKeysOff: true,
    sql: `
CREATE TABLE brands_v7 (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  domain          TEXT NOT NULL UNIQUE,
  kind            TEXT NOT NULL CHECK (kind IN ('brand','agency','manager')),
  parent_brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL,
  CHECK (parent_brand_id IS NULL OR parent_brand_id <> id),
  CHECK (kind <> 'manager' OR parent_brand_id IS NULL)
);
INSERT INTO brands_v7 (id, name, domain, kind, parent_brand_id)
  SELECT id, name, domain, kind, parent_brand_id FROM brands ORDER BY rowid;
DROP TABLE brands;
ALTER TABLE brands_v7 RENAME TO brands;
CREATE INDEX idx_brands_parent ON brands(parent_brand_id);

CREATE TABLE evidence_v7 (
  id          TEXT PRIMARY KEY,
  creator_id  TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  brand_id    TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('email','invoice','post','answer','contract')),
  detail      TEXT NOT NULL,
  first_at    TEXT NOT NULL,
  last_at     TEXT NOT NULL,
  amount_usd  REAL,
  days_to_pay INTEGER CHECK (days_to_pay IS NULL OR days_to_pay >= 0),
  weight      REAL NOT NULL CHECK (weight >= 0)
);
INSERT INTO evidence_v7 (id, creator_id, brand_id, type, detail, first_at, last_at, amount_usd, days_to_pay, weight)
  SELECT id, creator_id, brand_id, type, detail, first_at, last_at, amount_usd, days_to_pay, weight FROM evidence ORDER BY rowid;
DROP TABLE evidence;
ALTER TABLE evidence_v7 RENAME TO evidence;
CREATE INDEX idx_evidence_brand ON evidence(brand_id);
CREATE INDEX idx_evidence_creator ON evidence(creator_id);

ALTER TABLE creators ADD COLUMN network TEXT NOT NULL DEFAULT 'brands' CHECK (network IN ('brands','managers'));

ALTER TABLE answers ADD COLUMN commission_range TEXT;
ALTER TABLE answers ADD COLUMN contract_length TEXT;
ALTER TABLE answers ADD COLUMN exit_terms TEXT;
ALTER TABLE answers ADD COLUMN deals_came_in TEXT CHECK (deals_came_in IS NULL OR deals_came_in IN ('yes','no','unsure'));

CREATE TABLE managerships (
  id                   TEXT PRIMARY KEY,
  creator_id           TEXT NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  manager_id           TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  signed_at            TEXT NOT NULL,
  ended_at             TEXT,
  followers_at_signing INTEGER CHECK (followers_at_signing IS NULL OR followers_at_signing >= 0),
  CHECK (ended_at IS NULL OR ended_at >= signed_at)
);
CREATE UNIQUE INDEX idx_managerships_pair ON managerships(creator_id, manager_id);
CREATE INDEX idx_managerships_manager ON managerships(manager_id);

-- A managership must point at a manager (kind is on another table, so a trigger, not a CHECK).
CREATE TRIGGER trg_managerships_kind
BEFORE INSERT ON managerships
WHEN (SELECT kind FROM brands WHERE id = NEW.manager_id) IS NOT 'manager'
BEGIN
  SELECT RAISE(ABORT, 'managerships.manager_id must be a brands row with kind manager');
END;
`,
  },
  {
    // Migration 7's trigger only guards INSERT; an UPDATE could repoint a managership at a
    // brand or agency. Same rule, same message, on UPDATE OF manager_id.
    version: 8,
    name: "managerships_kind_on_update",
    sql: `
CREATE TRIGGER IF NOT EXISTS trg_managerships_kind_update
BEFORE UPDATE OF manager_id ON managerships
WHEN (SELECT kind FROM brands WHERE id = NEW.manager_id) IS NOT 'manager'
BEGIN
  SELECT RAISE(ABORT, 'managerships.manager_id must be a brands row with kind manager');
END;
`,
  },
  {
    // Offer check: public domain registration dates (RDAP), cached 24 h per domain so a
    // rehearsal and the demo don't query again. Like llm_cache it is NOT in TABLES_DROP_ORDER,
    // so reset and `npm run seed` keep it; IF NOT EXISTS makes re-running after a reset a no-op.
    // status: found (registered_at set), none (no record / no registration date), error
    // (timeout or network; short retry window, see src/lib/server/domain-age.ts).
    version: 9,
    name: "domain_lookups",
    sql: `
CREATE TABLE IF NOT EXISTS domain_lookups (
  domain        TEXT PRIMARY KEY CHECK (length(domain) BETWEEN 3 AND 253 AND domain = lower(domain)),
  status        TEXT NOT NULL CHECK (status IN ('found','none','error')),
  registered_at TEXT CHECK ((status = 'found') = (registered_at IS NOT NULL)),
  checked_at    TEXT NOT NULL
);
`,
  },
  {
    // F13 Gmail + Calendar metadata (docs/DECISIONS.md). evidence.source tells seeded rows from
    // rows the presenter's Google import wrote. 'gmail' / 'calendar' rows are the requester's own
    // contacts with a brand: shown on /connect only, never fed to insider scoring, the board or
    // the brief (the requester is never their own insider), so the Lumen board cannot change.
    version: 10,
    name: "evidence_source",
    sql: `ALTER TABLE evidence ADD COLUMN source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed','gmail','calendar'));`,
  },
];

/** All tables, in an order that is safe to DROP with foreign keys on. */
export const TABLES_DROP_ORDER = [
  "app_state",
  "managerships",
  "customers",
  "events",
  "brief_items",
  "answers",
  "routes",
  "checks",
  "ties",
  "evidence",
  "brands",
  "creators",
] as const;

export function currentVersion(db: Database.Database): number {
  return db.pragma("user_version", { simple: true }) as number;
}

/** Applies pending migrations in a transaction each. Idempotent. Returns versions applied. */
export function migrate(db: Database.Database): number[] {
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (m.version <= currentVersion(db)) continue;
    // foreign_keys cannot change inside a transaction, so it is switched around it.
    const fkWasOn = (db.pragma("foreign_keys", { simple: true }) as number) === 1;
    if (m.foreignKeysOff && fkWasOn) db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec(m.sql);
        if (m.foreignKeysOff) {
          const broken = db.pragma("foreign_key_check") as unknown[];
          if (broken.length > 0) throw new Error(`migration ${m.version}: ${broken.length} foreign key violation(s)`);
        }
        db.pragma(`user_version = ${m.version}`);
      })();
    } finally {
      if (m.foreignKeysOff && fkWasOn) db.pragma("foreign_keys = ON");
    }
    applied.push(m.version);
  }
  return applied;
}

/** Drops every app table and resets the schema version. Used by `npm run seed` and admin reset. */
export function dropAll(db: Database.Database): void {
  db.pragma("foreign_keys = OFF");
  try {
    // Dropping an AUTOINCREMENT table also removes its sqlite_sequence row,
    // so event ids restart at 1 after a reset.
    db.transaction(() => {
      for (const t of TABLES_DROP_ORDER) db.exec(`DROP TABLE IF EXISTS ${t}`);
      db.pragma("user_version = 0");
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}
