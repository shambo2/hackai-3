// POST /api/join (F11): claim judge slot A or B -> { slot, name, token, url }. First claim wins:
// a taken slot -> 409 (no token, no rename) unless the caller is the presenter/admin.
import { JoinRequestSchema, type JoinResponse } from "@/lib/api/contracts";
import { handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { joinSlot } from "@/lib/server/join";
import { isPresenterRequest } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    const body = await parseBody(req, JoinRequestSchema);
    if (!body.ok) return body.response;
    return json(joinSlot(db, body.data, { override: isPresenterRequest(req) }) satisfies JoinResponse);
  } catch (err) {
    return handleError(err);
  }
}
