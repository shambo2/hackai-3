// POST /api/connect/stan: optional storefront connector (one of several; the product works
// without it). The presenter uploads a Stan customer export as JSON { csvText }. Presenter only.
// Emails are hashed on arrival and never stored, logged or returned; the uploaded hashes are
// not stored either. Returns counts and "first name + last initial" of creators with at least
// SHARED_BUYERS_MIN customers in common. Writes no tie (Lumen routes cannot change).
// Body cap: CONNECT_CSV_MAX_BYTES (413 above).
import { CONNECT_CSV_MAX_BYTES } from "@/lib/api/contracts";
import { StanRequestSchema, type StanResponse } from "@/lib/api/stan";
import { requireSalt } from "@/lib/server/buyers";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";
import { connectStan } from "@/lib/server/stan";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    requireSalt(); // before the body is read: no salt, no emails in memory
    const body = await parseBody(req, StanRequestSchema, { maxBytes: CONNECT_CSV_MAX_BYTES });
    if (!body.ok) return body.response;
    return json(connectStan(db, body.data.csvText) satisfies StanResponse);
  } catch (err) {
    return handleError(err);
  }
}
