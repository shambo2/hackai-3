// GET /api/connect/gmail/callback (F13): Google sends the presenter back here with ?code&state.
// The state must match the HttpOnly cookie set by /start and a live pending flow (400 if not).
// Then: exchange the code (PKCE), read headers of up to 500 recent messages and/or the last
// 12 months of Calendar attendees (whichever scope was granted), store matched brand domains
// only, revoke the token, and 303 to /connect?gmail=done (or =error if nothing worked).
// 404 when Gmail is not set up. The token is never stored, logged or put in a URL.
import { connection } from "next/server";
import { exchangeCode, googleConfig, GmailError } from "@/lib/sources/gmail/google";
import { clearStateCookieHeader, finishFlow, importGoogle, readStateCookie } from "@/lib/server/gmail";
import { apiError, API_ERROR_STATUS } from "@/lib/api/contracts";
import { errorResponse } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

const g = globalThis as unknown as { __gmailImportBusy?: boolean };

function back(req: Request, outcome: "done" | "error"): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: `/connect?gmail=${outcome}`,
      "Set-Cookie": clearStateCookieHeader(req),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function GET(req: Request): Promise<Response> {
  await connection();
  const cfg = googleConfig();
  if (!cfg) return errorResponse("not_found", "Gmail isn't set up on this server.");
  const url = new URL(req.url);
  const verifier = finishFlow(url.searchParams.get("state"), readStateCookie(req));
  if (!verifier) {
    return Response.json(apiError("invalid_input", "This Gmail sign-in expired or was not started here. Go back to /connect and try again.", "state"), {
      status: API_ERROR_STATUS.invalid_input,
      headers: { "Set-Cookie": clearStateCookieHeader(req), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
    });
  }
  // The presenter said no on Google's page, or Google sent an error.
  if (url.searchParams.has("error")) return back(req, "error");
  const code = url.searchParams.get("code") ?? "";
  if (!code || code.length > 1024 || !/^[\w./~+-]+$/.test(code)) return back(req, "error");
  if (g.__gmailImportBusy) return back(req, "error");
  g.__gmailImportBusy = true;
  try {
    const db = initServer();
    const grant = await exchangeCode(cfg, code, verifier);
    const r = await importGoogle(db, grant);
    return back(req, r.gmail || r.calendar ? "done" : "error");
  } catch (err) {
    // Category only: never the token, a header value or Google's response body.
    console.warn(`[google] sign-in failed: ${err instanceof GmailError ? err.kind : err instanceof Error ? err.name : "unknown"}`);
    return back(req, "error");
  } finally {
    g.__gmailImportBusy = false;
  }
}
