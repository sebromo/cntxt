import express, { Router, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import { ApplicationError } from "@cntxt/backend/shared";
import type { BrandingImage, BrandingService } from "@cntxt/backend/branding";
import type { SiteBrandingResponse } from "@cntxt/shared";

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
      error.code === "ADMIN_REQUIRED" ? 403 : error.kind === "validation" ? 422 : 500
    );
    return;
  }
  next(error);
};

export const createBrandingRouter = (
  service: Pick<
    BrandingService,
    | "assertAdministrator"
    | "siteBranding"
    | "readLogo"
    | "readBanner"
    | "updateLogo"
    | "removeLogo"
    | "updateBanner"
    | "removeBanner"
    | "updateTheme"
  >,
  resolveActor: ActorResolver,
  requireMutationOrigin: RequestHandler
): Router => {
  const router = Router();
  const actors = new WeakMap<Request, BrandingActor>();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1, fieldNameSize: 32 }
  }).single("file");
  const jsonParser = express.json({ limit: "16kb" });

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

  const serveImage =
    (readImage: () => Promise<BrandingImage | null>, asset: "logo" | "banner"): RequestHandler =>
    (_request, response, next) => {
      void readImage()
        .then((image) => {
          if (!image) {
            sendJson(
              response,
              {
                error: {
                  code: asset === "logo" ? "LOGO_NOT_FOUND" : "BANNER_NOT_FOUND",
                  message: asset === "logo" ? "No hay un logo configurado." : "No hay un banner configurado."
                }
              },
              404
            );
            return;
          }
          response.setHeader("Content-Type", image.mimeType);
          response.setHeader("X-Content-Type-Options", "nosniff");
          response.setHeader("Cache-Control", "no-cache");
          response.status(200).send(Buffer.from(image.content));
        })
        .catch(next);
    };

  const updateImage =
    (
      asset: "logo" | "banner",
      update: (actorUserId: string, content: Uint8Array) => Promise<SiteBrandingResponse>
    ): RequestHandler =>
    (request, response, next) => {
      upload(request, response, (error) => {
        if (error) {
          const tooLarge = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE";
          sendJson(
            response,
            {
              error: {
                code: tooLarge ? "UPLOAD_TOO_LARGE" : "INVALID_UPLOAD",
                message: tooLarge ? `El ${asset} no puede superar 2 MiB.` : "No se pudo recibir el archivo de imagen."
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
          sendJson(
            response,
            { error: { code: `INVALID_${asset.toUpperCase()}`, message: "Selecciona una imagen." } },
            422
          );
          return;
        }
        void update(actor.id, file.buffer)
          .then((result) => sendJson(response, result))
          .catch((serviceError: unknown) => reportError(serviceError, response, next));
      });
    };

  const removeImage =
    (remove: (actorUserId: string) => Promise<SiteBrandingResponse>): RequestHandler =>
    (request, response, next) => {
      void resolveActor(request, response)
        .then(async (actor) => {
          if (response.headersSent) return;
          if (!actor) {
            sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
            return;
          }
          sendJson(response, await remove(actor.id));
        })
        .catch((error: unknown) => reportError(error, response, next));
    };

  router.get("/api/site/branding", (_request, response, next) => {
    void service
      .siteBranding()
      .then((result) => sendJson(response, result))
      .catch(next);
  });
  router.get(
    "/api/site/branding/logo",
    serveImage(() => service.readLogo(), "logo")
  );
  router.get(
    "/api/site/branding/banner",
    serveImage(() => service.readBanner(), "banner")
  );
  router.put(
    "/api/admin/branding/logo",
    requireMutationOrigin,
    requireAdministrator,
    updateImage("logo", (actorUserId, content) => service.updateLogo(actorUserId, content))
  );
  router.delete(
    "/api/admin/branding/logo",
    requireMutationOrigin,
    removeImage((actorUserId) => service.removeLogo(actorUserId))
  );
  router.put(
    "/api/admin/branding/banner",
    requireMutationOrigin,
    requireAdministrator,
    updateImage("banner", (actorUserId, content) => service.updateBanner(actorUserId, content))
  );
  router.delete(
    "/api/admin/branding/banner",
    requireMutationOrigin,
    removeImage((actorUserId) => service.removeBanner(actorUserId))
  );
  router.put(
    "/api/admin/branding/theme",
    requireMutationOrigin,
    requireAdministrator,
    jsonParser,
    (request, response, next) => {
      const actor = actors.get(request);
      if (!actor) {
        next(new Error("Branding administrator context is missing."));
        return;
      }
      void service
        .updateTheme(actor.id, request.body)
        .then((result) => sendJson(response, result))
        .catch((error: unknown) => reportError(error, response, next));
    }
  );

  return router;
};
