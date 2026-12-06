// GET /api/connect/gmail (F13): is Gmail set up on this server, and the last import's result
// (counts and matched network brands only). Presenter only (session cookie or admin header).
import { connection } from "next/server";
import type { GmailStatusResponse } from "@/lib/api/contracts";
import { gmailStatus } from "@/lib/server/gmail";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    return json(gmailStatus(db) satisfies GmailStatusResponse);
  } catch (err) {
    return handleError(err);
  }
}
