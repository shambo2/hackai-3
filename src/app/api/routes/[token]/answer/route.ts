// POST /api/routes/[token]/answer (F5 insider): one-tap labels + optional note -> { answerId, status }.
import { AnswerRequestSchema, type AnswerResponse } from "@/lib/api/contracts";
import { errorResponse, handleError, json, parseBody, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { resolvePhoneToken } from "@/lib/server/phone";
import { submitAnswer } from "@/lib/server/route-flow";

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }): Promise<Response> {
  try {
    const db = initServer();
    const { token } = await ctx.params;
    if (!validParam(token, 64)) return errorResponse("not_found", "Link not found.");
    // Token first: a bad or dead link is 404 whatever the body says.
    const r = resolvePhoneToken(db, token, "insider");
    const body = await parseBody(req, AnswerRequestSchema);
    if (!body.ok) return body.response;
    if (r.kind === "waiting") return errorResponse("conflict", "There is no question for you yet.");
    const res = submitAnswer(db, r.route, body.data, { live: true });
    return json(res satisfies AnswerResponse);
  } catch (err) {
    return handleError(err);
  }
}
