// POST /api/connect/csv (F14): the presenter uploads "your" buyer export as JSON { csvText }.
// Presenter only. Emails are hashed on arrival (HMAC-SHA256 with EMAIL_HASH_SALT) and never
// stored, logged or returned; the response carries counts only. Body cap: CONNECT_CSV_MAX_BYTES.
import { CONNECT_CSV_MAX_BYTES, ConnectCsvRequestSchema, type ConnectResponse } from "@/lib/api/contracts";
import { connectBuyers, requireSalt } from "@/lib/server/buyers";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    requireSalt(); // before the body is read: no salt, no emails in memory
    const body = await parseBody(req, ConnectCsvRequestSchema, { maxBytes: CONNECT_CSV_MAX_BYTES });
    if (!body.ok) return body.response;
    return json(connectBuyers(db, body.data.csvText) satisfies ConnectResponse);
  } catch (err) {
    return handleError(err);
  }
}
