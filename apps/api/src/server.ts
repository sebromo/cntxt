import { Pool } from "pg";
import pino from "pino";
import { createApp } from "./app";
import { AccessControlService } from "@cntxt/backend/access-control";
import { AcademicAdminService } from "@cntxt/backend/academic-administration";
import { AcademicDataService } from "@cntxt/backend/academic-data";
import { AcademicImportService } from "@cntxt/backend/academic-imports";
import { BrandingService } from "@cntxt/backend/branding";
import { OAuthSettingsService } from "@cntxt/backend/oauth-settings";
import { ProjectService } from "@cntxt/backend/projects";
import { ServerAdministrationService } from "@cntxt/backend/server-administration";
import { TeamEvaluationService } from "@cntxt/backend/team-evaluation";
import {
  PostgresAccessControlRepository,
  PostgresAcademicAdminRepository,
  PostgresAcademicCatalogRepository,
  PostgresAcademicGroupRepository,
  PostgresAcademicImportRepository,
  PostgresCurriculumRepository,
  PostgresDatabaseHealthRepository,
  PostgresIntegrationCourseRepository,
  PostgresProjectRepository,
  PostgresServerSettingsRepository,
  PostgresTeamEvaluationRepository,
  PostgresActiveImportLease
} from "@cntxt/backend/composition";
import { readAcademicCsv } from "./infrastructure/academic-csv-reader";
import { AuthRuntime } from "./auth-runtime";
import { loadConfig } from "./config";
import { PostgresOAuthSettingsRepository } from "./infrastructure/postgres/oauth-settings-repository";
import { ApiServerDiagnostics, TemporaryUploadCleaner } from "./infrastructure/server-administration-runtime";
import { FilesystemBrandingStorage } from "./infrastructure/filesystem-branding-storage";
import { assertPostgres19 } from "@cntxt/backend/database";

const config = loadConfig();
const logger = pino({
  level: config.logLevel,
  redact: {
    paths: ["req.headers.cookie", "req.headers.authorization", "req.headers['set-cookie']"],
    censor: "[Redacted]"
  }
});
const databaseUrl = config.env.DATABASE_URL;
if (!databaseUrl) throw new Error("Missing required environment variable: DATABASE_URL");
const pool = new Pool({
  connectionString: databaseUrl,
  max: Number(process.env.DATABASE_POOL_MAX ?? "10"),
  connectionTimeoutMillis: 5000,
  application_name: "cntxt-api"
});
config.env.PG_POOL = pool;

await assertPostgres19(pool);
const authRuntime = new AuthRuntime(pool, config.auth);
const accessControlRepository = new PostgresAccessControlRepository(config.env);
const accessControlService = new AccessControlService(accessControlRepository);
const oauthSettings = new OAuthSettingsService(
  new PostgresOAuthSettingsRepository(pool, authRuntime, config.auth, process.env.LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY),
  accessControlService
);
await oauthSettings.initialize();
const serverSettings = new ServerAdministrationService(
  new PostgresServerSettingsRepository(pool),
  accessControlService,
  authRuntime,
  new TemporaryUploadCleaner(),
  new ApiServerDiagnostics(config.env)
);
await serverSettings.initialize();
const projectRepository = new PostgresProjectRepository(config.env);
const projectService = new ProjectService(projectRepository, accessControlService);
const academicAdminRepository = new PostgresAcademicAdminRepository(config.env);
const academicAdminService = new AcademicAdminService(academicAdminRepository, {
  hasAcademicManagePermission: (actorId) => accessControlService.hasPermission(actorId, "academic.manage"),
  isAdministrator: (actorId) => accessControlService.isAdministrator(actorId)
});
const academicGroupRepository = new PostgresAcademicGroupRepository(config.env);
const academicDataService = new AcademicDataService(
  new PostgresAcademicCatalogRepository(config.env),
  academicGroupRepository,
  new PostgresCurriculumRepository(config.env),
  new PostgresIntegrationCourseRepository(config.env),
  accessControlService,
  config.env.PERIODO_MATRICULAS
);
const teamEvaluationService = new TeamEvaluationService(
  new PostgresTeamEvaluationRepository(config.env),
  academicGroupRepository,
  accessControlService,
  config.env.PERIODO_MATRICULAS
);
const brandingService = new BrandingService(
  new FilesystemBrandingStorage(),
  accessControlService,
  accessControlService
);
const databaseHealth = new PostgresDatabaseHealthRepository(config.env);
const academicImportRepository = new PostgresAcademicImportRepository(config.env);
const activeImportLease = new PostgresActiveImportLease(databaseUrl);
const academicImportService = new AcademicImportService(
  academicImportRepository,
  accessControlService,
  activeImportLease
);
await academicImportService.recoverInterrupted();
const app = createApp({
  env: config.env,
  logger,
  auth: authRuntime,
  oauthSettings,
  serverAdministration: serverSettings,
  projects: projectService,
  academicAdministration: academicAdminService,
  accessControl: accessControlService,
  academicData: academicDataService,
  databaseHealth,
  academicImports: academicImportService,
  academicCsvReader: readAcademicCsv,
  teamEvaluation: teamEvaluationService,
  branding: brandingService
});
const server = app.listen(config.port, config.host, () => {
  logger.info({ host: config.host, port: config.port }, "CNTXT API listening");
});

let shuttingDown = false;
const shutdown = (signal: string): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Graceful shutdown started");
  server.close((error) => {
    if (error) logger.error({ err: error }, "HTTP server shutdown failed");
    void pool.end().finally(() => process.exit(error ? 1 : 0));
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
