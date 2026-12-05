// POST /api/admin/replay { checkId, speed? }: re-emit a stored run under a new check id.
import { AdminReplayRequestSchema, type AdminReplayResponse } from "@/lib/api/contracts";
import { isAdminRequest, startReplay } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminReplayRequestSchema);
    if (!body.ok) return body.response;
    return json(startReplay(db, body.data.checkId, body.data.speed) satisfies AdminReplayResponse);
  } catch (err) {
    return handleError(err);
  }
}
