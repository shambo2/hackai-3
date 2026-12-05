/**
 * The style guide is a dev tool. It 404s in production unless
 * ENABLE_DEV_UI=true is set. Evaluated at prerender (build) time so the
 * production response is a real 404; set the flag for `next build`.
 */
export function devUiEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.NODE_ENV !== "production" || env.ENABLE_DEV_UI === "true";
}
