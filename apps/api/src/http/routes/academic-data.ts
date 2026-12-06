import { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type {
  AcademicDataActor,
  AcademicDataService
} from "@cntxt/backend/application/academic-data/academic-data-service";

type ActorResolver = (request: Request, response: Response) => Promise<AcademicDataActor | null>;

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string): number => {
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (["PERMISSION_REQUIRED", "GROUP_FORBIDDEN"].includes(code)) return 403;
  if (["GROUP_NOT_FOUND", "CURRICULUM_NOT_FOUND"].includes(code)) return 404;
  if (code === "QUERY_TOO_SHORT") return 422;
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: AcademicDataActor) => Promise<void>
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
          sendJson(response, { error: { code: error.code, message: error.message } }, statusFor(error.code));
          return;
        }
        next(error);
      });
  };

const pathId = (request: Request, name: string): string | null => {
  const value = request.params[name];
  return typeof value === "string" && value.length > 0 && !value.includes("/") ? value : null;
};

export const createAcademicDataRouter = (
  service: Pick<
    AcademicDataService,
    "teacherContext" | "catalogs" | "curriculum" | "studentsForGroup" | "searchIntegrationCourses"
  >,
  resolveActor: ActorResolver
): Router => {
  const router = Router();

  router.get(
    "/api/contexto",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.teacherContext(actor));
    })
  );
  router.get(
    "/api/catalogos",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.catalogs(actor.id));
    })
  );
  router.get(
    "/api/curriculos/:code",
    execute(resolveActor, async (request, response, actor) => {
      const code = pathId(request, "code");
      if (!code) {
        sendJson(response, { error: { code: "INVALID_ID", message: "El identificador no es válido." } }, 400);
        return;
      }
      sendJson(response, await service.curriculum(actor.id, code));
    })
  );
  router.get(
    "/api/grupos/:groupId/estudiantes",
    execute(resolveActor, async (request, response, actor) => {
      const groupId = pathId(request, "groupId");
      if (!groupId) {
        sendJson(response, { error: { code: "INVALID_GROUP", message: "El grupo no es válido." } }, 400);
        return;
      }
      sendJson(response, { estudiantes: await service.studentsForGroup(actor, groupId) });
    })
  );
  router.get(
    "/api/cursos/integracion",
    execute(resolveActor, async (request, response, actor) => {
      const criterion = typeof request.query.q === "string" ? request.query.q : "";
      sendJson(response, { cursos: await service.searchIntegrationCourses(actor.id, criterion) });
    })
  );

  return router;
};
