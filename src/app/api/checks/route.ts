// POST /api/checks (F1): create a check for the seeded requester -> 201 { checkId }.
// Presenter only (session cookie or admin header); the new check becomes the active one.
import { CreateCheckRequestSchema, type CreateCheckResponse } from "@/lib/api/contracts";
import { createCheck } from "@/lib/server/create-check";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    const body = await parseBody(req, CreateCheckRequestSchema);
    if (!body.ok) return body.response;
    const checkId = await createCheck(db, body.data);
    return json({ checkId } satisfies CreateCheckResponse, 201);
  } catch (err) {
    return handleError(err);
  }
}
