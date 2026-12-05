// POST /api/admin/build-brief { checkId }: "Build brief now" (also the retry after a failed brief).
import { AdminBuildBriefRequestSchema, type AdminBuildBriefResponse } from "@/lib/api/contracts";
import { isAdminRequest } from "@/lib/server/admin";
import { buildBrief } from "@/lib/server/brief";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminBuildBriefRequestSchema);
    if (!body.ok) return body.response;
    return json((await buildBrief(db, body.data.checkId)) satisfies AdminBuildBriefResponse);
  } catch (err) {
    return handleError(err);
  }
}
