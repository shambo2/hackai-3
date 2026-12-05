// GET /api/checks/[id]/stream: Server-Sent Events for one check (replay from Last-Event-ID
// or ?after, then live). Node runtime (the default; cacheComponents forbids the export).
import { connection } from "next/server";
import { getCheck } from "@/lib/db";
import { SSE_MAX_CONNECTIONS, SSE_MAX_PER_CHECK } from "@/lib/api/contracts";
import { acquireSseSlot, checkEventStream, parseCursor, SSE_HEADERS } from "@/lib/events/sse";
import { sseHeartbeatMs } from "@/lib/server/env";
import { errorResponse, handleError, validParam } from "@/lib/server/http";
import { initServer } from "@/lib/server/init";
import { isPresenterRequest } from "@/lib/server/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  try {
    const db = initServer();
    const { id } = await ctx.params;
    if (!validParam(id) || !getCheck(db, id)) return errorResponse("not_found", "Check not found.");
    const afterParam = new URL(req.url).searchParams.get("after");
    const fromQuery = parseCursor(afterParam);
    if (afterParam !== null && fromQuery === null) return errorResponse("invalid_input", "after must be a non-negative integer.", "after");
    const after = parseCursor(req.headers.get("last-event-id")) ?? fromQuery ?? 0;
    // The presenter (session cookie, sent by EventSource same-origin) is exempt from the caps,
    // so outsiders filling them can never lock the projected board out.
    const release = isPresenterRequest(req) ? () => {} : acquireSseSlot(id, { total: SSE_MAX_CONNECTIONS, perCheck: SSE_MAX_PER_CHECK });
    if (!release) return errorResponse("unavailable", "Too many live viewers right now. Refresh in a moment.");
    let stream: ReadableStream<Uint8Array>;
    try {
      // signalOwner keeps `req` alive so req.signal still sees the client's abort after GC.
      stream = checkEventStream(db, { checkId: id, after, heartbeatMs: sseHeartbeatMs(), signal: req.signal, signalOwner: req, onClose: release });
    } catch (err) {
      release();
      throw err;
    }
    return new Response(stream, { status: 200, headers: SSE_HEADERS });
  } catch (err) {
    return handleError(err);
  }
}
