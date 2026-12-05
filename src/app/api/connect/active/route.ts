// GET /api/connect/active (F14): the active check id for /connect's "See it on the board" link.
// Presenter only (session cookie or admin header). -> { checkId: string | null }.
import { connection } from "next/server";
import type { ConnectActiveResponse } from "@/lib/api/contracts";
import { getActiveCheckId } from "@/lib/db/queries";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    return json({ checkId: getActiveCheckId(db) } satisfies ConnectActiveResponse);
  } catch (err) {
    return handleError(err);
  }
}
