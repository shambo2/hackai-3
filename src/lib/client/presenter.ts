/**
 * Is the presenter session unlocked in this browser? Asks GET /api/admin/session (always 200).
 * The /connect presenter-only calls check it first and throw the same "unauthorized" error a 401
 * would, without the request, so a locked page logs no failed requests in the console.
 * Calls made at the same time share one request, but the answer is not kept: unlocking on /admin
 * and coming back (client-side navigation, no reload) must see the new state.
 */
import { API_PATHS, type AdminSessionStatus } from "@/lib/api/contracts";
import { ApiRequestError, USE_FIXTURE, requestJson } from "./api";

const LOCKED_MESSAGE = "Unlock the presenter session in /admin first.";
let unlocked: Promise<boolean> | null = null;

export function presenterUnlocked(): Promise<boolean> {
  if (USE_FIXTURE) return Promise.resolve(true);
  unlocked ??= requestJson<AdminSessionStatus>(API_PATHS.adminSession)
    // Only an explicit "false" skips the call; anything else lets the real call decide.
    .then((r) => r.unlocked !== false)
    // Unknown: let the real call decide (it may 401, as before).
    .catch(() => true)
    .finally(() => {
      unlocked = null;
    });
  return unlocked;
}

/** Throws the "unauthorized" ApiRequestError when the session is known to be locked. */
export async function requirePresenter(): Promise<void> {
  if (!(await presenterUnlocked())) throw new ApiRequestError("unauthorized", LOCKED_MESSAGE, 401);
}

/** Test hook: drop a request still in flight. */
export function resetPresenterCache(): void {
  unlocked = null;
}
