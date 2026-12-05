// Typed service failures that route handlers turn into the shared ApiError shape.
import type { ApiErrorCode } from "@/lib/api/contracts";

export class ApiFailure extends Error {
  readonly code: ApiErrorCode;
  readonly field: string | undefined;
  constructor(code: ApiErrorCode, message: string, field?: string) {
    super(message);
    this.name = "ApiFailure";
    this.code = code;
    this.field = field;
  }
}

export function isApiFailure(err: unknown): err is ApiFailure {
  return err instanceof ApiFailure;
}

export const notFound = (what: string) => new ApiFailure("not_found", `${what} not found.`);
export const conflict = (message: string) => new ApiFailure("conflict", message);
