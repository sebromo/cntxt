import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import pinoHttp from "pino-http";
import type { Logger } from "pino";
import { normalizeEmailDomains, type AuthUser } from "@cntxt/shared";
import { fetchApi, isAcademicAdmin, prepareAcademicImport, type BackendEnv } from "@cntxt/backend";
import { isAllowedGoogleIdentity, type createAuth } from "./auth";
import type { AuthRuntimeSnapshot } from "./auth-runtime";
import { readAcademicCsv } from "./academic-csv";
import { OAuthSettingsValidationError } from "./oauth-settings";
import type { OAuthSettingsStore } from "./oauth-settings-store";

type AuthInstance = ReturnType<typeof createAuth>;
type AuthSnapshot = Pick<
  AuthRuntimeSnapshot,
  "auth" | "allowedOrigins" | "allowedDomains" | "passwordEnabled" | "googleEnabled"
>;
type AuthSource = AuthInstance | { snapshot: () => AuthSnapshot };

const staticAuthSnapshot = (auth: AuthInstance, env: BackendEnv): AuthSnapshot => {
  const mode = process.env.AUTH_MODE ?? "password";
  return {
    auth,
    allowedOrigins: env.ALLOWED_ORIGIN.split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    allowedDomains: normalizeEmailDomains(env.GOOGLE_ALLOWED_DOMAINS ?? env.GOOGLE_ALLOWED_DOMAIN),
    passwordEnabled: mode === "password" || mode === "both",
    googleEnabled: mode === "google" || mode === "both"
  };
};

const sendApiResponse = async (
  request: Request,
  response: Response,
  env: BackendEnv,
  trustedUser?: AuthUser | null
): Promise<void> => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }

  const body = request.body instanceof Buffer ? request.body : undefined;
  const apiRequest = new Request(`${request.protocol}://${request.get("host") ?? "localhost"}${request.originalUrl}`, {
    method: request.method,
    headers,
    ...(body && request.method !== "GET" && request.method !== "HEAD" ? { body } : {})
  });
  const apiResponse = await fetchApi(apiRequest, env, trustedUser);
  apiResponse.headers.forEach((value, name) => response.setHeader(name, value));
  response.status(apiResponse.status).send(Buffer.from(await apiResponse.arrayBuffer()));
};

