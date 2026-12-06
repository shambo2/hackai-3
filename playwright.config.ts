/**
 * E2E config (QA). One production server per run: fresh seeded SQLite file, DEMO_MODE on
 * (no network, no key), short demo timers, ADMIN_SECRET from E2E_ADMIN_SECRET (or a
 * throwaway default). Run: `npx playwright test`.
 *
 * Note: the server is `next build && next start`, so it writes .next/ in this folder.
 * Don't run it while another `next build` is going in the same tree.
 */
import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { E2E_ADMIN_SECRET, E2E_BASE_URL, E2E_EMAIL_HASH_SALT, E2E_PORT, E2E_TIMERS } from "./e2e/env";

const DB_FILE = path.resolve(__dirname, "e2e", ".data", "e2e.db");

const serverEnv: Record<string, string> = {
  ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === "string")),
  NODE_ENV: "production",
  DATABASE_PATH: DB_FILE,
  // Never overwrite the presenter's real golden run (data/demo/golden.json).
  DEMO_GOLDEN_PATH: path.resolve(__dirname, "e2e", ".data", "golden.json"),
  DEMO_MODE: "true",
  ADMIN_SECRET: E2E_ADMIN_SECRET,
  // F14 /connect answers 503 without a salt.
  EMAIL_HASH_SALT: E2E_EMAIL_HASH_SALT,
  // Fixture mode would bypass the server entirely.
  NEXT_PUBLIC_USE_FIXTURE: "",
  SSE_HEARTBEAT_MS: "5000",
  ...Object.fromEntries(Object.entries(E2E_TIMERS).map(([k, v]) => [k, String(v)])),
};
// No outbound LLM calls in e2e: DEMO_MODE serves fixtures; drop the key so a miss fails loudly.
delete serverEnv.OPENROUTER_API_KEY;
delete serverEnv.OLLAMA_BASE_URL;
// Gmail (F13) stays "not set up" in e2e: no button, no outbound Google calls.
delete serverEnv.GOOGLE_CLIENT_ID;
delete serverEnv.GOOGLE_CLIENT_SECRET;
delete serverEnv.GOOGLE_REDIRECT_URI;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    // Fresh seed (drops all tables), production build, start on the spare port.
    command: `npm run seed && npx next build && npx next start -p ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/join`,
    env: serverEnv,
    reuseExistingServer: false,
    timeout: 420_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
