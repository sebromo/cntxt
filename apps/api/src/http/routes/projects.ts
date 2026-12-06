import express, { Router, type ErrorRequestHandler, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { ProjectActor } from "@cntxt/backend/application/ports/project-repository";
import type { ProjectService } from "@cntxt/backend/application/projects/project-service";
import { ProjectValidationError } from "@cntxt/backend/domain/projects/project-policy";

type ActorResolver = (request: Request, response: Response) => Promise<ProjectActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const groupIdFor = (request: Request): string | undefined => {
  const value = request.params.groupId;
  return Array.isArray(value) ? value[0] : value;
};

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string): number => {
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (code === "PERMISSION_REQUIRED" || code === "GROUP_FORBIDDEN") return 403;
  if (code === "GROUP_NOT_FOUND" || code === "CURRICULUM_NOT_FOUND") return 404;
  if (["GROUP_MISMATCH", "PROJECT_CONFLICT", "DRAFT_CONFLICT", "TEACHER_ASSIGNMENT_INCOMPLETE"].includes(code)) {
    return 409;
  }
  if (code === "INVALID_DRAFT_VERSION" || code === "INVALID_GROUP") return 400;
  if (
    code === "VALIDATION_ERROR" ||
    code === "PROJECT_INTEGRITY_ERROR" ||
    code === "DRAFT_INTEGRITY_ERROR" ||
    code === "INVALID_INTEGRATION"
  ) {
    return 422;
  }
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: ProjectActor) => Promise<void>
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
        if (error instanceof ProjectValidationError) {
          sendJson(response, { error: { code: error.code, message: error.message, details: error.details } }, 422);
          return;
        }
        if (error instanceof ApplicationError) {
          sendJson(
            response,
            {
              error: {
                code: error.code,
                message: error.message,
                ...(error.details === undefined ? {} : { details: error.details })
              }
            },
            statusFor(error.code)
          );
          return;
        }
        next(error);
      });
  };

export const createProjectRouter = (
  service: Pick<ProjectService, "draftsForUser" | "saveDraft" | "projectForGroup" | "saveProject">,
  resolveActor: ActorResolver
): Router => {
  const router = Router();

  router.get(
    "/api/proyectos/borradores",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.draftsForUser(actor));
    })
  );
  router.put(
    "/api/grupos/:groupId/proyecto/borrador",
    express.json({ limit: "1mb" }),
    execute(resolveActor, async (request, response, actor) => {
      const groupId = groupIdFor(request);
      if (!groupId || groupId.includes("/")) {
        sendJson(response, { error: { code: "INVALID_GROUP", message: "El grupo no es válido." } }, 400);
        return;
      }
      if (!isRecord(request.body) || !("payload" in request.body)) {
        sendJson(response, { error: { code: "INVALID_DRAFT", message: "El cuerpo del borrador no es válido." } }, 400);
        return;
      }
      const expectedVersion = request.body.expectedDraftVersion;
      if (
        expectedVersion !== undefined &&
        (typeof expectedVersion !== "number" || !Number.isInteger(expectedVersion) || expectedVersion < 1)
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_DRAFT_VERSION", message: "La versión del borrador no es válida." } },
          400
        );
        return;
      }
      sendJson(response, await service.saveDraft(groupId, request.body.payload, actor, expectedVersion));
    })
  );
  router.get(
    "/api/grupos/:groupId/proyecto",
    execute(resolveActor, async (request, response, actor) => {
      const groupId = groupIdFor(request);
      if (!groupId || groupId.includes("/")) {
        sendJson(response, { error: { code: "INVALID_GROUP", message: "El grupo no es válido." } }, 400);
        return;
      }
      sendJson(response, await service.projectForGroup(groupId, actor));
    })
  );
  const saveProject = execute(resolveActor, async (request, response, actor) => {
    const groupId = groupIdFor(request);
    if (!groupId || groupId.includes("/")) {
      sendJson(response, { error: { code: "INVALID_GROUP", message: "El grupo no es válido." } }, 400);
      return;
    }
    const saved = await service.saveProject(groupId, request.body, actor);
    sendJson(
      response,
      {
        status: "SUCCESS",
        idProyectoAula: saved.id,
        actualizado: saved.updated,
        version: saved.version
      },
      saved.updated ? 200 : 201
    );
  });
  router.put("/api/grupos/:groupId/proyecto", express.json({ limit: "1mb" }), saveProject);
  router.post("/api/grupos/:groupId/proyecto", express.json({ limit: "1mb" }), saveProject);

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
