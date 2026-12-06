/**
 * Fetch helpers for every page. The ONE switch between the real API and the demo fixture:
 *
 *   NEXT_PUBLIC_USE_FIXTURE=1  -> pages run on src/lib/api/demo-fixture.ts (no server needed)
 *   unset / anything else      -> pages call the real /api routes (default, always in production)
 *
 * Errors are thrown as ApiRequestError with a plain message that is safe to show on screen.
 * Tokens and the admin secret are never logged.
 */
import {
  ADMIN_SECRET_HEADER,
  API_PATHS,
  type AdminBuildBriefResponse,
  type AdminDemoModeResponse,
  type AdminOkResponse,
  type AdminGoldenSaveResponse,
  type AdminReplayResponse,
  type AdminStallResponse,
  type AdminStateResponse,
  type AdminTriggerAnswerResponse,
  type AnswerRequest,
  type AnswerResponse,
  type ApiErrorCode,
  type BoardSnapshot,
  type BriefPage,
  type CreateCheckRequest,
  type CreateCheckResponse,
  type FindManagersResponse,
  type ForwardResponse,
  type InsiderPage,
  type JoinRequest,
  type JoinResponse,
  type JoinStatusResponse,
  type MutualPage,
  type OfferResponse,
} from "@/lib/api/contracts";
import * as fixture from "./fixture";
import { FIND_MANAGERS_FIXTURE } from "./managers-fixture";

/** Development-only: serve every call from the demo fixture. */
export const USE_FIXTURE = process.env.NEXT_PUBLIC_USE_FIXTURE === "1";

/** Codes the client understands: the contract's, plus a dropped connection. */
export type ClientErrorCode = ApiErrorCode | "network";

/** Plain-words fallback per error code, used when the server gave no usable message. */

const PLAIN: Record<ClientErrorCode, string> = {
  invalid_input: "Something in the form needs another look.",
  field_too_long: "That text is too long.",
  not_found: "We couldn't find that.",
  conflict: "That's already been done.",
  unauthorized: "That admin secret didn't work.",
  payload_too_large: "That's too long to send.",
  unsupported_media_type: "That couldn't be sent. Reload the page and try again.",
  llm_unavailable: "The AI step didn't finish. Try again in a moment.",
  unavailable: "Busy right now, trying again…",
  internal: "Something went wrong on our side. Try again in a moment.",
  rate_limited: "That's a lot of tries in a row. Wait a few seconds and try again.",
  network: "Can't reach the server. Check the connection and try again.",
};

export class ApiRequestError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly field?: string;
  constructor(code: ClientErrorCode, message: string, status: number, field?: string) {
    super(message);
    this.name = "ApiRequestError";
    this.code = code;
    this.status = status;
    this.field = field;
  }
}

export function isApiError(e: unknown, code?: ApiRequestError["code"]): e is ApiRequestError {
  return e instanceof ApiRequestError && (code === undefined || e.code === code);
}

/** Plain message for any thrown value. Never a stack trace. */
export function plainError(e: unknown): string {
  if (e instanceof ApiRequestError) return e.message;
  return PLAIN.internal;
}

const CODES = new Set<string>(Object.keys(PLAIN));

function looksTechnical(msg: string): boolean {
  return msg.length > 240 || /\b(at |Error:|TypeError|stack|ECONN|SQLITE|undefined|null)\b/.test(msg);
}

