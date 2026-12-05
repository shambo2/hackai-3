// POST /api/admin/replay { source?: "check"|"golden", checkId?, speed? }: re-emit a stored run
// (or the golden file) under a new check id.
import { AdminReplayRequestSchema, type AdminReplayResponse } from "@/lib/api/contracts";
import { isAdminRequest, startGoldenReplay, startReplay } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminReplayRequestSchema);
    if (!body.ok) return body.response;
    const { source, checkId, speed } = body.data;
    const res = source === "golden" ? startGoldenReplay(db, speed) : startReplay(db, checkId ?? "", speed);
    return json(res satisfies AdminReplayResponse);
  } catch (err) {
    return handleError(err);
  }
}
