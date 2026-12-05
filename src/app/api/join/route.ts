// POST /api/join (F11): claim judge slot A or B -> { slot, name, token, url }.
import { JoinRequestSchema, type JoinResponse } from "@/lib/api/contracts";
import { handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { joinSlot } from "@/lib/server/join";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    const body = await parseBody(req, JoinRequestSchema);
    if (!body.ok) return body.response;
    return json(joinSlot(db, body.data) satisfies JoinResponse);
  } catch (err) {
    return handleError(err);
  }
}