async function toError(res: Response): Promise<ApiRequestError> {
  let code: ClientErrorCode =
    res.status === 404
      ? "not_found"
      : res.status === 401
        ? "unauthorized"
        : res.status === 409
          ? "conflict"
          : res.status === 413
            ? "payload_too_large"
            : res.status === 415
              ? "unsupported_media_type"
              : res.status === 429
                ? "rate_limited"
                : res.status === 503
                  ? "unavailable"
                  : "internal";
  let message = "";
  let field: string | undefined;
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string; field?: string } };
    if (body?.error?.code && CODES.has(body.error.code)) code = body.error.code as ClientErrorCode;
    if (typeof body?.error?.message === "string") message = body.error.message;
    field = body?.error?.field;
  } catch {
    // Not JSON (proxy page, tunnel error): fall back to the plain message.
  }
  // Server messages are plain by contract; keep a guard so a stray stack never reaches the screen.
  if (!message || looksTechnical(message) || code === "internal" || code === "rate_limited" || code === "unavailable") message = PLAIN[code];
  return new ApiRequestError(code, message, res.status, field);
}

export interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  adminSecret?: string;
  signal?: AbortSignal;
  /** Give up after this long (ms) with a plain "network" error. Default REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
}

/** No request may hang the page: a tunnel that swallows a response turns into a retryable error. */
export const REQUEST_TIMEOUT_MS = 10_000;

export async function requestJson<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  // Every POST is JSON (the server rejects anything else), even with an empty body.
  const body = method === "POST" ? JSON.stringify(opts.body ?? {}) : undefined;
  const headers: Record<string, string> = { accept: "application/json" };
  if (method === "POST") headers["content-type"] = "application/json";
  if (opts.adminSecret) headers[ADMIN_SECRET_HEADER] = opts.adminSecret;

  // One controller for both the caller's abort and the timeout (covers reading the body too).
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const onCallerAbort = () => ctrl.abort();
  if (opts.signal?.aborted) ctrl.abort();
  else opts.signal?.addEventListener("abort", onCallerAbort, { once: true });
  const failed = (e: unknown, fallback: ApiRequestError): never => {
    if (timedOut) throw new ApiRequestError("network", PLAIN.network, 0);
    if ((e as { name?: string })?.name === "AbortError") throw e;
    throw fallback;
  };

  try {
    let res: Response;
    try {
      res = await fetch(path, {
        method,
        headers,
        body,
        credentials: "same-origin",
        cache: "no-store",
        signal: ctrl.signal,
      });
    } catch (e) {
      return failed(e, new ApiRequestError("network", PLAIN.network, 0));
    }
    if (!res.ok) throw await toError(res);
    try {
      return (await res.json()) as T;
    } catch (e) {
      return failed(e, new ApiRequestError("internal", PLAIN.internal, res.status));
    }
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onCallerAbort);
  }
}

// ---------------------------------------------------------------- checks

export function createCheck(body: CreateCheckRequest): Promise<CreateCheckResponse> {
  if (USE_FIXTURE) return fixture.createCheck(body);
  return requestJson(API_PATHS.checks, { body });
}

export function getCheck(id: string, signal?: AbortSignal): Promise<BoardSnapshot> {
  if (USE_FIXTURE) return fixture.getCheck(id);
  return requestJson(API_PATHS.check(id), { signal });
}

export function submitOffer(id: string, offerText: string): Promise<OfferResponse> {
  if (USE_FIXTURE) return fixture.submitOffer(id, offerText);
  return requestJson(API_PATHS.checkOffer(id), { body: { offerText } });
}

export function getBrief(id: string): Promise<BriefPage> {
  if (USE_FIXTURE) return fixture.getBrief(id);
  return requestJson(API_PATHS.brief(id));
}

/** Managers, phase 2: top managers for creators like you, with the referral path. Read-only. */
export function findManagers(creatorId?: string, signal?: AbortSignal): Promise<FindManagersResponse> {
  if (USE_FIXTURE) return Promise.resolve(FIND_MANAGERS_FIXTURE);
  return requestJson(API_PATHS.findManagers(creatorId), { signal });
}

// ---------------------------------------------------------------- phone pages

export function getMutualPage(token: string): Promise<MutualPage> {
  if (USE_FIXTURE) return fixture.getMutualPage(token);
  return requestJson(API_PATHS.mutualPage(token));
}