export const createApp = (env: BackendEnv, logger: Logger, auth?: AuthSource, oauthSettings?: OAuthSettingsStore) => {
  const app = express();
  app.set("trust proxy", process.env.TRUST_PROXY ?? "loopback");
  app.use(pinoHttp({ logger }));
  const authSnapshot = (): AuthSnapshot | undefined => {
    if (!auth) return undefined;
    return "snapshot" in auth ? auth.snapshot() : staticAuthSnapshot(auth, env);
  };
  const requestSnapshots = new WeakMap<Request, AuthSnapshot>();
  const snapshotFor = (request: Request): AuthSnapshot | undefined => requestSnapshots.get(request) ?? authSnapshot();
  app.use((request, response, next) => {
    const snapshot = authSnapshot();
    if (snapshot) requestSnapshots.set(request, snapshot);
    const allowedOrigins =
      snapshot?.allowedOrigins ??
      env.ALLOWED_ORIGIN.split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    const origin = request.get("origin");
    if (origin && allowedOrigins.includes(origin)) {
      response.setHeader("access-control-allow-origin", origin);
      response.setHeader("access-control-allow-credentials", "true");
      response.vary("Origin");
    }
    if (request.method === "OPTIONS") {
      if (origin && allowedOrigins.includes(origin)) {
        response.setHeader("access-control-allow-methods", "GET, POST, PUT, DELETE, OPTIONS");
        response.setHeader("access-control-allow-headers", "Authorization, Content-Type, X-Requested-With");
        response.setHeader("access-control-max-age", "600");
      }
      response.status(204).end();
      return;
    }
    next();
  });
  app.get("/api/auth/options", (request, response) => {
    const snapshot = snapshotFor(request);
    response.json({
      passwordEnabled: snapshot?.passwordEnabled ?? false,
      googleEnabled: snapshot?.googleEnabled ?? false
    });
  });
  app.all("/api/auth/*splat", (request, response, next) => {
    const snapshot = snapshotFor(request);
    if (!snapshot) {
      next();
      return;
    }
    void Promise.resolve(toNodeHandler(snapshot.auth)(request, response)).catch(next);
  });
  const handleAuthSettings = async (
    request: Request,
    response: Response,
    next: (error?: unknown) => void
  ): Promise<void> => {
    const snapshot = snapshotFor(request);
    if (!snapshot || !oauthSettings) {
      response
        .status(503)
        .json({ error: { code: "AUTH_SETTINGS_UNAVAILABLE", message: "La configuración OAuth no está disponible." } });
      return;
    }
    const origin = request.get("origin");
    if (
      (request.method !== "GET" && (!origin || !snapshot.allowedOrigins.includes(origin))) ||
      (origin && !snapshot.allowedOrigins.includes(origin))
    ) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return;
    }
    try {
      const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      const user = session?.user;
      if (
        !user ||
        !isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains)
      ) {
        response.status(401).json({ error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión verificada." } });
        return;
      }
      if (!(await isAcademicAdmin(env, user.id))) {
        response
          .status(403)
          .json({ error: { code: "ADMIN_REQUIRED", message: "Se requiere autorización administrativa." } });
        return;
      }
      if (request.method === "GET") {
        response.json(await oauthSettings.read());
        return;
      }
      const settings = await oauthSettings.update(request.body, user.id);
      response.json(settings);
    } catch (error) {
      if (error instanceof OAuthSettingsValidationError) {
        response.status(422).json({ error: { code: "INVALID_AUTH_SETTINGS", message: error.message } });
        return;
      }
      next(error);
    }
  };
  app.get("/api/admin/auth-settings", handleAuthSettings);
  app.put("/api/admin/auth-settings", express.json({ limit: "16kb" }), handleAuthSettings);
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
  app.post("/api/admin/imports", async (request, response, next) => {
    const snapshot = snapshotFor(request);
    const allowedOrigins =
      snapshot?.allowedOrigins ??
      env.ALLOWED_ORIGIN.split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    const origin = request.get("origin");
    if (origin && !allowedOrigins.includes(origin)) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return;
    }
    if (!snapshot) {
      response.status(401).json({ error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } });
      return;
    }
    try {
      const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
      const user = session?.user;
      if (
        !user ||
        !isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains)
      ) {
        response
          .status(401)
          .json({ error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión institucional verificada." } });
        return;
      }
      if (!(await isAcademicAdmin(env, user.id))) {
        response
          .status(403)
          .json({ error: { code: "ADMIN_REQUIRED", message: "Se requiere autorización administrativa." } });
        return;
      }
      uploadCsv(request, response, (uploadError) => {
        const directory = uploadDirectories.get(request);
        const cleanup = async (): Promise<void> => {
          if (directory) await rm(directory, { recursive: true, force: true });
        };
        if (uploadError) {
          void cleanup().finally(() => {
            const tooLarge = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE";
            response.status(tooLarge ? 413 : 400).json({
              error: {
                code: tooLarge ? "UPLOAD_TOO_LARGE" : "INVALID_UPLOAD",
                message: tooLarge
                  ? "El archivo supera el límite de 25 MiB. Selecciona un CSV más pequeño."
                  : "No se pudo recibir el archivo CSV."
              }
            });
          });
          return;
        }
        const file = request.file;
        if (!file || !directory) {
          void cleanup().finally(() =>
            response.status(400).json({
              error: {
                code: "CSV_REQUIRED",
                message: "Selecciona un archivo CSV para importar."
              }
            })
          );
          return;
        }
        void (async () => {
          const hash = createHash("sha256");
          for await (const chunk of createReadStream(file.path)) hash.update(chunk);
          const phaseDurationsMs: Record<string, number> = {};
          const result = await prepareAcademicImport(
            env,
            readAcademicCsv(file.path),
            user.id,
            hash.digest("hex"),
            (phase, durationMs) => {
              phaseDurationsMs[phase] = (phaseDurationsMs[phase] ?? 0) + Math.round(durationMs);
            },
            {
              onCreated: (importId) => response.status(202).json({ importId, status: "parsing" }),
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
          if (!response.headersSent) response.status(201).json(result);
        })()
          .catch((error: unknown) => {
            if (response.headersSent) logger.error({ err: error }, "Academic CSV import failed after acceptance");
            else next(error);
          })
          .finally(cleanup);
      });
    } catch (error) {
      next(error);
    }
  });
  app.use(express.raw({ type: "*/*", limit: process.env.JSON_BODY_LIMIT ?? "1mb" }));
  app.use((request, response, next) => {
    const snapshot = snapshotFor(request);
    const requestEnv = snapshot ? { ...env, ALLOWED_ORIGIN: snapshot.allowedOrigins.join(",") } : env;
    if (!snapshot || request.method === "OPTIONS" || !request.path.startsWith("/api/")) {
      void sendApiResponse(request, response, requestEnv).catch(next);
      return;
    }

    void snapshot.auth.api
      .getSession({ headers: fromNodeHeaders(request.headers) })
      .then((session) => {
        const user = session?.user;
        const trustedUser: AuthUser | null =
          user &&
          isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains)
            ? {
                email: user.email,
                name: user.name,
                picture: user.image ?? undefined,
                subject: user.id
              }
            : null;
        return sendApiResponse(request, response, requestEnv, trustedUser);
      })
      .catch(next);
  });

  const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
    void _next;
    const tooLarge =
      typeof error === "object" && error !== null && "type" in error && error.type === "entity.too.large";
    logger.error({ err: error }, "Express request failed before API handling");
    response.status(tooLarge ? 413 : 500).json({
      error: {
        code: tooLarge ? "PAYLOAD_TOO_LARGE" : "INTERNAL_ERROR",
        message: tooLarge ? "El cuerpo de la solicitud es demasiado grande." : "Ocurrió un error interno."
      }
    });
  };
  app.use(errorHandler);
  return app;
};
