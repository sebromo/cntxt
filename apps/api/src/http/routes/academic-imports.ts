import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express, { Router, type Request, type RequestHandler, type Response } from "express";
import multer from "multer";
import type { Logger } from "pino";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { AcademicDataActor } from "@cntxt/backend/application/academic-data/academic-data-service";
import type { AcademicImportService } from "@cntxt/backend/application/academic-imports/academic-import-service";
import type { AcademicImportRecords, AcademicImportRowKind } from "@cntxt/backend/application/academic-imports/model";

export type AcademicCsvReader = (path: string) => AcademicImportRecords;

type ActorResolver = (request: Request, response: Response) => Promise<AcademicDataActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const statusFor = (code: string): number => {
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (code === "PERMISSION_REQUIRED") return 403;
  if (code === "IMPORT_NOT_FOUND") return 404;
  if (["IMPORT_NOT_READY", "IMPORT_IN_PROGRESS", "IMPORT_PREVIEW_EXPIRED", "IMPORT_PREVIEW_STALE"].includes(code)) {
    return 409;
  }
  if (code === "IMPORT_ROW_LIMIT") return 413;
  if (
    [
      "INVALID_PAGE",
      "INVALID_FILE_HASH",
      "IMPORT_NO_ACCEPTED_ROWS",
      "IMPORT_CONFIRMATION_REQUIRED",
      "INVALID_IMPORT_ROW_KIND",
      "INVALID_IMPORT_ID"
    ].includes(code)
  ) {
    return 422;
  }
  return 500;
};

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const sendApplicationError = (error: unknown, response: Response, next: (error?: unknown) => void): void => {
  if (error instanceof ApplicationError) {
    sendJson(response, { error: { code: error.code, message: error.message } }, statusFor(error.code));
    return;
  }
  next(error);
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
      .catch((error: unknown) => sendApplicationError(error, response, next));
  };

const singlePathId = (request: Request, name: string): string | null => {
  const value = request.params[name];
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
};

const pageNumber = (request: Request, name: string, fallback: number): number => {
  const raw = request.query[name];
  if (raw === undefined) return fallback;
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) return Number.NaN;
  return Number(raw);
};

