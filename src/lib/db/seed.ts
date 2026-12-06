import type { Db } from "./connection";
import { emailHashSalt, seedCustomers } from "./customers";
import { newToken } from "./ids";
import { dropAll, migrate } from "./migrations";
import { buildSeedData, type SeedData } from "./seed-data";

export interface SeedCounts {
  creators: number;
  brands: number;
  evidence: number;
  ties: number;
  checks: number;
  routes: number;
  answers: number;
  /** Creator -> manager links (managers feature). */
  managerships: number;
  /** Hashed seeded buyers (F14); 0 when EMAIL_HASH_SALT is unset (then built on first upload). */
  customers: number;
}

export interface SeedOptions {
  /** Salt for the hashed buyer lists; default EMAIL_HASH_SALT from env. null = skip them. */
  emailSalt?: string | null;
}

/** Inserts the demo dataset into an empty, migrated DB in one transaction. */
export function seedDatabase(db: Db, data: SeedData = buildSeedData(), opts: SeedOptions = {}): SeedCounts {
  db.transaction(() => {
    const insCreator = db.prepare(
      `INSERT INTO creators (id, name, handle, niche, followers, city, is_judge, token, network)
       VALUES (@id, @name, @handle, @niche, @followers, @city, @is_judge, @token, @network)`,
    );
    for (const c of data.creators) insCreator.run(c);

    // Parents first so the FK resolves.
    const insBrand = db.prepare(
      `INSERT INTO brands (id, name, domain, kind, parent_brand_id)
       VALUES (@id, @name, @domain, @kind, @parent_brand_id)`,
    );
    const brands = [...data.brands].sort(
      (a, b) => Number(a.parent_brand_id !== null) - Number(b.parent_brand_id !== null),
    );
    for (const b of brands) insBrand.run(b);

    const insEvidence = db.prepare(
      `INSERT INTO evidence (id, creator_id, brand_id, type, detail, first_at, last_at, amount_usd, days_to_pay, weight)
       VALUES (@id, @creator_id, @brand_id, @type, @detail, @first_at, @last_at, @amount_usd, @days_to_pay, @weight)`,
    );
    for (const e of data.evidence) insEvidence.run(e);

    const insTie = db.prepare(
      `INSERT INTO ties (id, a_id, b_id, type, weight, detail)
       VALUES (@id, @a_id, @b_id, @type, @weight, @detail)`,
    );
    for (const t of data.ties) insTie.run(t);

    const insCheck = db.prepare(
      `INSERT INTO checks (id, requester_id, brand_id, goal, offer_text, status, created_at)
       VALUES (@id, @requester_id, @brand_id, @goal, @offer_text, @status, @created_at)`,
    );
    for (const c of data.checks) insCheck.run(c);

    // Tokens are generated here (random, never committed), not in seed-data.
    const insRoute = db.prepare(
      `INSERT INTO routes (id, check_id, insider_id, path_json, score, status, token_mutual, token_insider, deadline_at)
       VALUES (@id, @check_id, @insider_id, @path_json, @score, @status, @token_mutual, @token_insider, NULL)`,
    );
    for (const r of data.routes) {
      insRoute.run({
        id: r.id,
        check_id: r.check_id,
        insider_id: r.insider_id,
        path_json: JSON.stringify(r.path),
        score: r.score,
        status: r.status,
        token_mutual: newToken(),
        token_insider: newToken(),
      });
    }

    const insAnswer = db.prepare(
      `INSERT INTO answers (id, route_id, rate_range, days_to_pay, contact, again, red_flags, note, created_at, days_to_pay_label,
                            commission_range, contract_length, exit_terms, deals_came_in)
       VALUES (@id, @route_id, @rate_range, @days_to_pay, @contact, @again, @red_flags, @note, @created_at, @days_to_pay_label,
               @commission_range, @contract_length, @exit_terms, @deals_came_in)`,
    );
    for (const a of data.answers) insAnswer.run(a);

    const insManagership = db.prepare(
      `INSERT INTO managerships (id, creator_id, manager_id, signed_at, ended_at, followers_at_signing)
       VALUES (@id, @creator_id, @manager_id, @signed_at, @ended_at, @followers_at_signing)`,
    );
    for (const m of data.managerships) insManagership.run(m);
  })();

  const salt = opts.emailSalt === undefined ? emailHashSalt() : opts.emailSalt;
  const customers = salt ? seedCustomers(db, salt, data) : 0;

  return {
    creators: data.creators.length,
    brands: data.brands.length,
    evidence: data.evidence.length,
    ties: data.ties.length,
    checks: data.checks.length,
    routes: data.routes.length,
    answers: data.answers.length,
    managerships: data.managerships.length,
    customers,
  };
}

/** Drop every table, re-run migrations, seed. Used by `npm run seed` and admin reset. */
export function resetAndSeed(db: Db, opts: SeedOptions = {}): SeedCounts {
  dropAll(db);
  migrate(db);
  return seedDatabase(db, buildSeedData(), opts);
}
