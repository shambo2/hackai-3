// POST /api/admin/stall { checkId, routeId? }: stall a route now and start the next-ranked one.
import { AdminStallRequestSchema, type AdminStallResponse } from "@/lib/api/contracts";
import { isAdminRequest, stallNow } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminStallRequestSchema);
    if (!body.ok) return body.response;
    return json(stallNow(db, body.data.checkId, body.data.routeId) satisfies AdminStallResponse);
  } catch (err) {
    return handleError(err);
  }
}
