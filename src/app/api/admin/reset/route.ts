// POST /api/admin/reset {}: drop, migrate, seed in-process (LLM cache kept).
import { AdminResetRequestSchema, type AdminOkResponse } from "@/lib/api/contracts";
import { isAdminRequest, resetDemo } from "@/lib/server/admin";
import { errorResponse, handleError, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { createSessionValue, sessionCookieHeader } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminResetRequestSchema);
    if (!body.ok) return body.response;
    await resetDemo(db);
    // Reset ends every presenter session; hand this (admin) browser a fresh one so /admin and
    // the board keep working with no extra unlock step.
    const session = createSessionValue();
    const headers: Record<string, string> = { "Cache-Control": "no-store" };
    if (session) headers["Set-Cookie"] = sessionCookieHeader(req, session.value);
    return Response.json({ ok: true } satisfies AdminOkResponse, { status: 200, headers });
  } catch (err) {
    return handleError(err);
  }
}
