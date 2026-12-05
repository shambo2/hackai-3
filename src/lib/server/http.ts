// Route-handler plumbing: JSON bodies, zod safeParse, and one error mapper so every
// endpoint returns the shared ApiError shape `{ error: { code, message, field? } }`.
import type { z } from "zod";
import { API_ERROR_STATUS, apiError, apiErrorFromZod, MAX_BODY_BYTES, type ApiErrorCode } from "@/lib/api/contracts";
import { isFieldTooLongError } from "@/lib/db/field-caps";
import { IllegalTransitionError } from "@/lib/graph";
import { isLlmError } from "@/lib/llm";
import { isApiFailure } from "./errors";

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
  const code = (err as { code?: unknown } | null)?.code;
  console.error(`[api] unexpected error: ${err instanceof Error ? err.name : "unknown"}${typeof code === "string" ? ` (${code})` : ""}`);
  return errorResponse("internal", "Something went wrong on our side.");
}

export type Parsed<T> = { ok: true; data: T } | { ok: false; response: Response };

type BodyText = { ok: true; text: string } | { ok: false; response: Response };

/** Read the body as text, stopping as soon as it passes `maxBytes` (413). */
async function readCappedText(req: Request, maxBytes: number): Promise<BodyText> {
  const tooLarge = () => ({ ok: false as const, response: errorResponse("payload_too_large", "Request body is too large.") });
  const declared = req.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared.trim()) && Number(declared) > maxBytes) return tooLarge();
  if (!req.body) return { ok: true, text: "" };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return tooLarge();
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, response: errorResponse("invalid_input", "Could not read the request body.") };
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(buf) };
}

function isJsonContentType(v: string | null): boolean {
  return (v ?? "").split(";")[0].trim().toLowerCase() === "application/json";
}

/**
 * Read a JSON body (capped at MAX_BODY_BYTES, 413) and safeParse it with `schema`. An empty
 * body is `{}`; a non-empty body must be `content-type: application/json` (415 otherwise,
 * which also blocks cross-site "simple" form/text POSTs). `opts.maxBytes` raises the cap for
 * one route (POST /api/connect/csv only).
 */
export async function parseBody<S extends z.ZodType>(
  req: Request,
  schema: S,
  opts: { maxBytes?: number } = {},
): Promise<Parsed<z.output<S>>> {
  const read = await readCappedText(req, opts.maxBytes ?? MAX_BODY_BYTES);
  if (!read.ok) return read;
  const text = read.text;
  let raw: unknown = {};
  if (text.trim()) {
    if (!isJsonContentType(req.headers.get("content-type"))) {
      return { ok: false, response: errorResponse("unsupported_media_type", "Send JSON (content-type: application/json).") };
    }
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