export function forwardRoute(token: string): Promise<ForwardResponse> {
  if (USE_FIXTURE) return fixture.forwardRoute();
  return requestJson(API_PATHS.forward(token), { body: {} });
}

export function getInsiderPage(token: string): Promise<InsiderPage> {
  if (USE_FIXTURE) return fixture.getInsiderPage(token);
  return requestJson(API_PATHS.insiderPage(token));
}

export function answerRoute(token: string, body: AnswerRequest): Promise<AnswerResponse> {
  if (USE_FIXTURE) return fixture.answerRoute(body);
  return requestJson(API_PATHS.answer(token), { body });
}

export function joinSlot(body: JoinRequest): Promise<JoinResponse> {
  if (USE_FIXTURE) return fixture.joinSlot(body);
  return requestJson(API_PATHS.join, { body });
}

export function getJoinStatus(token: string): Promise<JoinStatusResponse> {
  if (USE_FIXTURE) return fixture.getJoinStatus(token);
  return requestJson(API_PATHS.joinStatus(token));
}

// ---------------------------------------------------------------- admin

/** A 401 on a presenter action (start a check, paste an offer): unlock /admin first. */
export function needsPresenterUnlock(e: unknown): boolean {
  return isApiError(e, "unauthorized");
}

export const admin = {
  /** Sets the presenter cookie so `/` and the offer box work without the secret. */
  session: (secret: string): Promise<unknown> =>
    USE_FIXTURE ? fixture.ok() : requestJson(API_PATHS.adminSession, { adminSecret: secret, method: "POST" }),
  state: (secret: string): Promise<AdminStateResponse> =>
    USE_FIXTURE ? fixture.adminState() : requestJson(API_PATHS.adminState, { adminSecret: secret }),
  reset: (secret: string): Promise<AdminOkResponse> =>
    USE_FIXTURE ? fixture.ok() : requestJson(API_PATHS.adminReset, { adminSecret: secret, body: {} }),
  replay: (secret: string, checkId: string, speed: number): Promise<AdminReplayResponse> =>
    USE_FIXTURE
      ? fixture.adminReplay(checkId)
      : requestJson(API_PATHS.adminReplay, { adminSecret: secret, body: { checkId, speed } }),
  replayGolden: (secret: string, speed: number): Promise<AdminReplayResponse> =>
    USE_FIXTURE
      ? fixture.adminReplay("demo-golden")
      : requestJson(API_PATHS.adminReplay, { adminSecret: secret, body: { source: "golden", speed } }),
  saveGolden: (secret: string, checkId: string): Promise<AdminGoldenSaveResponse> =>
    USE_FIXTURE
      ? fixture.adminGoldenSave(checkId)
      : requestJson(API_PATHS.adminGoldenSave, { adminSecret: secret, body: { checkId } }),
  triggerAnswer: (secret: string, checkId: string, who: "judge_b" | "late"): Promise<AdminTriggerAnswerResponse> =>
    USE_FIXTURE
      ? fixture.adminTrigger(who)
      : requestJson(API_PATHS.adminTriggerAnswer, { adminSecret: secret, body: { checkId, who } }),
  stall: (secret: string, checkId: string): Promise<AdminStallResponse> =>
    USE_FIXTURE ? fixture.adminStall() : requestJson(API_PATHS.adminStall, { adminSecret: secret, body: { checkId } }),
  buildBrief: (secret: string, checkId: string): Promise<AdminBuildBriefResponse> =>
    USE_FIXTURE
      ? fixture.adminBuildBrief()
      : requestJson(API_PATHS.adminBuildBrief, { adminSecret: secret, body: { checkId } }),
  demoMode: (secret: string, on: boolean): Promise<AdminDemoModeResponse> =>
    USE_FIXTURE ? fixture.adminDemoMode(on) : requestJson(API_PATHS.adminDemoMode, { adminSecret: secret, body: { on } }),
};
