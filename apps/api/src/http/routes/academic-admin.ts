import express, { Router, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/shared";
import type { AcademicAdminService } from "@cntxt/backend/academic-administration";

type AcademicEntity = "teacher" | "student" | "course" | "group" | "enrollment";
const academicEntities = new Set<string>(["teacher", "student", "course", "group", "enrollment"]);
const isAcademicEntity = (value: string): value is AcademicEntity => academicEntities.has(value);

type ActorResolver = (request: Request, response: Response) => Promise<{ id: string } | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string, isValidationError: boolean): number => {
  if (isValidationError) return 422;
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (["PERMISSION_REQUIRED", "ADMIN_REQUIRED", "ORIGIN_NOT_ALLOWED"].includes(code)) return 403;
  if (["ENTITY_NOT_FOUND", "OVERRIDE_NOT_FOUND", "TEACHER_IDENTITY_LINK_NOT_FOUND"].includes(code)) return 404;
  if (code === "TEACHER_NOT_FOUND" && !isValidationError) return 404;
  if (["ACADEMIC_RECORD_EXISTS", "TEACHER_IDENTITY_CONFLICT"].includes(code)) return 409;
  if (["INVALID_JSON", "INVALID_ID", "INVALID_ADMIN_BODY"].includes(code)) return 400;
  if (
    [
      "ACADEMIC_INTEGRITY_ERROR",
      "INVALID_EMAIL",
      "INVALID_ENROLLMENT_STATUS",
      "INVALID_ENTITY_KEY",
      "INVALID_FIELDS",
      "EMPTY_UPDATE",
      "VERIFIED_IDENTITY_REQUIRED"
    ].includes(code)
  ) {
    return 422;
  }
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: { id: string }) => Promise<void>
  ): RequestHandler =>
  (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        await operation(request, response, actor);
      })
      .catch((error: unknown) => {
        if (error instanceof ApplicationError) {
          sendJson(
            response,
            { error: { code: error.code, message: error.message } },
            statusFor(error.code, error.kind === "validation")
          );
          return;
        }
        next(error);
      });
  };

const invalidBody = (response: Response): void => {
  sendJson(response, { error: { code: "INVALID_ADMIN_BODY", message: "El cuerpo administrativo no es válido." } }, 400);
};

const stringRecord = (value: unknown): Record<string, string> | null => {
  if (!isRecord(value) || Object.values(value).some((field) => typeof field !== "string")) return null;
  return value as Record<string, string>;
};

const pageNumber = (request: Request, name: string, fallback: number): number | null => {
  const raw = request.query[name];
  if (raw === undefined) return fallback;
  if (Array.isArray(raw)) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
};

const singleParam = (request: Request, name: string): string | null => {
  const value = request.params[name];
  return typeof value === "string" && value && !value.includes("/") ? value : null;
};

