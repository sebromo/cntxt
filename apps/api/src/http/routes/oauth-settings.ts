import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/shared";
import type { OAuthSettingsService } from "@cntxt/backend/oauth-settings";

interface OAuthSettingsActor {
  id: string;
  email: string;
  name?: string;
}

type ActorResolver = (request: Request, response: Response) => Promise<OAuthSettingsActor | null>;

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (actor: OAuthSettingsActor, request: Request) => Promise<unknown>
  ): RequestHandler =>
  (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        sendJson(response, await operation(actor, request));
      })
      .catch((error: unknown) => {
        if (error instanceof ApplicationError) {
          sendJson(
            response,
            { error: { code: error.code, message: error.message } },
            error.code === "ADMIN_REQUIRED" ? 403 : error.kind === "validation" ? 422 : 500
          );
          return;
        }
        next(error);
      });
  };

export const createOAuthSettingsRouter = (
  service: Pick<OAuthSettingsService, "read" | "update">,
  resolveActor: ActorResolver,
  requireMutationOrigin: RequestHandler
): Router => {
  const router = Router();
  const get = execute(resolveActor, (actor) => service.read(actor.id));
  const update = execute(resolveActor, (actor, request) => service.update(actor.id, request.body));
  const bodyParser = express.json({ limit: "16kb" });

  for (const path of ["/api/admin/server/authentication", "/api/admin/auth-settings"]) {
    router.get(path, get);
    router.put(path, requireMutationOrigin, bodyParser, update);
  }
  return router;
};
