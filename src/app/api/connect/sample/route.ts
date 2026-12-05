// POST /api/connect/sample (F14): same as /api/connect/csv with the committed fictional sample
// (public/sample-buyers.csv, .example addresses only), loaded server-side, so the demo needs no
// file picker. Presenter only. Body `{}`.
import { ConnectSampleRequestSchema, type ConnectResponse } from "@/lib/api/contracts";
import { connectBuyers, readSampleBuyersCsv, requireSalt } from "@/lib/server/buyers";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    requireSalt();
    const body = await parseBody(req, ConnectSampleRequestSchema);
    if (!body.ok) return body.response;
    return json(connectBuyers(db, readSampleBuyersCsv()) satisfies ConnectResponse);
  } catch (err) {
    return handleError(err);
  }
}
