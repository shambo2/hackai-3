// GET /api/managers/find?creatorId=cr_you: managers phase 2, "find a manager through a
// referral". Top 3 managers for creators like you, each number cited by answer ids, plus the
// warmest path to a happy client. Read-only and deterministic; the one AI step (the pick's
// referral intro) is cached / DEMO_MODE-safe and degrades to intro null on failure.
import { connection } from "next/server";
import { FindManagersQuerySchema } from "@/lib/api/contracts";
import { SEED_IDS } from "@/lib/db/seed-data";
import { errorResponse, handleError, json } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { findManagers } from "@/lib/server/managers";

export async function GET(req: Request): Promise<Response> {
  await connection();
  try {
    const params = new URL(req.url).searchParams;
    const raw: Record<string, string> = {};
    for (const [k, v] of params) {
      if (k in raw) return errorResponse("invalid_input", `Send ${k} once.`, k);
      raw[k] = v;
    }
    const q = FindManagersQuerySchema.safeParse(raw);
    if (!q.success) {
      const field = q.error.issues[0]?.path[0];
      const key = typeof field === "string" ? field : undefined;
      return errorResponse("invalid_input", key ? `Check ${key}.` : "Unknown query parameter.", key);
    }
    const db = initServer();
    const res = await findManagers(db, q.data.creatorId ?? SEED_IDS.requester);
    return res ? json(res) : errorResponse("not_found", "Creator not found.");
  } catch (err) {
    return handleError(err);
  }
}
