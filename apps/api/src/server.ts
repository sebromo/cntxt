import { Pool } from "pg";
import pino from "pino";
import { createApp } from "./app";
import { AccessControlService } from "@cntxt/backend/application/access-control/access-control-service";
import { PostgresAccessControlRepository } from "@cntxt/backend/infrastructure/postgres/repositories/access-control-repository";
import { ProjectService } from "@cntxt/backend/application/projects/project-service";
import { PostgresProjectRepository } from "@cntxt/backend/infrastructure/postgres/repositories/project-repository";
import { AcademicAdminService } from "@cntxt/backend/application/academic-admin/academic-admin-service";
import { PostgresAcademicAdminRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-admin-repository";
import { AcademicDataService } from "@cntxt/backend/application/academic-data/academic-data-service";
import { PostgresAcademicCatalogRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-catalog-repository";
import { PostgresAcademicGroupRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-group-repository";
import { PostgresCurriculumRepository } from "@cntxt/backend/infrastructure/postgres/repositories/curriculum-repository";
import { PostgresIntegrationCourseRepository } from "@cntxt/backend/infrastructure/postgres/repositories/integration-course-repository";
import { PostgresDatabaseHealthRepository } from "@cntxt/backend/infrastructure/postgres/repositories/database-health-repository";
import { AcademicImportService } from "@cntxt/backend/application/academic-imports/academic-import-service";
import { PostgresAcademicImportRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-import-repository";
import { readAcademicCsv } from "./infrastructure/academic-csv-reader";
import { AuthRuntime } from "./auth-runtime";
import { loadConfig } from "./config";
import { OAuthSettingsService } from "@cntxt/backend/application/oauth-settings/oauth-settings-service";
import { PostgresOAuthSettingsRepository } from "./infrastructure/postgres/oauth-settings-repository";
import { ServerAdministrationService } from "@cntxt/backend/application/server-administration/server-administration-service";
import { PostgresServerSettingsRepository } from "@cntxt/backend/infrastructure/postgres/repositories/server-settings-repository";
import { ApiServerDiagnostics, TemporaryUploadCleaner } from "./infrastructure/server-administration-runtime";
import { BrandingService } from "@cntxt/backend/application/branding/branding-service";
import { FilesystemBrandingStorage } from "./infrastructure/filesystem-branding-storage";
import { assertPostgres19 } from "@cntxt/backend/db/postgres";
import { TeamEvaluationService } from "@cntxt/backend/application/team-evaluation/team-evaluation-service";
import { PostgresTeamEvaluationRepository } from "@cntxt/backend/infrastructure/postgres/repositories/team-evaluation-repository";

const config = loadConfig();
const logger = pino({
  level: config.logLevel,
  redact: {
    paths: ["req.headers.cookie", "req.headers.authorization", "req.headers['set-cookie']"],
    censor: "[Redacted]"
  }
});
const pool = new Pool({
  connectionString: config.env.DATABASE_URL,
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
const academicImportService = new AcademicImportService(
  new PostgresAcademicImportRepository(config.env),
  accessControlService
);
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
