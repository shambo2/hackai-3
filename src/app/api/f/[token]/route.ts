// GET /api/f/[token]: the mutual's page (route token or Judge A's creator token).
import { connection } from "next/server";
import { errorResponse, handleError, json, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { mutualPage } from "@/lib/server/phone";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    const { token } = await ctx.params;
    if (!validParam(token, 64)) return errorResponse("not_found", "Link not found.");
    return json(await mutualPage(db, token));
  } catch (err) {
    return handleError(err);
  }
}
