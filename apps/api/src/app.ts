import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from "express";
import { fromNodeHeaders, toNodeHandler } from "better-auth/node";
import pinoHttp from "pino-http";
import type { Logger } from "pino";
import { normalizeEmailDomains } from "@cntxt/shared";
import type { BackendEnv } from "@cntxt/backend";
import type { AccessControlService } from "@cntxt/backend/application/access-control/access-control-service";
import type { ProjectService } from "@cntxt/backend/application/projects/project-service";
import { isAllowedGoogleIdentity, type createAuth } from "./auth";
import type { AuthRuntimeSnapshot } from "./auth-runtime";
import type { OAuthSettingsService } from "@cntxt/backend/application/oauth-settings/oauth-settings-service";
import { createOAuthSettingsRouter } from "./http/routes/oauth-settings";
import type { ServerAdministrationService } from "@cntxt/backend/application/server-administration/server-administration-service";
import { createServerAdministrationRouter } from "./http/routes/server-administration";
import { createProjectRouter } from "./http/routes/projects";
import { createAcademicAdminRouter } from "./http/routes/academic-admin";
import { createAccessControlRouter } from "./http/routes/access-control";
import { createAcademicDataRouter } from "./http/routes/academic-data";
import { createAcademicImportsRouter, type AcademicCsvReader } from "./http/routes/academic-imports";
import type { AcademicAdminService } from "@cntxt/backend/application/academic-admin/academic-admin-service";
import type { AcademicDataService } from "@cntxt/backend/application/academic-data/academic-data-service";
import type { DatabaseHealthPort } from "@cntxt/backend/application/ports/database-health";
import type { AcademicImportService } from "@cntxt/backend/application/academic-imports/academic-import-service";
import type { TeamEvaluationService } from "@cntxt/backend/application/team-evaluation/team-evaluation-service";
import { createTeamEvaluationRouter } from "./http/routes/team-evaluation";
import type { BrandingService } from "@cntxt/backend/application/branding/branding-service";
import { createBrandingRouter } from "./http/routes/branding";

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

export const createApp = (
  env: BackendEnv,
  logger: Logger,
  auth?: AuthSource,
  oauthSettings?: OAuthSettingsService,
  serverSettings?: ServerAdministrationService,
  projectService?: ProjectService,
  academicAdminService?: AcademicAdminService,
  accessControlService?: AccessControlService,
  academicDataService?: AcademicDataService,
  databaseHealth?: DatabaseHealthPort,
  academicImportService?: AcademicImportService,
  academicCsvReader?: AcademicCsvReader,
  teamEvaluationService?: TeamEvaluationService,
  brandingService?: BrandingService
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
  const isSiteAdministrator = async (authUserId: string): Promise<boolean> =>
    accessControlService ? accessControlService.isAdministrator(authUserId) : false;
  const resolveTrustedActor = async (request: Request, response: Response) => {
    const snapshot = snapshotFor(request);
    if (!snapshot) {
      response.status(401).json({ error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } });
      return null;
    }
    const origin = request.get("origin");
    if (origin && !snapshot.allowedOrigins.includes(origin)) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return null;
    }
    const session = await snapshot.auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    const user = session?.user;
    const trusted =
      user?.emailVerified === true &&
      (isAllowedGoogleIdentity({ email: user.email, emailVerified: user.emailVerified }, snapshot.allowedDomains) ||
        (await isSiteAdministrator(user.id)));
    if (!user || !trusted) {
      response.status(401).json({
        error: { code: "AUTH_REQUIRED", message: "Se requiere una sesión institucional verificada." }
      });
      return null;
    }
    return { id: user.id, email: user.email, name: user.name };
  };
  const requireMutationOrigin: RequestHandler = (request, response, next) => {
    const snapshot = snapshotFor(request);
    const allowedOrigins =
      snapshot?.allowedOrigins ??
      env.ALLOWED_ORIGIN.split(",")
        .map((value) => value.trim())
        .filter(Boolean);
    const origin = request.get("origin");
    if (!origin || !allowedOrigins.includes(origin)) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return;
    }
    next();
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
    if (origin && !allowedOrigins.includes(origin)) {
      response.status(403).json({ error: { code: "ORIGIN_NOT_ALLOWED", message: "El origen no está autorizado." } });
      return;
    }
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
  });
  app.all("/api/auth/*splat", (request, response, next) => {
    const snapshot = snapshotFor(request);
    if (!snapshot) {
      next();
      return;
    }
    void Promise.resolve(toNodeHandler(snapshot.auth)(request, response)).catch(next);
  });
  if (oauthSettings) {
    app.use(createOAuthSettingsRouter(oauthSettings, resolveTrustedActor, requireMutationOrigin));
  }
  if (brandingService) {
    app.use(createBrandingRouter(brandingService, resolveTrustedActor, requireMutationOrigin));
  }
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
        const isAdministrator = session?.user ? await isSiteAdministrator(session.user.id) : false;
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
  if (accessControlService) {
    app.use(createAccessControlRouter(accessControlService, resolveTrustedActor));
  }
  if (projectService) {
    app.use(createProjectRouter(projectService, resolveTrustedActor));
  }
  if (academicAdminService) {
    app.use(createAcademicAdminRouter(academicAdminService, resolveTrustedActor, env.PERIODO_MATRICULAS));
  }
  if (academicDataService) {
    app.use(createAcademicDataRouter(academicDataService, resolveTrustedActor));
  }
  if (academicImportService && academicCsvReader) {
    app.use(createAcademicImportsRouter(academicImportService, resolveTrustedActor, logger, academicCsvReader));
  }
  if (teamEvaluationService) {
    app.use(createTeamEvaluationRouter(teamEvaluationService, resolveTrustedActor));
  }
  if (serverSettings) {
    app.use(createServerAdministrationRouter(serverSettings, resolveTrustedActor, requireMutationOrigin));
  }
  if (databaseHealth) {
    app.get("/health", (_request, response, next) => {
      void databaseHealth
        .ping()
        .then(() => response.json({ status: "ok", service: "cntxt-api", database: "postgres" }))
        .catch(next);
    });
  }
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
  app.use((request, response, next) => {
    const notFound = () => response.status(404).json({ error: { code: "NOT_FOUND", message: "La ruta no existe." } });
    if (!request.path.startsWith("/api/")) {
      notFound();
      return;
    }
    void resolveTrustedActor(request, response)
      .then((actor) => {
        if (actor) notFound();
      })
      .catch(next);
  });
  app.use(errorHandler);
  return app;
};