export const createAcademicAdminRouter = (
  service: Pick<
    AcademicAdminService,
    | "listRecords"
    | "writeRecord"
    | "removeOverride"
    | "auditHistory"
    | "identityOptions"
    | "linkTeacherIdentity"
    | "unlinkTeacherIdentity"
  >,
  resolveActor: ActorResolver,
  defaultPeriod: string
): Router => {
  const router = Router();
  const jsonParser = express.json({ limit: "1mb" });
  const parseJson = (request: Request, response: Response): Promise<void> =>
    new Promise((resolve, reject) => {
      jsonParser(request, response, (error) => (error ? reject(error) : resolve()));
    });

  router.get(
    "/api/admin/records",
    execute(resolveActor, async (request, response, actor) => {
      const entity = typeof request.query.entity === "string" ? request.query.entity : "";
      if (!isAcademicEntity(entity)) {
        sendJson(
          response,
          { error: { code: "INVALID_ENTITY", message: "La entidad solicitada no está habilitada." } },
          422
        );
        return;
      }
      const limit = pageNumber(request, "limit", 50);
      const offset = pageNumber(request, "offset", 0);
      if (limit === null || offset === null) {
        sendJson(response, { error: { code: "INVALID_PAGE", message: "La paginación no es válida." } }, 422);
        return;
      }
      const search = typeof request.query.q === "string" ? request.query.q : "";
      const period = typeof request.query.period === "string" ? request.query.period : defaultPeriod;
      sendJson(response, await service.listRecords(actor.id, entity, search, period, limit, offset));
    })
  );

  router.post(
    "/api/admin/records",
    execute(resolveActor, async (request, response, actor) => {
      await parseJson(request, response);
      if (!isRecord(request.body)) return invalidBody(response);
      if (typeof request.body.entity !== "string" || !isAcademicEntity(request.body.entity)) {
        sendJson(
          response,
          { error: { code: "INVALID_ENTITY", message: "La entidad solicitada no está habilitada." } },
          422
        );
        return;
      }
      const key = stringRecord(request.body.key);
      const fields = stringRecord(request.body.fields);
      if (!key || !fields) {
        sendJson(
          response,
          { error: { code: "INVALID_ADMIN_FIELDS", message: "Los campos deben ser valores de texto." } },
          422
        );
        return;
      }
      await service.writeRecord(actor.id, request.body.entity, key, fields, true);
      sendJson(response, { saved: true });
    })
  );

  router.put(
    "/api/admin/records",
    execute(resolveActor, async (request, response, actor) => {
      await parseJson(request, response);
      if (!isRecord(request.body)) return invalidBody(response);
      if (typeof request.body.entity !== "string" || !isAcademicEntity(request.body.entity)) {
        sendJson(
          response,
          { error: { code: "INVALID_ENTITY", message: "La entidad solicitada no está habilitada." } },
          422
        );
        return;
      }
      const key = stringRecord(request.body.key);
      const fields = stringRecord(request.body.fields);
      if (!key || !fields) {
        sendJson(
          response,
          { error: { code: "INVALID_ADMIN_FIELDS", message: "Los campos deben ser valores de texto." } },
          422
        );
        return;
      }
      await service.writeRecord(actor.id, request.body.entity, key, fields, false);
      sendJson(response, { saved: true });
    })
  );

  router.delete(
    "/api/admin/overrides",
    execute(resolveActor, async (request, response, actor) => {
      await parseJson(request, response);
      if (!isRecord(request.body)) return invalidBody(response);
      if (
        typeof request.body.entity !== "string" ||
        !isAcademicEntity(request.body.entity) ||
        typeof request.body.field !== "string"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_OVERRIDE", message: "La corrección local no está identificada." } },
          422
        );
        return;
      }
      const key = stringRecord(request.body.key);
      if (!key) {
        sendJson(
          response,
          { error: { code: "INVALID_ADMIN_FIELDS", message: "Los campos deben ser valores de texto." } },
          422
        );
        return;
      }
      await service.removeOverride(actor.id, request.body.entity, key, request.body.field);
      sendJson(response, { removed: true });
    })
  );

  router.get(
    "/api/admin/audit",
    execute(resolveActor, async (request, response, actor) => {
      const limit = pageNumber(request, "limit", 50);
      const offset = pageNumber(request, "offset", 0);
      if (limit === null || offset === null) {
        sendJson(response, { error: { code: "INVALID_PAGE", message: "La paginación no es válida." } }, 422);
        return;
      }
      sendJson(response, await service.auditHistory(actor.id, limit, offset));
    })
  );

  router.get(
    "/api/admin/teacher-links",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.identityOptions(actor.id));
    })
  );

  router.post(
    "/api/admin/teacher-links",
    execute(resolveActor, async (request, response, actor) => {
      await parseJson(request, response);
      if (
        !isRecord(request.body) ||
        typeof request.body.teacherId !== "string" ||
        typeof request.body.authUserId !== "string"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_TEACHER_LINK", message: "Indica el docente y la cuenta verificada." } },
          422
        );
        return;
      }
      await service.linkTeacherIdentity(actor.id, request.body.teacherId, request.body.authUserId);
      sendJson(response, { linked: true });
    })
  );

  router.delete(
    "/api/admin/teacher-links/:teacherId",
    execute(resolveActor, async (request, response, actor) => {
      const teacherId = singleParam(request, "teacherId");
      if (!teacherId) {
        sendJson(response, { error: { code: "INVALID_ID", message: "El identificador no es válido." } }, 400);
        return;
      }
      await service.unlinkTeacherIdentity(actor.id, teacherId);
      sendJson(response, { unlinked: true });
    })
  );

  const bodyParserErrors: ErrorRequestHandler = (error, request, response, next) => {
    if (!request.path.startsWith("/api/")) {
      next(error);
      return;
    }
    const type =
      typeof error === "object" && error !== null && "type" in error && typeof error.type === "string"
        ? error.type
        : "";
    if (type === "entity.parse.failed") {
      sendJson(response, { error: { code: "INVALID_JSON", message: "El cuerpo debe ser JSON válido." } }, 400);
      return;
    }
    if (type === "entity.too.large") {
      sendJson(response, { error: { code: "PAYLOAD_TOO_LARGE", message: "El cuerpo es demasiado grande." } }, 413);
      return;
    }
    next(error);
  };
  router.use(bodyParserErrors);
  return router;
};
