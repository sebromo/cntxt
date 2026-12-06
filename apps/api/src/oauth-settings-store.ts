import type { Pool, PoolClient } from "pg";
import { normalizeEmailDomains } from "@cntxt/shared";
import type { AuthConfig } from "./auth";
import { AuthRuntime } from "./auth-runtime";
import {
  decryptOAuthSecret,
  encryptOAuthSecret,
  normalizeOAuthSettings,
  OAuthSettingsValidationError,
  type NormalizedOAuthSettings
} from "./oauth-settings";

interface OAuthSettingsRow {
  auth_base_url: string;
  allowed_origins: string[];
  allowed_domains: string[];
  password_enabled: boolean;
  google_client_id: string;
  google_client_secret_ciphertext: string | null;
  settings_version: number;
  updated_at: Date;
}

export interface OAuthSettingsView extends NormalizedOAuthSettings {
  googleConfigured: boolean;
  redirectUri: string;
  settingsVersion: number;
  updatedAt: string;
}

const readSettingsRow = async (client: PoolClient, forUpdate = false): Promise<OAuthSettingsRow | undefined> => {
  const result = await client.query<OAuthSettingsRow>(`
    SELECT auth_base_url, allowed_origins, allowed_domains, password_enabled,
      google_client_id, google_client_secret_ciphertext, settings_version, updated_at
    FROM cntxt.installation_auth_settings
    WHERE singleton = true${forUpdate ? " FOR UPDATE" : ""}
  `);
  return result.rows[0];
};

const publicView = (row: OAuthSettingsRow): OAuthSettingsView => ({
  authBaseURL: row.auth_base_url,
  allowedOrigins: row.allowed_origins,
  allowedDomains: row.allowed_domains,
  passwordEnabled: row.password_enabled,
  googleClientId: row.google_client_id,
  googleConfigured: Boolean(row.google_client_id && row.google_client_secret_ciphertext),
  redirectUri: new URL("/api/auth/callback/google", row.auth_base_url).toString(),
  settingsVersion: row.settings_version,
  updatedAt: row.updated_at.toISOString()
});

const configFor = (
  settings: NormalizedOAuthSettings,
  googleClientSecret: string | undefined,
  stableConfig: AuthConfig
): AuthConfig => {
  const googleEnabled = Boolean(settings.googleClientId && googleClientSecret);
  if (Boolean(settings.googleClientId) !== Boolean(googleClientSecret)) {
    throw new OAuthSettingsValidationError("El Client ID y el secreto de Google deben configurarse juntos.");
  }
  if (!settings.passwordEnabled && !googleEnabled)
    throw new OAuthSettingsValidationError("Debe habilitarse al menos un método de acceso.");
  return {
    mode: settings.passwordEnabled ? (googleEnabled ? "both" : "password") : "google",
    baseURL: settings.authBaseURL,
    secret: stableConfig.secret,
    allowedOrigins: settings.allowedOrigins,
    allowedDomain: settings.allowedDomains.join(","),
    ...(googleEnabled ? { googleClientId: settings.googleClientId, googleClientSecret } : {}),
    allowPasswordSignUp: false
  };
};

