import { Pool } from "pg";
import pino from "pino";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadConfig } from "./config";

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

const auth = createAuth(pool, config.auth);
const app = createApp(config.env, logger, auth);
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