const uploadDirectories = new WeakMap<Request, string>();
const uploadCsv = multer({
  storage: multer.diskStorage({
    destination: (request, _file, callback) => {
      try {
        const directory = mkdtempSync(join(tmpdir(), "cntxt-academic-upload-"));
        uploadDirectories.set(request, directory);
        callback(null, directory);
      } catch (error) {
        callback(error as Error, "");
      }
    },
    filename: (_request, _file, callback) => callback(null, randomUUID())
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 0, parts: 1, fieldNameSize: 32 }
}).single("file");

export const createAcademicImportsRouter = (
  service: Pick<
    AcademicImportService,
    "list" | "get" | "delete" | "rows" | "refreshPreview" | "apply" | "authorize" | "prepare"
  >,
  resolveActor: ActorResolver,
  logger: Logger,
  readCsv: AcademicCsvReader
): Router => {
  const router = Router();

  router.get(
    "/api/admin/imports",
    execute(resolveActor, async (request, response, actor) => {
      const limit = pageNumber(request, "limit", 50);
      const offset = pageNumber(request, "offset", 0);
      sendJson(response, await service.list(actor.id, limit, offset));
    })
  );
  router.get(
    "/api/admin/imports/:importId",
    execute(resolveActor, async (request, response, actor) => {
      const importId = singlePathId(request, "importId");
      if (!importId) {
        sendJson(response, { error: { code: "INVALID_IMPORT_ID", message: "El identificador no es válido." } }, 422);
        return;
      }
      sendJson(response, await service.get(actor.id, importId));
    })
  );
  router.delete(
    "/api/admin/imports/:importId",
    execute(resolveActor, async (request, response, actor) => {
      const importId = singlePathId(request, "importId");
      if (!importId) {
        sendJson(response, { error: { code: "INVALID_IMPORT_ID", message: "El identificador no es válido." } }, 422);
        return;
      }
      await service.delete(actor.id, importId);
      sendJson(response, { deleted: true });
    })
  );
  router.get(
    "/api/admin/imports/:importId/rows",
    execute(resolveActor, async (request, response, actor) => {
      const importId = singlePathId(request, "importId");
      const kind = request.query.kind;
      if (!importId) {
        sendJson(response, { error: { code: "INVALID_IMPORT_ID", message: "El identificador no es válido." } }, 422);
        return;
      }
      if (kind !== "errors" && kind !== "warnings" && kind !== "discrepancies") {
        sendJson(
          response,
          { error: { code: "INVALID_IMPORT_ROW_KIND", message: "El tipo de filas solicitado no es válido." } },
          422
        );
        return;
      }
      sendJson(
        response,
        await service.rows(
          actor.id,
          importId,
          kind satisfies AcademicImportRowKind,
          pageNumber(request, "limit", 50),
          pageNumber(request, "offset", 0)
        )
      );
    })
  );
  router.post(
    "/api/admin/imports/:importId/preview",
    execute(resolveActor, async (request, response, actor) => {
      const importId = singlePathId(request, "importId");
      if (!importId) {
        sendJson(response, { error: { code: "INVALID_IMPORT_ID", message: "El identificador no es válido." } }, 422);
        return;
      }
      sendJson(response, await service.refreshPreview(actor.id, importId));
    })
  );
  router.post(
    "/api/admin/imports/:importId/apply",
    express.json({ limit: "2kb" }),
    execute(resolveActor, async (request, response, actor) => {
      const importId = singlePathId(request, "importId");
      if (!importId) {
        sendJson(response, { error: { code: "INVALID_IMPORT_ID", message: "El identificador no es válido." } }, 422);
        return;
      }
      const confirmed = isRecord(request.body) && request.body.confirm === true;
      sendJson(response, await service.apply(actor.id, importId, confirmed));
    })
  );
  router.post("/api/admin/imports", (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        await service.authorize(actor.id);
        uploadCsv(request, response, (uploadError) => {
          const directory = uploadDirectories.get(request);
          const cleanup = async (): Promise<void> => {
            if (directory) await rm(directory, { recursive: true, force: true });
          };
          const cleanupThen = async (operation: () => void): Promise<void> => {
            await cleanup();
            operation();
          };
          if (uploadError) {
            void cleanupThen(() => {
              const tooLarge = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE";
              sendJson(
                response,
                {
                  error: {
                    code: tooLarge ? "UPLOAD_TOO_LARGE" : "INVALID_UPLOAD",
                    message: tooLarge
                      ? "El archivo supera el límite de 25 MiB. Selecciona un CSV más pequeño."
                      : "No se pudo recibir el archivo CSV."
                  }
                },
                tooLarge ? 413 : 400
              );
            }).catch(next);
            return;
          }
          const file = request.file;
          if (!file || !directory) {
            void cleanupThen(() =>
              sendJson(
                response,
                { error: { code: "CSV_REQUIRED", message: "Selecciona un archivo CSV para importar." } },
                400
              )
            ).catch(next);
            return;
          }
          void (async () => {
            const hash = createHash("sha256");
            for await (const chunk of createReadStream(file.path)) hash.update(chunk);
            const phaseDurationsMs: Record<string, number> = {};
            const result = await service.prepare(
              actor.id,
              readCsv(file.path),
              hash.digest("hex"),
              (phase, durationMs) => {
                phaseDurationsMs[phase] = (phaseDurationsMs[phase] ?? 0) + Math.round(durationMs);
              },
              {
                onCreated: (importId) => sendJson(response, { importId, status: "parsing" }, 202),
                onProgress: (phase, processedRows) =>
                  logger.info({ phase, processedRows }, "Academic CSV import progress")
              }
            );
            logger.info(
              {
                importId: result.importId,
                status: result.status,
                sourceRows: result.sourceRows,
                phaseDurationsMs
              },
              "Academic CSV import phases"
            );
            if (!response.headersSent) sendJson(response, result, 201);
          })()
            .catch((error: unknown) => {
              if (response.headersSent) logger.error({ err: error }, "Academic CSV import failed after acceptance");
              else sendApplicationError(error, response, next);
            })
            .finally(() => {
              void cleanup().catch((error: unknown) => {
                if (response.headersSent) logger.error({ err: error }, "Failed to clean up temporary academic upload");
                else next(error);
              });
            });
        });
      })
      .catch((error: unknown) => sendApplicationError(error, response, next));
  });

  return router;
};
