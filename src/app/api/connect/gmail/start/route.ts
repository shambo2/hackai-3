// GET /api/connect/gmail/start (F13): send the presenter to Google's consent page.
// 404 when GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are unset; 401 without the presenter
// session. Sets the OAuth `state` cookie (HttpOnly, SameSite=Lax) and keeps the PKCE verifier
// in memory. Scopes: gmail.metadata + calendar.events.readonly, online access (no refresh token).
import { connection } from "next/server";
import { authUrl, googleConfig } from "@/lib/sources/gmail/google";
import { startFlow, stateCookieHeader } from "@/lib/server/gmail";
import { errorResponse, handleError } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const cfg = googleConfig();
    if (!cfg) return errorResponse("not_found", "Gmail isn't set up on this server.");
    initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    const { state, challenge } = startFlow();
    return new Response(null, {
      status: 302,
      headers: {
        Location: authUrl(cfg, state, challenge),
        "Set-Cookie": stateCookieHeader(req, state),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
