/** Shared e2e settings (QA). Imported by playwright.config.ts and the specs. */
export const E2E_DEFAULT_PORT = 3107;
export const E2E_PORT = Number(process.env.E2E_PORT ?? E2E_DEFAULT_PORT);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
/** Test-only value; never a real secret. Override with E2E_ADMIN_SECRET. */
export const E2E_ADMIN_SECRET = process.env.E2E_ADMIN_SECRET ?? "e2e-only-admin-secret-0123456789";

/** Demo timers for the run (ms from check creation). Stall strictly before the late answer. */
export const E2E_TIMERS = {
  DEMO_STALL_AFTER_MS: 12_000,
  DEMO_LATE_ANSWER_AFTER_MS: 24_000,
  DEMO_BRIEF_SETTLE_MS: 1_000,
  /** Board shows "Looking for another path…" for this long between stall and reroute. */
  DEMO_REROUTE_GAP_MS: 2_500,
  JUDGE_ROUTE_TIMEOUT_MS: 0,
  SCHEDULER_TICK_MS: 250,
} as const;

/** Test-only HMAC key for F14 buyer hashing (16+ chars); never a real secret. */
export const E2E_EMAIL_HASH_SALT = process.env.E2E_EMAIL_HASH_SALT ?? "e2e-only-email-salt-0123456789";
