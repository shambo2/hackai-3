// Demo timer settings (DEMO_TIMING in src/lib/api/contracts.ts), read from env on every
// call so tests and /admin can change them without a restart. Milliseconds; 0 = off;
// empty, negative or non-numeric = the default.
import { DEMO_TIMING, SSE_HEARTBEAT_MS } from "@/lib/api/contracts";

export type DemoTimingKey = keyof typeof DEMO_TIMING;

function envMs(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/** Current value of one DEMO_TIMING entry (0 = disabled). */
export function demoMs(key: DemoTimingKey): number {
  const t = DEMO_TIMING[key];
  return envMs(t.env, t.defaultMs);
}

/** SSE heartbeat; SSE_HEARTBEAT_MS env overrides the contract default (min 1 s unless 0 in tests). */
export function sseHeartbeatMs(): number {
  return envMs("SSE_HEARTBEAT_MS", SSE_HEARTBEAT_MS);
}

export function addMs(iso: string, ms: number): string {
  return new Date(Date.parse(iso) + ms).toISOString();
}
