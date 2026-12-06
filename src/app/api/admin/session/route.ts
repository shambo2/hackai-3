// POST /api/admin/session {} (header x-admin-secret): unlock the presenter session for this
// browser. Sets the signed httpOnly, SameSite=Strict cookie (~12 h).
// GET /api/admin/session -> { unlocked }: whether this request carries a valid presenter session
// (or the admin header). Reveals nothing else; lets /connect skip calls that would 401.
import { AdminSessionRequestSchema, type AdminSessionResponse, type AdminSessionStatus } from "@/lib/api/contracts";
import { isAdminRequest } from "@/lib/server/admin";
import { errorResponse, handleError, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { createSessionValue, isPresenterRequest, sessionCookieHeader } from "@/lib/server/session";

export async function GET(req: Request): Promise<Response> {
  try {
    initServer();
    return Response.json({ unlocked: isPresenterRequest(req) } satisfies AdminSessionStatus, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminSessionRequestSchema);
    if (!body.ok) return body.response;
    const session = createSessionValue();
    if (!session) return errorResponse("unauthorized", "Admin secret required.");
    return Response.json({ ok: true, expiresAt: session.expiresAt } satisfies AdminSessionResponse, {
      status: 200,
      headers: { "Cache-Control": "no-store", "Set-Cookie": sessionCookieHeader(req, session.value) },
    });
  } catch (err) {
    return handleError(err);
  }
}
