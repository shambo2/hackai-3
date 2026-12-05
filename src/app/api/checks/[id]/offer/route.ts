// POST /api/checks/[id]/offer (F12): check a pasted offer -> { flags }. Presenter only.
import { OfferRequestSchema, type OfferResponse } from "@/lib/api/contracts";
import { errorResponse, handleError, json, parseBody, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";
import { submitOffer } from "@/lib/server/offer";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const db = initServer();
    if (!isPresenterRequest(req)) return errorResponse("unauthorized", "Unlock the presenter session in /admin first.");
    const { id } = await ctx.params;
    if (!validParam(id)) return errorResponse("not_found", "Check not found.");
    const body = await parseBody(req, OfferRequestSchema);
    if (!body.ok) return body.response;
    const flags = await submitOffer(db, id, body.data.offerText);
    return json({ flags } satisfies OfferResponse);
  } catch (err) {
    return handleError(err);
  }
}
