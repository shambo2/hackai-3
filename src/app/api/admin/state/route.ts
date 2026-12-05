// GET /api/admin/state (header x-admin-secret): what /admin shows.
import { connection } from "next/server";
import type { AdminStateResponse } from "@/lib/api/contracts";
import { adminState, isAdminRequest } from "@/lib/server/admin";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    return json(adminState(db) satisfies AdminStateResponse);
  } catch (err) {
    return handleError(err);
  }
}
