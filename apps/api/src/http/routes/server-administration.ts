import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { ServerAdministrationService } from "@cntxt/backend/application/server-administration/server-administration-service";
import { ServerSettingsPolicyError } from "@cntxt/backend/domain/server-administration/model";

interface ServerAdminActor {
  id: string;
  email: string;
  name?: string;
}

type ActorResolver = (request: Request, response: Response) => Promise<ServerAdminActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string): number => {
  if (code === "ADMIN_REQUIRED") return 403;
  if (code === "CONFIRMATION_REQUIRED") return 422;
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: ServerAdminActor) => Promise<void>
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
        if (error instanceof ServerSettingsPolicyError) {
          sendJson(response, { error: { code: "INVALID_SERVER_SETTINGS", message: error.message } }, 422);
          return;
        }
        next(error);
      });
  };

export const createServerAdministrationRouter = (
  service: Pick<
    ServerAdministrationService,
    | "maintenanceStatus"
    | "read"
    | "updateGeneral"
    | "updateSessions"
    | "updateMaintenance"
    | "cleanup"
    | "diagnosticsFor"
  >,
  resolveActor: ActorResolver,
  requireMutationOrigin: RequestHandler
): Router => {
  const router = Router();

  router.get("/api/site/maintenance", (_request, response, next) => {
    void service
      .maintenanceStatus()
      .then((settings) => sendJson(response, settings))
      .catch(next);
  });
  router.get(
    "/api/admin/server/settings",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.read(actor.id));
    })
  );
  router.put(
    "/api/admin/server/general",
    requireMutationOrigin,
    express.json({ limit: "16kb" }),
    execute(resolveActor, async (request, response, actor) => {
      sendJson(response, await service.updateGeneral(actor.id, request.body));
    })
  );
  router.put(
    "/api/admin/server/sessions",
    requireMutationOrigin,
    express.json({ limit: "16kb" }),
    execute(resolveActor, async (request, response, actor) => {
      sendJson(response, await service.updateSessions(actor.id, request.body));
    })
  );
  router.put(
    "/api/admin/server/maintenance",
    requireMutationOrigin,
    express.json({ limit: "16kb" }),
    execute(resolveActor, async (request, response, actor) => {
      sendJson(response, await service.updateMaintenance(actor.id, request.body));
    })
  );
  router.post(
    "/api/admin/server/cleanup",
    requireMutationOrigin,
    express.json({ limit: "2kb" }),
    execute(resolveActor, async (request, response, actor) => {
      const confirmed = isRecord(request.body) && request.body.confirm === true;
      sendJson(response, await service.cleanup(actor.id, confirmed));
    })
  );
  router.get(
    "/api/admin/server/diagnostics",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.diagnosticsFor(actor.id));
    })
  );

  return router;
};
