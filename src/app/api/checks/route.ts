// POST /api/checks (F1): create a check for the seeded requester -> 201 { checkId }.
import { CreateCheckRequestSchema, type CreateCheckResponse } from "@/lib/api/contracts";
import { createCheck } from "@/lib/server/create-check";
import { handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    const body = await parseBody(req, CreateCheckRequestSchema);
    if (!body.ok) return body.response;
    const checkId = await createCheck(db, body.data);
    return json({ checkId } satisfies CreateCheckResponse, 201);
  } catch (err) {
    return handleError(err);
  }
}
