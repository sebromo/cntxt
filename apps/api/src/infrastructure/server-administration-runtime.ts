import { access, lstat, readFile, readdir, rm } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BackendEnv } from "@cntxt/backend";
import type {
  ServerDiagnosticsPort,
  TemporaryUploadCleanupPort
} from "@cntxt/backend/application/ports/server-administration";

export class TemporaryUploadCleaner implements TemporaryUploadCleanupPort {
  async cleanup(): Promise<number> {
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
  }
}

export class ApiServerDiagnostics implements ServerDiagnosticsPort {
  constructor(private readonly env: BackendEnv) {}

  async read() {
    let databaseAvailable = false;
    let migrationVersion: number | null = null;
    let migrationCount = 0;
    if (this.env.PG_POOL) {
      try {
        const result = await this.env.PG_POOL.query<{ version: number; count: string }>(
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
    const brandingDirectory = process.env.CNTXT_BRANDING_DIR ?? "/var/lib/cntxt/branding";
    try {
      await access(brandingDirectory, fsConstants.R_OK | fsConstants.W_OK);
      storage.branding = true;
    } catch {
      storage.branding = false;
    }
    const pool = this.env.PG_POOL;
    const packageManifest: unknown = JSON.parse(
      await readFile(new URL("../../../../package.json", import.meta.url), "utf8")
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
        branding: brandingDirectory
      }
    };
  }
}
