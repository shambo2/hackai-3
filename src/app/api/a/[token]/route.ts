// GET /api/a/[token]: the insider's page (route token or Judge B's creator token).
import { connection } from "next/server";
import { errorResponse, handleError, json, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { insiderPage } from "@/lib/server/phone";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    const { token } = await ctx.params;
    if (!validParam(token, 64)) return errorResponse("not_found", "Link not found.");
    return json(await insiderPage(db, token));
  } catch (err) {
    return handleError(err);
  }
}
