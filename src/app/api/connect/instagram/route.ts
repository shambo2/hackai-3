// GET /api/connect/instagram: seeded post evidence for the /connect "Instagram (demo)" card.
// Presenter only (session cookie or admin header). Read-only. -> InstagramDemoResponse.
import { connection } from "next/server";
import type { InstagramDemoResponse } from "@/lib/api/instagram";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { instagramDemoSummary } from "@/lib/server/instagram";
import { isPresenterRequest } from "@/lib/server/session";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    return json(instagramDemoSummary(db) satisfies InstagramDemoResponse);
  } catch (err) {
    return handleError(err);
  }
}
