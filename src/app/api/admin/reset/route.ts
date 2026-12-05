// POST /api/admin/reset {}: drop, migrate, seed in-process (LLM cache kept).
import { AdminResetRequestSchema, type AdminOkResponse } from "@/lib/api/contracts";
import { isAdminRequest, resetDemo } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminResetRequestSchema);
    if (!body.ok) return body.response;
    await resetDemo(db);
    return json({ ok: true } satisfies AdminOkResponse);
  } catch (err) {
    return handleError(err);
  }
}
