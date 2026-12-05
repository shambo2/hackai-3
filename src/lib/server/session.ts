// Presenter session (security gate, Block 2). POST /api/admin/session (admin header) sets a
// signed httpOnly cookie; POST /api/checks and /offer then accept that cookie or the header.
// Cookie value: `v2.<epoch>.<expiresMs>.<nonce>.<hmac>` where hmac = HMAC-SHA256(ADMIN_SECRET,
// "v2.<epoch>.<expiresMs>.<nonce>") in base64url. No server-side store. `epoch` is a per-process
// counter that /admin reset bumps, ending every older session (the reset response re-issues
// one for the presenter). Changing ADMIN_SECRET also invalidates every session.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PRESENTER_COOKIE } from "@/lib/api/contracts";
import { isAdminRequest } from "./admin";

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const g = globalThis as unknown as { __witnessSessionEpoch?: number };

export function sessionEpoch(): number {
  return g.__witnessSessionEpoch ?? 0;
}

/** End every existing presenter session (admin reset). */
export function bumpSessionEpoch(): number {
  g.__witnessSessionEpoch = sessionEpoch() + 1;
  return g.__witnessSessionEpoch;
}

function secret(): string {
  return process.env.ADMIN_SECRET ?? "";
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload, "utf8").digest("base64url");
}

/** A fresh signed session value; null when ADMIN_SECRET is unset. */
export function createSessionValue(now: Date = new Date()): { value: string; expiresAt: string } | null {
  const key = secret();
  if (!key) return null;
  const exp = now.getTime() + SESSION_TTL_MS;
  const payload = `v2.${sessionEpoch()}.${exp}.${randomBytes(12).toString("base64url")}`;
  return { value: `${payload}.${sign(payload, key)}`, expiresAt: new Date(exp).toISOString() };
}

export function verifySessionValue(value: string | undefined, now: Date = new Date()): boolean {
  const key = secret();
  if (!key || !value || value.length > 200) return false;
  const parts = value.split(".");
  if (parts.length !== 5 || parts[0] !== "v2") return false;
  if (parts[1] !== String(sessionEpoch())) return false;
  const exp = Number(parts[2]);
  if (!Number.isFinite(exp) || exp <= now.getTime()) return false;
  const want = Buffer.from(sign(parts.slice(0, 4).join("."), key));
  const got = Buffer.from(parts[4]);
  return want.length === got.length && timingSafeEqual(want, got);
}

function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

/** Presenter = valid session cookie or the admin header. */
export function isPresenterRequest(req: Request): boolean {
  return verifySessionValue(readCookie(req, PRESENTER_COOKIE)) || isAdminRequest(req);
}

/** Set-Cookie header for a session. `Secure` when the request came over https (tunnel). */
export function sessionCookieHeader(req: Request, value: string): string {
  const https = new URL(req.url).protocol === "https:" || req.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https";
  const attrs = [`${PRESENTER_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`];
  if (https) attrs.push("Secure");
  return attrs.join("; ");
}
