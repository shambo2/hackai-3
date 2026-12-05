// POST /api/admin/trigger-answer { checkId, who: judge_b|late }: fire a scripted answer now.
import { AdminTriggerAnswerRequestSchema, type AdminTriggerAnswerResponse } from "@/lib/api/contracts";
import { isAdminRequest, triggerAnswer } from "@/lib/server/admin";
import { errorResponse, handleError, json, parseBody } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";

export async function POST(req: Request): Promise<Response> {
  try {
    const db = initServer();
    if (!isAdminRequest(req)) return errorResponse("unauthorized", "Admin secret required.");
    const body = await parseBody(req, AdminTriggerAnswerRequestSchema);
    if (!body.ok) return body.response;
    return json((await triggerAnswer(db, body.data.checkId, body.data.who)) satisfies AdminTriggerAnswerResponse);
  } catch (err) {
    return handleError(err);
  }
}
