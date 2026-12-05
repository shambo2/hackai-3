// Route-handler plumbing: JSON bodies, zod safeParse, and one error mapper so every
// endpoint returns the shared ApiError shape `{ error: { code, message, field? } }`.
import type { z } from "zod";
import { API_ERROR_STATUS, apiError, apiErrorFromZod, type ApiErrorCode } from "@/lib/api/contracts";
import { isFieldTooLongError } from "@/lib/db/field-caps";
import { IllegalTransitionError } from "@/lib/graph";
import { isLlmError } from "@/lib/llm";
import { isApiFailure } from "./errors";

/** Request bodies are small JSON objects; anything bigger is rejected unread. */
export const MAX_BODY_BYTES = 64 * 1024;

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function errorResponse(code: ApiErrorCode, message: string, field?: string): Response {
  return Response.json(apiError(code, message, field), { status: API_ERROR_STATUS[code], headers: NO_STORE });
}

/** Map any thrown value to the shared error shape. Never echoes internals or tokens. */
export function handleError(err: unknown): Response {
  if (isApiFailure(err)) return errorResponse(err.code, err.message, err.field);
  if (isFieldTooLongError(err)) return errorResponse("field_too_long", `${err.field} is too long (max ${err.max} characters).`, err.field);
  if (err instanceof IllegalTransitionError) return errorResponse("conflict", "That step is no longer possible for this route.");
  if (isLlmError(err)) return errorResponse("llm_unavailable", "The AI step is unavailable right now. Try again in a moment.");
  console.error(`[api] unexpected error: ${err instanceof Error ? err.name : "unknown"}`);
  return errorResponse("internal", "Something went wrong on our side.");
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

/** Read a JSON body (empty body = `{}`) and safeParse it with `schema`. */
export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<Parsed<z.output<S>>> {
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, response: errorResponse("invalid_input", "Could not read the request body.") };
  }
  if (text.length > MAX_BODY_BYTES) return { ok: false, response: errorResponse("invalid_input", "Request body is too large.") };
  let raw: unknown = {};
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, response: errorResponse("invalid_input", "Body must be JSON.") };
    }
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const e = apiErrorFromZod(r.error);
    return { ok: false, response: errorResponse(e.error.code, e.error.message, e.error.field) };
  }
  return { ok: true, data: r.data };
}

/** Validate a path param (ids and tokens are short, URL-safe strings). */
export function validParam(v: string | undefined, max = 80): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v);
}
