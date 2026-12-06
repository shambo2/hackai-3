// POST /api/connect/linkedin (PRD P2): the presenter uploads LinkedIn's Connections.csv as JSON
// { csvText }. Presenter only. Returns counts for the whole file and, for brands in the network,
// first name + last initial and position of the people you know there. URLs, emails and full
// last names are never stored, logged or returned. Body cap: CONNECT_CSV_MAX_BYTES.
import { CONNECT_CSV_MAX_BYTES } from "@/lib/api/contracts";
import { LinkedInRequestSchema, type LinkedInResponse } from "@/lib/api/linkedin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { connectLinkedIn } from "@/lib/server/linkedin";
import { isPresenterRequest } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    const body = await parseBody(req, LinkedInRequestSchema, { maxBytes: CONNECT_CSV_MAX_BYTES });
    if (!body.ok) return body.response;
    return json(connectLinkedIn(db, body.data.csvText) satisfies LinkedInResponse);
  } catch (err) {
    return handleError(err);
  }
}
