import { Pool } from "pg";
import pino from "pino";
import { createApp } from "./app";
import { ProjectService } from "@cntxt/backend/application/projects/project-service";
import { PostgresProjectRepository } from "@cntxt/backend/infrastructure/postgres/repositories/project-repository";
import { AcademicAdminService } from "@cntxt/backend/application/academic-admin/academic-admin-service";
import { PostgresAcademicAdminRepository } from "@cntxt/backend/infrastructure/postgres/repositories/academic-admin-repository";
import { hasSitePermission, siteAccessForUser } from "@cntxt/backend/access-control";
import { AuthRuntime } from "./auth-runtime";
import { loadConfig } from "./config";
import { OAuthSettingsStore } from "./oauth-settings-store";
import { ServerSettingsStore } from "./server-settings-store";
import { assertPostgres19 } from "@cntxt/backend/db/postgres";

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
const oauthSettings = new OAuthSettingsStore(
  pool,
  authRuntime,
  config.auth,
  process.env.LEGACY_AUTH_SETTINGS_ENCRYPTION_KEY
);
await oauthSettings.initialize();
const serverSettings = new ServerSettingsStore(pool, authRuntime);
await serverSettings.initialize();
const projectRepository = new PostgresProjectRepository(config.env);
const projectService = new ProjectService(projectRepository, projectRepository);
const academicAdminRepository = new PostgresAcademicAdminRepository(config.env);
const academicAdminService = new AcademicAdminService(academicAdminRepository, {
  hasAcademicManagePermission: (actorId) => hasSitePermission(config.env, actorId, "academic.manage"),
  isAdministrator: async (actorId) => (await siteAccessForUser(config.env, actorId)).isAdmin
});
const app = createApp(
  config.env,
  logger,
  authRuntime,
  oauthSettings,
  serverSettings,
  projectService,
  academicAdminService
);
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
