import type { ApiErrorBody } from "@cntxt/shared";
import { ApplicationError } from "./application/errors";
import { ProjectValidationError } from "./domain/projects/project-policy";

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
      : error instanceof ApplicationError
        ? new HttpError(applicationErrorStatus(error.code), error.code, error.message, error.details)
        : error instanceof ProjectValidationError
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

const applicationErrorStatus = (code: string): number => {
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (["PERMISSION_REQUIRED", "GROUP_FORBIDDEN", "TEAM_SELECTION_NOT_ALLOWED"].includes(code)) {
    return 403;
  }
  if (["GROUP_NOT_FOUND", "CURRICULUM_NOT_FOUND", "IMPORT_NOT_FOUND", "TEAM_NOT_FOUND"].includes(code)) return 404;
  if (
    [
      "GROUP_MISMATCH",
      "PROJECT_CONFLICT",
      "DRAFT_CONFLICT",
      "TEACHER_ASSIGNMENT_INCOMPLETE",
      "IMPORT_NOT_READY",
      "IMPORT_IN_PROGRESS",
      "IMPORT_PREVIEW_EXPIRED",
      "IMPORT_PREVIEW_STALE",
      "TEAM_SELECTION_CLOSED",
      "SUBMISSION_LOCKED",
      "SUBMISSION_REQUIRED",
      "EVALUATION_ALREADY_PUBLISHED"
    ].includes(code)
  ) {
    return 409;
  }
  if (code === "IMPORT_ROW_LIMIT") return 413;
  if (
    [
      "INVALID_JSON",
      "INVALID_GROUP",
      "INVALID_DRAFT_VERSION",
      "INVALID_ID",
      "INVALID_PAGE",
      "INVALID_FILE_HASH",
      "IMPORT_NO_ACCEPTED_ROWS",
      "IMPORT_CONFIRMATION_REQUIRED"
    ].includes(code)
  ) {
    return 400;
  }
  if (
    code === "VALIDATION_ERROR" ||
    code === "PROJECT_INTEGRITY_ERROR" ||
    code === "DRAFT_INTEGRITY_ERROR" ||
    code === "INVALID_INTEGRATION" ||
    code === "INVALID_TEAM_SELECTION" ||
    code === "INVALID_EVALUATION" ||
    code === "INCOMPLETE_EVALUATION" ||
    code === "SUBMISSION_TOO_LONG" ||
    code === "INVALID_SUBMISSION"
  ) {
    return 422;
  }
  return 500;
};
