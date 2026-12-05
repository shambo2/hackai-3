// POST /api/admin/demo-mode { on }: serve cached/fixture LLM output only.
import { AdminDemoModeRequestSchema, type AdminDemoModeResponse } from "@/lib/api/contracts";
import { isAdminRequest } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer, setDemoMode } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminDemoModeRequestSchema);
    if (!body.ok) return body.response;
    return json({ on: setDemoMode(body.data.on) } satisfies AdminDemoModeResponse);
  } catch (err) {
    return handleError(err);
  }
}
