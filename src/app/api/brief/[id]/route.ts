// GET /api/brief/[id]: the shareable brief page body.
import { connection } from "next/server";
import { briefPage } from "@/lib/server/brief-page";
import { errorResponse, handleError, json, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    const { id } = await ctx.params;
    if (!validParam(id)) return errorResponse("not_found", "Brief not found.");
    return json(briefPage(db, id));
  } catch (err) {
    return handleError(err);
  }
}
