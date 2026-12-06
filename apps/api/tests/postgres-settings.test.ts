import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";
import { AuthRuntime } from "../src/auth-runtime";
import type { AuthConfig } from "../src/auth";
import { PostgresOAuthSettingsRepository } from "../src/infrastructure/postgres/oauth-settings-repository";
import { decryptOAuthSecret } from "../src/oauth-settings";
import { PostgresServerSettingsRepository } from "@cntxt/backend/infrastructure/postgres/repositories/server-settings-repository";
import { assertPostgres19 } from "@cntxt/backend/db/postgres";
import { assertDedicatedDatabaseUrl } from "../src/database-safety";
import type { OAuthSettingsUpdate } from "@cntxt/backend/domain/server-administration/oauth-settings-policy";

vi.mock("../src/auth", () => ({
  createAuth: vi.fn(() => ({}))
}));

const databaseUrl = process.env.AUTH_TEST_DATABASE_URL;
if (databaseUrl) assertDedicatedDatabaseUrl(databaseUrl, "test", [process.env.DATABASE_URL]);

const authConfig: AuthConfig = {
  mode: "password",
  baseURL: "http://localhost:3000",
  secret: "cntxt-postgres-settings-test-secret-0123456789",
  allowedOrigins: ["http://localhost:5173"],
  allowedDomain: "example.test",
  allowPasswordSignUp: false
};

