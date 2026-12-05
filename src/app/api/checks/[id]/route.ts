// GET /api/checks/[id]: the board snapshot, folded from the check's stored events.
import { connection } from "next/server";
import { errorResponse, handleError, json, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { buildSnapshot } from "@/lib/server/snapshot";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    const { id } = await ctx.params;
    if (!validParam(id)) return errorResponse("not_found", "Check not found.");
    const snap = buildSnapshot(db, id);
    return snap ? json(snap) : errorResponse("not_found", "Check not found.");
  } catch (err) {
    return handleError(err);
  }
}
