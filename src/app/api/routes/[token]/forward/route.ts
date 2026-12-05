// POST /api/routes/[token]/forward (F5 mutual): body {} -> { status }. Idempotent.
import { ForwardRequestSchema, type ForwardResponse } from "@/lib/api/contracts";
import { errorResponse, handleError, json, parseBody, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { resolvePhoneToken } from "@/lib/server/phone";
import { forwardRoute } from "@/lib/server/route-flow";

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    const db = initServer();
    const { token } = await ctx.params;
    if (!validParam(token, 64)) return errorResponse("not_found", "Link not found.");
    const body = await parseBody(req, ForwardRequestSchema);
    if (!body.ok) return body.response;
    const r = resolvePhoneToken(db, token, "mutual");
    if (r.kind === "waiting") return errorResponse("conflict", "Nothing to forward yet.");
    return json({ status: forwardRoute(db, r.route) } satisfies ForwardResponse);
  } catch (err) {
    return handleError(err);
  }
}
