import type { ApiErrorBody } from "@cntxt/shared";
import { ValidationError } from "@cntxt/shared";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const json = (body: unknown, status = 200, origin = "*"): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": origin,
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST, PUT, DELETE, OPTIONS",
      vary: "Origin"
    }
  });

export const errorResponse = (error: unknown, origin: string): Response => {
  const httpError =
    error instanceof HttpError
      ? error
      : error instanceof ValidationError
        ? new HttpError(422, error.code, error.message, error.details)
        : new HttpError(500, "INTERNAL_ERROR", "Ocurrió un error interno.");
  const body: ApiErrorBody = {
    error: {
      code: httpError.code,
      message: httpError.message,
      ...(httpError.details === undefined ? {} : { details: httpError.details })
    }
  };
  return json(body, httpError.status, origin);
};