export class OAuthSettingsStore {
  private updateQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly pool: Pool,
    private readonly runtime: AuthRuntime,
    private readonly stableConfig: AuthConfig,
    private readonly legacyEncryptionKey?: string
  ) {}

  async initialize(): Promise<void> {
    const client = await this.pool.connect();
    let next: ReturnType<AuthRuntime["prepare"]> | undefined;
    try {
      await client.query("BEGIN");
      const existing = await readSettingsRow(client, true);
      if (existing) {
        const settings = publicView(existing);
        const secret = existing.google_client_secret_ciphertext
          ? decryptOAuthSecret(
              existing.google_client_secret_ciphertext,
              this.stableConfig.secret,
              this.legacyEncryptionKey
            )
          : undefined;
        next = this.runtime.prepare(configFor(settings, secret, this.stableConfig));
      } else {
        if (
          process.env.NODE_ENV === "production" &&
          (!process.env.BETTER_AUTH_URL?.trim() || !process.env.ALLOWED_ORIGIN?.trim())
        ) {
          throw new Error(
            "BETTER_AUTH_URL and ALLOWED_ORIGIN are required to initialize auth settings on an empty production database."
          );
        }
        const initial = normalizeOAuthSettings({
          authBaseURL: this.stableConfig.baseURL,
          allowedOrigins: this.stableConfig.allowedOrigins,
          allowedDomains: normalizeEmailDomains(this.stableConfig.allowedDomain),
          passwordEnabled: this.stableConfig.mode !== "google",
          googleClientId: this.stableConfig.googleClientId ?? ""
        });
        const secret = this.stableConfig.googleClientSecret;
        const authConfig = configFor(initial, secret, this.stableConfig);
        next = this.runtime.prepare(authConfig);
        await client.query(
          `
          INSERT INTO cntxt.installation_auth_settings (
            singleton, auth_base_url, allowed_origins, allowed_domains, password_enabled,
            google_client_id, google_client_secret_ciphertext, updated_by
          ) VALUES (true, $1, $2, $3, $4, $5, $6, 'system-bootstrap')
        `,
          [
            initial.authBaseURL,
            initial.allowedOrigins,
            initial.allowedDomains,
            initial.passwordEnabled,
            initial.googleClientId,
            secret ? encryptOAuthSecret(secret, this.stableConfig.secret) : null
          ]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (next) this.runtime.activatePrepared(next);
  }

  async read(): Promise<OAuthSettingsView> {
    const result = await this.pool.query<OAuthSettingsRow>(`
      SELECT auth_base_url, allowed_origins, allowed_domains, password_enabled,
        google_client_id, google_client_secret_ciphertext, settings_version, updated_at
      FROM cntxt.installation_auth_settings WHERE singleton = true
    `);
    const row = result.rows[0];
    if (!row) throw new Error("La configuración OAuth todavía no se ha inicializado.");
    return publicView(row);
  }

  update(input: unknown, actorUserId: string): Promise<OAuthSettingsView> {
    const operation = this.updateQueue.then(() => this.applyUpdate(input, actorUserId));
    this.updateQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  private async applyUpdate(input: unknown, actorUserId: string): Promise<OAuthSettingsView> {
    if (typeof input !== "object" || input === null || Array.isArray(input)) {
      throw new OAuthSettingsValidationError("La configuración OAuth debe ser un objeto.");
    }
    const body = input as Record<string, unknown>;
    const settings = normalizeOAuthSettings(body);
    if (body.clearGoogleClient !== undefined && typeof body.clearGoogleClient !== "boolean") {
      throw new OAuthSettingsValidationError("La opción para eliminar la configuración Google no es válida.");
    }
    if (body.googleClientSecret !== undefined && typeof body.googleClientSecret !== "string") {
      throw new OAuthSettingsValidationError("El secreto de Google debe ser texto.");
    }
    const suppliedSecret = typeof body.googleClientSecret === "string" ? body.googleClientSecret.trim() : "";
    if (suppliedSecret.length > 4096)
      throw new OAuthSettingsValidationError("El secreto de Google supera el límite permitido.");
    const clearGoogleClient = body.clearGoogleClient === true;
    if (clearGoogleClient && suppliedSecret)
      throw new OAuthSettingsValidationError("No puedes eliminar y reemplazar Google en la misma operación.");

    const client = await this.pool.connect();
    let next: ReturnType<AuthRuntime["prepare"]> | undefined;
    let row: OAuthSettingsRow | undefined;
    try {
      await client.query("BEGIN");
      const existing = await readSettingsRow(client, true);
      if (!existing) throw new Error("La configuración OAuth todavía no se ha inicializado.");
      const previousSecret = existing.google_client_secret_ciphertext
        ? decryptOAuthSecret(
            existing.google_client_secret_ciphertext,
            this.stableConfig.secret,
            this.legacyEncryptionKey
          )
        : undefined;
      let googleClientId = settings.googleClientId;
      let googleClientSecret: string | undefined;
      let encryptedSecret: string | null = null;

      if (!clearGoogleClient) {
        if (suppliedSecret) {
          if (!googleClientId)
            throw new OAuthSettingsValidationError("Indica un Client ID para guardar el secreto de Google.");
          googleClientSecret = suppliedSecret;
          encryptedSecret = encryptOAuthSecret(suppliedSecret, this.stableConfig.secret);
        } else if (googleClientId && googleClientId === existing.google_client_id && previousSecret) {
          googleClientSecret = previousSecret;
          encryptedSecret = encryptOAuthSecret(previousSecret, this.stableConfig.secret);
        } else if (googleClientId || existing.google_client_id) {
          throw new OAuthSettingsValidationError(
            "Ingresa el secreto de Google para configurar o cambiar el Client ID."
          );
        }
      } else {
        googleClientId = "";
      }

      const nextSettings = { ...settings, googleClientId };
      const authConfig = configFor(nextSettings, googleClientSecret, this.stableConfig);
      next = this.runtime.prepare(authConfig);
      const updated = await client.query<OAuthSettingsRow>(
        `
        UPDATE cntxt.installation_auth_settings SET
          auth_base_url = $1,
          allowed_origins = $2,
          allowed_domains = $3,
          password_enabled = $4,
          google_client_id = $5,
          google_client_secret_ciphertext = $6,
          settings_version = settings_version + 1,
          updated_by = $7,
          updated_at = now()
        WHERE singleton = true
        RETURNING auth_base_url, allowed_origins, allowed_domains, password_enabled,
          google_client_id, google_client_secret_ciphertext, settings_version, updated_at
      `,
        [
          nextSettings.authBaseURL,
          nextSettings.allowedOrigins,
          nextSettings.allowedDomains,
          nextSettings.passwordEnabled,
          nextSettings.googleClientId,
          encryptedSecret,
          actorUserId
        ]
      );
      row = updated.rows[0];
      if (!row) throw new Error("No fue posible guardar la configuración OAuth.");
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
        VALUES ($1, 'updated', 'auth_settings', jsonb_build_object('singleton', true),
          'configuration', $2, $3)
      `,
        [actorUserId, String(existing.settings_version), String(row.settings_version)]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (!next || !row) throw new Error("No fue posible activar la configuración OAuth.");
    this.runtime.activatePrepared(next);
    return publicView(row);
  }
}
