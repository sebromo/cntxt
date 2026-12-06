import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import multer from "multer";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createReadStream } from "node:fs";
import { access, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import pinoHttp from "pino-http";
import type { Logger } from "pino";
import { normalizeEmailDomains, type AuthUser } from "@cntxt/shared";
import {
  fetchApi,
  isAcademicAdmin,
  prepareAcademicImport,
  recordSiteBrandingChange,
  type BackendEnv
} from "@cntxt/backend";
import type { ProjectService } from "@cntxt/backend/application/projects/project-service";
import { isAllowedGoogleIdentity, type createAuth } from "./auth";
import type { AuthRuntimeSnapshot } from "./auth-runtime";
import { readAcademicCsv } from "./academic-csv";
import { OAuthSettingsValidationError } from "./oauth-settings";
import type { OAuthSettingsStore } from "./oauth-settings-store";
import { ServerSettingsStore, ServerSettingsValidationError } from "./server-settings-store";
import { createProjectRouter } from "./http/routes/projects";
import { createAcademicAdminRouter } from "./http/routes/academic-admin";
import type { AcademicAdminService } from "@cntxt/backend/application/academic-admin/academic-admin-service";

type AuthInstance = ReturnType<typeof createAuth>;
type AuthSnapshot = Pick<
  AuthRuntimeSnapshot,
  "auth" | "allowedOrigins" | "allowedDomains" | "passwordEnabled" | "googleEnabled"
>;
type AuthSource = AuthInstance | { snapshot: () => AuthSnapshot };

interface BrandingMetadata {
  fileName: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
}

const brandingDirectory = (): string => process.env.CNTXT_BRANDING_DIR ?? "/var/lib/cntxt/branding";
const brandingMetadataPath = (): string => join(brandingDirectory(), "logo.json");

const readBrandingMetadata = async (): Promise<BrandingMetadata | null> => {
  try {
    const raw = await readFile(brandingMetadataPath(), "utf8");
    const value: unknown = JSON.parse(raw);
    if (
      typeof value !== "object" ||
      value === null ||
      !("fileName" in value) ||
      !("mimeType" in value) ||
      typeof value.fileName !== "string" ||
      !/^logo-[a-f0-9-]+$/.test(value.fileName) ||
      !["image/png", "image/jpeg", "image/webp"].includes(String(value.mimeType))
    ) {
      throw new Error("The persisted CNTXT logo metadata is invalid.");
    }
    return { fileName: value.fileName, mimeType: value.mimeType as BrandingMetadata["mimeType"] };
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
};

const imageMimeType = (file: Buffer): BrandingMetadata["mimeType"] | null => {
  if (file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (file.toString("ascii", 0, 4) === "RIFF" && file.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
};

const cleanupTemporaryUploads = async (): Promise<number> => {
  const entries = await readdir(tmpdir(), { withFileTypes: true });
  let deleted = 0;
  for (const entry of entries) {
    if (!entry.name.startsWith("cntxt-academic-upload-")) continue;
    const path = join(tmpdir(), entry.name);
    const metadata = await lstat(path);
    if (!metadata.isDirectory() || metadata.isSymbolicLink() || Date.now() - metadata.mtimeMs < 24 * 60 * 60 * 1000) {
      continue;
    }
    await rm(path, { recursive: true, force: false });
    deleted += 1;
  }
  return deleted;
};

const readServerDiagnostics = async (env: BackendEnv) => {
  let databaseAvailable = false;
  let migrationVersion: number | null = null;
  let migrationCount = 0;
  if (env.PG_POOL) {
    try {
      const result = await env.PG_POOL.query<{ version: number; count: string }>(
        `SELECT COALESCE(MAX(version), 0)::integer AS version, count(*)::text AS count
         FROM cntxt.schema_migrations`
      );
      databaseAvailable = true;
      migrationVersion = result.rows[0]?.version ?? 0;
      migrationCount = Number(result.rows[0]?.count ?? 0);
    } catch {
      databaseAvailable = false;
    }
  }
  const storage = {
    temporary: false,
    branding: false
  };
  try {
    await access(tmpdir(), fsConstants.R_OK | fsConstants.W_OK);
    storage.temporary = true;
  } catch {
    storage.temporary = false;
  }
  try {
    await access(brandingDirectory(), fsConstants.R_OK | fsConstants.W_OK);
    storage.branding = true;
  } catch {
    storage.branding = false;
  }
  const pool = env.PG_POOL;
  const packageManifest: unknown = JSON.parse(
    await readFile(new URL("../../../package.json", import.meta.url), "utf8")
  );
  const packageVersion =
    typeof packageManifest === "object" &&
    packageManifest !== null &&
    "version" in packageManifest &&
    typeof packageManifest.version === "string"
      ? packageManifest.version
      : "no especificada";
  return {
    applicationVersion: process.env.APP_VERSION ?? packageVersion,
    nodeVersion: process.version,
    environment: process.env.NODE_ENV ?? "development",
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      available: databaseAvailable,
      migrationVersion,
      migrationCount,
      pool: pool
        ? { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }
        : { total: 0, idle: 0, waiting: 0 }
    },
    storage,
    trustProxy: process.env.TRUST_PROXY ?? "loopback",
    paths: {
      application: process.cwd(),
      temporary: tmpdir(),
      branding: brandingDirectory()
    }
  };
};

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

export const createApp = (
  env: BackendEnv,
  logger: Logger,
  auth?: AuthSource,
  oauthSettings?: OAuthSettingsStore,
  serverSettings?: ServerSettingsStore,
  projectService?: ProjectService,
  academicAdminService?: AcademicAdminService
) => {
  const app = express();
  app.set("trust proxy", process.env.TRUST_PROXY ?? "loopback");
  app.use(pinoHttp({ logger }));
  const authSnapshot = (): AuthSnapshot | undefined => {
    if (!auth) return undefined;
    return "snapshot" in auth ? auth.snapshot() : staticAuthSnapshot(auth, env);
  };
  const requestSnapshots = new WeakMap<Request, AuthSnapshot>();
  const snapshotFor = (request: Request): AuthSnapshot | undefined => requestSnapshots.get(request) ?? authSnapshot();
  const requireServerAdministrator = async (request: Request, response: Response): Promise<string | null> => {
    const snapshot = snapshotFor(request);
    if (!snapshot) {
      response.status(503).json({
        error: { code: "SERVER_SETTINGS_UNAVAILABLE", message: "La configuración del servidor no está disponible." }
      });
      return null;
    }
    const origin = request.get("origin");
    const isMutation = request.method !== "GET";
    if (
      (isMutation && (!origin || !snapshot.allowedOrigins.includes(origin))) ||
      (origin && !snapshot.allowedOrigins.includes(origin))
    ) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return null;
    }
    const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    const user = session?.user;
    if (!user || user.emailVerified !== true) {
      response.status(401).json({ error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión verificada." } });
      return null;
    }
    if (!(await isAcademicAdmin(env, user.id))) {
      response
        .status(403)
        .json({ error: { code: "ADMIN_REQUIRED", message: "Se requiere autorización de administrador del sitio." } });
      return null;
    }
    return user.id;
  };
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
    const googleDomains = snapshot?.googleEnabled ? snapshot.allowedDomains : [];
    response.json({
      passwordEnabled: snapshot?.passwordEnabled ?? false,
      googleEnabled: googleDomains.length > 0,
      googleDomains
    });
    app.get("/api/site/maintenance", (_request, response, next) => {
      if (!serverSettings) {
        response.status(503).json({
          error: { code: "SERVER_SETTINGS_UNAVAILABLE", message: "La configuración del servidor no está disponible." }
        });
        return;
      }
      void serverSettings
        .maintenanceStatus()
        .then((settings) => response.json(settings))
        .catch(next);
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
      const actorUserId = await requireServerAdministrator(request, response);
      if (!actorUserId) return;
      if (request.method === "GET") {
        response.json(await oauthSettings.read());
        return;
      }
      const settings = await oauthSettings.update(request.body, actorUserId);
      response.json(settings);
    } catch (error) {
      if (error instanceof OAuthSettingsValidationError) {
        response.status(422).json({ error: { code: "INVALID_AUTH_SETTINGS", message: error.message } });
        return;
      }
      next(error);
    }
  };
  app.get("/api/admin/server/authentication", handleAuthSettings);
  app.put("/api/admin/server/authentication", express.json({ limit: "16kb" }), handleAuthSettings);
  app.get("/api/admin/auth-settings", handleAuthSettings);
  app.put("/api/admin/auth-settings", express.json({ limit: "16kb" }), handleAuthSettings);
  const withServerSettings = async (
    request: Request,
    response: Response,
    next: (error?: unknown) => void,
    operation: (store: ServerSettingsStore, actorUserId: string) => Promise<unknown>
  ): Promise<void> => {
    if (!serverSettings) {
      response.status(503).json({
        error: { code: "SERVER_SETTINGS_UNAVAILABLE", message: "La configuración del servidor no está disponible." }
      });
      return;
    }
    try {
      const actorUserId = await requireServerAdministrator(request, response);
      if (!actorUserId) return;
      response.json(await operation(serverSettings, actorUserId));
    } catch (error) {
      if (error instanceof ServerSettingsValidationError) {
        response.status(422).json({ error: { code: "INVALID_SERVER_SETTINGS", message: error.message } });
        return;
      }
      next(error);
    }
  };
  app.get("/api/admin/server/settings", (request, response, next) => {
    void withServerSettings(request, response, next, (store) => store.read());
  });
  app.put("/api/admin/server/general", express.json({ limit: "16kb" }), (request, response, next) => {
    void withServerSettings(request, response, next, (store, actor) => store.updateGeneral(request.body, actor));
  });
  app.put("/api/admin/server/sessions", express.json({ limit: "16kb" }), (request, response, next) => {
    void withServerSettings(request, response, next, (store, actor) => store.updateSessions(request.body, actor));
  });
  app.put("/api/admin/server/maintenance", express.json({ limit: "16kb" }), (request, response, next) => {
    void withServerSettings(request, response, next, (store, actor) => store.updateMaintenance(request.body, actor));
  });
  app.post("/api/admin/server/cleanup", express.json({ limit: "2kb" }), async (request, response, next) => {
    if (!serverSettings) {
      response.status(503).json({
        error: { code: "SERVER_SETTINGS_UNAVAILABLE", message: "La configuración del servidor no está disponible." }
      });
      return;
    }
    const actorUserId = await requireServerAdministrator(request, response);
    if (!actorUserId) return;
    if (request.body?.confirm !== true) {
      response.status(422).json({
        error: { code: "CONFIRMATION_REQUIRED", message: "Confirma expresamente la limpieza de datos temporales." }
      });
      return;
    }
    const settingsStore = serverSettings;
    void (async () => {
      const expiredSessions = await settingsStore.cleanupExpiredSessions(actorUserId);
      const temporaryUploads = await cleanupTemporaryUploads();
      await settingsStore.recordTemporaryUploadCleanup(actorUserId, temporaryUploads);
      response.json({ expiredSessions, temporaryUploads });
    })().catch(next);
  });
  app.get("/api/admin/server/diagnostics", async (request, response, next) => {
    const actorUserId = await requireServerAdministrator(request, response);
    if (!actorUserId) return;
    void readServerDiagnostics(env)
      .then((diagnostics) => response.json(diagnostics))
      .catch(next);
  });
  app.get("/api/site/branding", (_request, response, next) => {
    void readBrandingMetadata()
      .then((metadata) => response.json({ logoUrl: metadata ? "/api/site/branding/logo" : null }))
      .catch(next);
  });
  app.get("/api/site/branding/logo", (_request, response, next) => {
    void (async () => {
      const metadata = await readBrandingMetadata();
      if (!metadata) {
        response.status(404).json({ error: { code: "LOGO_NOT_FOUND", message: "No hay un logo configurado." } });
        return;
      }
      const image = await readFile(join(brandingDirectory(), metadata.fileName));
      response.setHeader("Content-Type", metadata.mimeType);
      response.setHeader("X-Content-Type-Options", "nosniff");
      response.setHeader("Cache-Control", "no-cache");
      response.status(200).send(image);
    })().catch(next);
  });
  const uploadLogo = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1, fieldNameSize: 32 }
  }).single("file");
  const handleBrandingLogo = async (
    request: Request,
    response: Response,
    next: (error?: unknown) => void,
    remove = false
  ): Promise<void> => {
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
        response.status(401).json({ error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión verificada." } });
        return;
      }
      if (!(await isAcademicAdmin(env, user.id))) {
        response
          .status(403)
          .json({ error: { code: "ADMIN_REQUIRED", message: "Se requiere autorización administrativa." } });
        return;
      }
      if (remove) {
        const previous = await readBrandingMetadata();
        if (previous) {
          await Promise.all([
            rm(join(brandingDirectory(), previous.fileName), { force: true }),
            rm(brandingMetadataPath(), { force: true })
          ]);
          await recordSiteBrandingChange(env, user.id, "site_logo_removed", null);
        }
        response.json({ logoUrl: null });
        return;
      }
      uploadLogo(request, response, (uploadError) => {
        if (uploadError) {
          const tooLarge = uploadError instanceof multer.MulterError && uploadError.code === "LIMIT_FILE_SIZE";
          response.status(tooLarge ? 413 : 400).json({
            error: {
              code: tooLarge ? "UPLOAD_TOO_LARGE" : "INVALID_UPLOAD",
              message: tooLarge ? "El logo no puede superar 2 MiB." : "No se pudo recibir el archivo de imagen."
            }
          });
          return;
        }
        const file = request.file;
        const mimeType = file ? imageMimeType(file.buffer) : null;
        if (!file || !mimeType) {
          response.status(422).json({
            error: {
              code: "INVALID_LOGO",
              message: "El logo debe ser una imagen PNG, JPEG o WebP válida."
            }
          });
          return;
        }
        void (async () => {
          const previous = await readBrandingMetadata();
          await mkdir(brandingDirectory(), { recursive: true, mode: 0o750 });
          const fileName = `logo-${randomUUID()}`;
          const metadataTemp = join(brandingDirectory(), `logo-${randomUUID()}.tmp`);
          await writeFile(join(brandingDirectory(), fileName), file.buffer, { mode: 0o640 });
          try {
            await writeFile(metadataTemp, JSON.stringify({ fileName, mimeType }), { mode: 0o640 });
            await rename(metadataTemp, brandingMetadataPath());
          } catch (error) {
            await Promise.all([
              rm(join(brandingDirectory(), fileName), { force: true }),
              rm(metadataTemp, { force: true })
            ]);
            throw error;
          }
          if (previous) await rm(join(brandingDirectory(), previous.fileName), { force: true });
          await recordSiteBrandingChange(env, user.id, "site_logo_updated", { mimeType });
          response.json({ logoUrl: "/api/site/branding/logo" });
        })().catch(next);
      });
    } catch (error) {
      next(error);
    }
  };
  app.put("/api/admin/branding/logo", (request, response, next) => {
    void handleBrandingLogo(request, response, next);
  });
  app.delete("/api/admin/branding/logo", (request, response, next) => {
    void handleBrandingLogo(request, response, next, true);
  });
  app.use((request, response, next) => {
    if (
      !serverSettings ||
      !request.path.startsWith("/api/") ||
      request.path === "/api/auth/options" ||
      request.path === "/api/site/maintenance" ||
      request.path.startsWith("/api/auth/")
    ) {
      next();
      return;
    }
    void serverSettings
      .maintenanceStatus()
      .then(async (maintenance) => {
        if (!maintenance.enabled) {
          next();
          return;
        }
        const snapshot = snapshotFor(request);
        const session = snapshot
          ? await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
          : null;
        const isAdministrator = session?.user ? await isAcademicAdmin(env, session.user.id) : false;
        if (isAdministrator) {
          next();
          return;
        }
        response.status(503).json({
          error: {
            code: "MAINTENANCE_MODE",
            message: maintenance.message || "CNTXT está en mantenimiento. Intenta de nuevo más tarde."
          }
        });
      })
      .catch(next);
  });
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
  if (projectService) {
    app.use(
      createProjectRouter(projectService, async (request, response) => {
        const snapshot = snapshotFor(request);
        if (!snapshot) {
          response.status(401).json({
            error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." }
          });
          return null;
        }
        const origin = request.get("origin");
        if (origin && !snapshot.allowedOrigins.includes(origin)) {
          response.status(403).json({
            error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." }
          });
          return null;
        }
        const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
        const user = session?.user;
        const trusted =
          user?.emailVerified === true &&
          (isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains) ||
            (await isAcademicAdmin(env, user.id)));
        if (!user || !trusted) {
          response.status(401).json({
            error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión institucional verificada." }
          });
          return null;
        }
        return { id: user.id, email: user.email, name: user.name };
      })
    );
  }
  if (academicAdminService) {
    app.use(
      createAcademicAdminRouter(
        academicAdminService,
        async (request, response) => {
          const snapshot = snapshotFor(request);
          if (!snapshot) {
            response.status(401).json({
              error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." }
            });
            return null;
          }
          const origin = request.get("origin");
          if (origin && !snapshot.allowedOrigins.includes(origin)) {
            response.status(403).json({
              error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." }
            });
            return null;
          }
          const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
          const user = session?.user;
          const trusted =
            user?.emailVerified === true &&
            (isAllowedGoogleIdentity(
              { email: user.email, emailVerified: user.emailVerified },
              snapshot.allowedDomains
            ) ||
              (await isAcademicAdmin(env, user.id)));
          if (!user || !trusted) {
            response.status(401).json({
              error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión institucional verificada." }
            });
            return null;
          }
          return { id: user.id };
        },
        env.PERIODO_MATRICULAS
      )
    );
  }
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
      .then(async (session) => {
        const user = session?.user;
        const verified = user?.emailVerified === true;
        const trusted =
          user &&
          verified &&
          (isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains) ||
            (await isAcademicAdmin(env, user.id)));
        const trustedUser: AuthUser | null = trusted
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
    const bodyParserError = typeof error === "object" && error !== null && "type" in error ? error.type : undefined;
    const tooLarge = bodyParserError === "entity.too.large";
    const invalidJson = bodyParserError === "entity.parse.failed";
    logger.error({ err: error }, "Express request failed before API handling");
    response.status(tooLarge ? 413 : invalidJson ? 400 : 500).json({
      error: {
        code: tooLarge ? "PAYLOAD_TOO_LARGE" : invalidJson ? "INVALID_JSON" : "INTERNAL_ERROR",
        message: tooLarge
          ? "El cuerpo de la solicitud es demasiado grande."
          : invalidJson
            ? "El cuerpo debe ser JSON válido."
            : "Ocurrió un error interno."
      }
    });
  };
  app.use(errorHandler);
  return app;
};
