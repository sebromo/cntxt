import { Router, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { BrandingService } from "@cntxt/backend/application/branding/branding-service";
import { BrandingPolicyError } from "@cntxt/backend/domain/server-administration/branding-policy";

interface BrandingActor {
  id: string;
  email: string;
  name?: string;
}

type ActorResolver = (request: Request, response: Response) => Promise<BrandingActor | null>;

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const reportError = (error: unknown, response: Response, next: (error?: unknown) => void): void => {
  if (error instanceof ApplicationError) {
    sendJson(
      response,
      { error: { code: error.code, message: error.message } },
      error.code === "ADMIN_REQUIRED" ? 403 : 500
    );
    return;
  }
  if (error instanceof BrandingPolicyError) {
    sendJson(response, { error: { code: "INVALID_LOGO", message: error.message } }, 422);
    return;
  }
  next(error);
};

export const createBrandingRouter = (
  service: Pick<BrandingService, "assertAdministrator" | "logoUrl" | "readLogo" | "updateLogo" | "removeLogo">,
  resolveActor: ActorResolver,
  requireMutationOrigin: RequestHandler
): Router => {
  const router = Router();
  const actors = new WeakMap<Request, BrandingActor>();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1, fieldNameSize: 32 }
  }).single("file");

  const requireAdministrator: RequestHandler = (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        await service.assertAdministrator(actor.id);
        actors.set(request, actor);
        next();
      })
      .catch((error: unknown) => reportError(error, response, next));
  };

  router.get("/api/site/branding", (_request, response, next) => {
    void service
      .logoUrl()
      .then((result) => sendJson(response, result))
      .catch(next);
  });
  router.get("/api/site/branding/logo", (_request, response, next) => {
    void service
      .readLogo()
      .then((image) => {
        if (!image) {
          sendJson(response, { error: { code: "LOGO_NOT_FOUND", message: "No hay un logo configurado." } }, 404);
          return;
        }
        response.setHeader("Content-Type", image.mimeType);
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cache-Control", "no-cache");
        response.status(200).send(Buffer.from(image.content));
      })
      .catch(next);
  });
  router.put("/api/admin/branding/logo", requireMutationOrigin, requireAdministrator, (request, response, next) => {
    upload(request, response, (error) => {
      if (error) {
        const tooLarge = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
        sendJson(
          response,
          {
            error: {
              code: tooLarge ? "UPLOAD_TOO_LARGE" : "INVALID_UPLOAD",
              message: tooLarge ? "El logo no puede superar 2 MiB." : "No se pudo recibir el archivo de imagen."
            }
          },
          tooLarge ? 413 : 400
        );
        return;
      }
      const actor = actors.get(request);
      if (!actor) {
        next(new Error("Branding administrator context is missing."));
        return;
      }
      const file = request.file;
      if (!file) {
        sendJson(response, { error: { code: "INVALID_LOGO", message: "Selecciona un archivo de imagen." } }, 422);
        return;
      }
      void service
        .updateLogo(actor.id, file.buffer)
        .then((result) => sendJson(response, result))
        .catch((serviceError: unknown) => reportError(serviceError, response, next));
    });
  });
  router.delete("/api/admin/branding/logo", requireMutationOrigin, (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        sendJson(response, await service.removeLogo(actor.id));
      })
      .catch((error: unknown) => reportError(error, response, next));
  });

  return router;
};