describe.skipIf(!databaseUrl)("server and OAuth settings PostgreSQL integration", () => {
  if (!databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, application_name: "cntxt-settings-tests" });

  beforeAll(async () => {
    await assertPostgres19(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("persists server settings and audit versions, then restores the disposable fixture", async () => {
    const repository = new PostgresServerSettingsRepository(pool);
    const original = await pool.query<{
      support_contact: string;
      support_email: string;
      institutional_contact: string;
      session_lifetime_minutes: number;
      session_refresh_minutes: number;
      maintenance_enabled: boolean;
      maintenance_message: string;
      settings_version: number;
      updated_by: string;
      updated_at: Date;
    }>(`
      SELECT support_contact, support_email, institutional_contact, session_lifetime_minutes,
        session_refresh_minutes, maintenance_enabled, maintenance_message, settings_version,
        updated_by, updated_at
      FROM cntxt.server_settings WHERE singleton = true
    `);
    const actorId = `settings-test-${crypto.randomUUID()}`;
    const initial = await repository.initialize();

    try {
      const general = await repository.updateGeneral(actorId, {
        supportContact: "Synthetic support",
        supportEmail: "support@example.test",
        institutionalContact: "Synthetic office"
      });
      expect(general).toMatchObject({
        general: {
          supportContact: "Synthetic support",
          supportEmail: "support@example.test",
          institutionalContact: "Synthetic office"
        },
        settingsVersion: initial.settingsVersion + 1
      });

      const maintenance = await repository.updateMaintenance(actorId, {
        enabled: true,
        message: "Synthetic maintenance notice."
      });
      expect(await repository.read()).toMatchObject({
        maintenance: { enabled: true, message: "Synthetic maintenance notice." },
        settingsVersion: initial.settingsVersion + 2
      });
      expect(maintenance.updatedAt).toBeTruthy();

      const audit = await pool.query<{ action: string; actor_user_id: string }>(
        `SELECT action, actor_user_id FROM cntxt.academic_admin_audit
         WHERE actor_user_id = $1 ORDER BY audit_id`,
        [actorId]
      );
      expect(audit.rows.map((row) => row.action)).toEqual(["updated", "updated"]);
      expect(audit.rows.every((row) => row.actor_user_id === actorId)).toBe(true);
    } finally {
      const originalRow = original.rows[0];
      if (originalRow) {
        await pool.query(
          `UPDATE cntxt.server_settings SET support_contact = $1, support_email = $2,
            institutional_contact = $3, session_lifetime_minutes = $4, session_refresh_minutes = $5,
            maintenance_enabled = $6, maintenance_message = $7, settings_version = $8,
            updated_by = $9, updated_at = $10 WHERE singleton = true`,
          [
            originalRow.support_contact,
            originalRow.support_email,
            originalRow.institutional_contact,
            originalRow.session_lifetime_minutes,
            originalRow.session_refresh_minutes,
            originalRow.maintenance_enabled,
            originalRow.maintenance_message,
            originalRow.settings_version,
            originalRow.updated_by,
            originalRow.updated_at
          ]
        );
      } else {
        await pool.query("DELETE FROM cntxt.server_settings WHERE singleton = true");
      }
      await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
    }
  });

  it("stores OAuth secrets as ciphertext and activates changes without exposing them", async () => {
    const original = await pool.query<{
      auth_base_url: string;
      allowed_origins: string[];
      allowed_domains: string[];
      password_enabled: boolean;
      google_client_id: string;
      google_client_secret_ciphertext: string | null;
      settings_version: number;
      updated_by: string;
      updated_at: Date;
    }>(`
      SELECT auth_base_url, allowed_origins, allowed_domains, password_enabled, google_client_id,
        google_client_secret_ciphertext, settings_version, updated_by, updated_at
      FROM cntxt.installation_auth_settings WHERE singleton = true
    `);
    const runtime = new AuthRuntime(pool, authConfig);
    const repository = new PostgresOAuthSettingsRepository(pool, runtime, authConfig);
    const actorId = `oauth-settings-test-${crypto.randomUUID()}`;
    await repository.initialize();

    try {
      const baseline = await repository.read();
      const syntheticSecret = "synthetic-oauth-secret-do-not-log";
      const input: OAuthSettingsUpdate = {
        settings: {
          authBaseURL: baseline.authBaseURL,
          allowedOrigins: baseline.allowedOrigins,
          allowedDomains: baseline.allowedDomains.length ? baseline.allowedDomains : ["example.test"],
          passwordEnabled: true,
          googleClientId: "synthetic-client-id"
        },
        googleClientSecret: syntheticSecret,
        clearGoogleClient: false
      };
      const saved = await repository.update(input, actorId);
      expect(saved).toMatchObject({
        googleClientId: "synthetic-client-id",
        googleConfigured: true,
        settingsVersion: baseline.settingsVersion + 1
      });
      expect(saved).not.toHaveProperty("googleClientSecret");

      const stored = await pool.query<{ ciphertext: string | null }>(
        `SELECT google_client_secret_ciphertext AS ciphertext
         FROM cntxt.installation_auth_settings WHERE singleton = true`
      );
      const ciphertext = stored.rows[0]?.ciphertext;
      expect(ciphertext).toBeTruthy();
      expect(ciphertext).not.toContain(syntheticSecret);
      expect(decryptOAuthSecret(ciphertext ?? "", authConfig.secret)).toBe(syntheticSecret);
      expect(runtime.snapshot()).toMatchObject({ googleEnabled: true, allowedDomains: ["example.test"] });

      const cleared = await repository.update(
        {
          settings: { ...input.settings, googleClientId: "" },
          googleClientSecret: "",
          clearGoogleClient: true
        },
        actorId
      );
      expect(cleared.googleConfigured).toBe(false);
      await expect(
        pool.query(
          `SELECT google_client_secret_ciphertext FROM cntxt.installation_auth_settings
           WHERE singleton = true AND google_client_secret_ciphertext IS NOT NULL`
        )
      ).resolves.toMatchObject({ rowCount: 0 });
      expect(runtime.snapshot()).toMatchObject({ googleEnabled: false, passwordEnabled: true });
    } finally {
      const originalRow = original.rows[0];
      if (originalRow) {
        await pool.query(
          `UPDATE cntxt.installation_auth_settings SET auth_base_url = $1, allowed_origins = $2,
            allowed_domains = $3, password_enabled = $4, google_client_id = $5,
            google_client_secret_ciphertext = $6, settings_version = $7, updated_by = $8,
            updated_at = $9 WHERE singleton = true`,
          [
            originalRow.auth_base_url,
            originalRow.allowed_origins,
            originalRow.allowed_domains,
            originalRow.password_enabled,
            originalRow.google_client_id,
            originalRow.google_client_secret_ciphertext,
            originalRow.settings_version,
            originalRow.updated_by,
            originalRow.updated_at
          ]
        );
      } else {
        await pool.query("DELETE FROM cntxt.installation_auth_settings WHERE singleton = true");
      }
      await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
    }
  });
});
