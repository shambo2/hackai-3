// POST /api/admin/golden/save { checkId }: export a rehearsed run's events to the golden file
// (survives reset; replay it with POST /api/admin/replay { source: "golden" }).
import { AdminGoldenSaveRequestSchema, type AdminGoldenSaveResponse } from "@/lib/api/contracts";
import { isAdminRequest } from "@/lib/server/admin";
import { saveGolden } from "@/lib/server/golden";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminGoldenSaveRequestSchema);
    if (!body.ok) return body.response;
    return json(saveGolden(db, body.data.checkId) satisfies AdminGoldenSaveResponse);
  } catch (err) {
    return handleError(err);
  }
}
