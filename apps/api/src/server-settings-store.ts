import type { Pool, PoolClient } from "pg";
import { AuthRuntime } from "./auth-runtime";

export interface ServerSettings {
  general: {
    supportContact: string;
    supportEmail: string;
    institutionalContact: string;
  };
  sessions: {
    lifetimeMinutes: number;
    refreshMinutes: number;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
  settingsVersion: number;
  updatedAt: string;
}

export class ServerSettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServerSettingsValidationError";
  }
}

interface ServerSettingsRow {
  support_contact: string;
  support_email: string;
  institutional_contact: string;
  session_lifetime_minutes: number;
  session_refresh_minutes: number;
  maintenance_enabled: boolean;
  maintenance_message: string;
  settings_version: number;
  updated_at: Date;
}

const objectValue = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ServerSettingsValidationError("La configuración debe ser un objeto.");
  }
  return value as Record<string, unknown>;
};

const requiredText = (value: unknown, label: string, maximum: number): string => {
  if (typeof value !== "string" || value.trim().length > maximum) {
    throw new ServerSettingsValidationError(`${label} debe ser texto de hasta ${maximum} caracteres.`);
  }
  return value.trim();
};

const readRow = async (client: PoolClient, forUpdate = false): Promise<ServerSettingsRow | undefined> => {
  const result = await client.query<ServerSettingsRow>(`
    SELECT support_contact, support_email, institutional_contact,
      session_lifetime_minutes, session_refresh_minutes,
      maintenance_enabled, maintenance_message, settings_version, updated_at
    FROM cntxt.server_settings WHERE singleton = true${forUpdate ? " FOR UPDATE" : ""}
  `);
  return result.rows[0];
};

const toPublicSettings = (row: ServerSettingsRow): ServerSettings => ({
  general: {
    supportContact: row.support_contact,
    supportEmail: row.support_email,
    institutionalContact: row.institutional_contact
  },
  sessions: {
    lifetimeMinutes: row.session_lifetime_minutes,
    refreshMinutes: row.session_refresh_minutes
  },
  maintenance: {
    enabled: row.maintenance_enabled,
    message: row.maintenance_message
  },
  settingsVersion: row.settings_version,
  updatedAt: row.updated_at.toISOString()
});

export const validateGeneralSettings = (input: unknown): ServerSettings["general"] => {
  const value = objectValue(input);
  const supportContact = requiredText(value.supportContact, "El contacto de soporte", 160);
  const supportEmail = requiredText(value.supportEmail, "El correo de soporte", 254).toLowerCase();
  const institutionalContact = requiredText(value.institutionalContact, "El contacto institucional", 500);
  if (supportEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail)) {
    throw new ServerSettingsValidationError("El correo de soporte no tiene un formato válido.");
  }
  return { supportContact, supportEmail, institutionalContact };
};

export const validateSessionSettings = (input: unknown): ServerSettings["sessions"] => {
  const value = objectValue(input);
  const lifetimeMinutes = value.lifetimeMinutes;
  const refreshMinutes = value.refreshMinutes;
  if (
    typeof lifetimeMinutes !== "number" ||
    !Number.isInteger(lifetimeMinutes) ||
    lifetimeMinutes < 5 ||
    lifetimeMinutes > 43200
  ) {
    throw new ServerSettingsValidationError("La duración de sesión debe estar entre 5 minutos y 30 días.");
  }
  if (
    typeof refreshMinutes !== "number" ||
    !Number.isInteger(refreshMinutes) ||
    refreshMinutes < 1 ||
    refreshMinutes > 43200 ||
    refreshMinutes > lifetimeMinutes
  ) {
    throw new ServerSettingsValidationError("La actualización debe ser positiva y no superar la duración de sesión.");
  }
  return { lifetimeMinutes, refreshMinutes };
};

export const validateMaintenanceSettings = (input: unknown): ServerSettings["maintenance"] => {
  const value = objectValue(input);
  if (typeof value.enabled !== "boolean") {
    throw new ServerSettingsValidationError("Indica si el modo de mantenimiento está activo.");
  }
  return {
    enabled: value.enabled,
    message: requiredText(value.message, "El mensaje de mantenimiento", 500)
  };
};

export class ServerSettingsStore {
  private updateQueue: Promise<void> = Promise.resolve();

  constructor(
    private readonly pool: Pool,
    private readonly authRuntime: AuthRuntime
  ) {}

  async initialize(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(
        `INSERT INTO cntxt.server_settings (singleton, updated_by)
         VALUES (true, 'system-bootstrap') ON CONFLICT (singleton) DO NOTHING`
      );
      const row = await readRow(client);
      if (!row) throw new Error("No fue posible inicializar la configuración del servidor.");
      this.authRuntime.updateSessionOptions(row.session_lifetime_minutes * 60, row.session_refresh_minutes * 60);
    } finally {
      client.release();
    }
  }

  async read(): Promise<ServerSettings> {
    const row = await this.pool.query<ServerSettingsRow>(`
      SELECT support_contact, support_email, institutional_contact,
        session_lifetime_minutes, session_refresh_minutes,
        maintenance_enabled, maintenance_message, settings_version, updated_at
      FROM cntxt.server_settings WHERE singleton = true
    `);
    if (!row.rows[0]) throw new Error("La configuración del servidor todavía no se ha inicializado.");
    return toPublicSettings(row.rows[0]);
  }

  async maintenanceStatus(): Promise<ServerSettings["maintenance"]> {
    const result = await this.pool.query<{ maintenance_enabled: boolean; maintenance_message: string }>(
      `SELECT maintenance_enabled, maintenance_message
       FROM cntxt.server_settings WHERE singleton = true`
    );
    const row = result.rows[0];
    if (!row) throw new Error("La configuración del servidor todavía no se ha inicializado.");
    return { enabled: row.maintenance_enabled, message: row.maintenance_message };
  }

  updateGeneral(input: unknown, actorUserId: string): Promise<ServerSettings> {
    const settings = validateGeneralSettings(input);
    return this.updateRow(
      actorUserId,
      "general",
      `UPDATE cntxt.server_settings SET support_contact = $1, support_email = $2,
       institutional_contact = $3 WHERE singleton = true`,
      [settings.supportContact, settings.supportEmail, settings.institutionalContact]
    );
  }

  updateSessions(input: unknown, actorUserId: string): Promise<ServerSettings> {
    const settings = validateSessionSettings(input);
    return this.updateRow(
      actorUserId,
      "sessions",
      `UPDATE cntxt.server_settings SET session_lifetime_minutes = $1,
       session_refresh_minutes = $2 WHERE singleton = true`,
      [settings.lifetimeMinutes, settings.refreshMinutes],
      settings
    );
  }

  updateMaintenance(input: unknown, actorUserId: string): Promise<ServerSettings> {
    const settings = validateMaintenanceSettings(input);
    return this.updateRow(
      actorUserId,
      "maintenance",
      `UPDATE cntxt.server_settings SET maintenance_enabled = $1,
       maintenance_message = $2 WHERE singleton = true`,
      [settings.enabled, settings.message]
    );
  }

  async cleanupExpiredSessions(actorUserId: string): Promise<number> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const deleted = await client.query<{ id: string }>(
        `DELETE FROM cntxt.session WHERE "expiresAt" < now() RETURNING id`
      );
      await client.query(
        `INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, new_value)
         VALUES ($1, 'cleanup', 'server', '{"operation":"expired_sessions"}'::jsonb, $2)`,
        [actorUserId, String(deleted.rowCount ?? 0)]
      );
      await client.query("COMMIT");
      return deleted.rowCount ?? 0;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async recordTemporaryUploadCleanup(actorUserId: string, deletedDirectories: number): Promise<void> {
    await this.pool.query(
      `INSERT INTO cntxt.academic_admin_audit
        (actor_user_id, action, entity_type, entity_key, new_value)
       VALUES ($1, 'cleanup', 'server', '{"operation":"temporary_uploads"}'::jsonb, $2)`,
      [actorUserId, String(deletedDirectories)]
    );
  }

  private updateRow(
    actorUserId: string,
    category: string,
    updateSql: string,
    values: unknown[],
    sessionSettings?: ServerSettings["sessions"]
  ): Promise<ServerSettings> {
    const operation = this.updateQueue.then(() =>
      this.applyUpdate(actorUserId, category, updateSql, values, sessionSettings)
    );
    this.updateQueue = operation.then(
      () => undefined,
      () => undefined
    );
    return operation;
  }

  private async applyUpdate(
    actorUserId: string,
    category: string,
    updateSql: string,
    values: unknown[],
    sessionSettings?: ServerSettings["sessions"]
  ): Promise<ServerSettings> {
    const client = await this.pool.connect();
    let updated: ServerSettingsRow | undefined;
    try {
      await client.query("BEGIN");
      const existing = await readRow(client, true);
      if (!existing) throw new Error("La configuración del servidor todavía no se ha inicializado.");
      await client.query(updateSql, values);
      if (sessionSettings) {
        await client.query(
          `UPDATE cntxt.session
           SET "expiresAt" = LEAST("expiresAt", "createdAt" + ($1 * interval '1 minute'))
           WHERE "expiresAt" > "createdAt" + ($1 * interval '1 minute')`,
          [sessionSettings.lifetimeMinutes]
        );
      }
      const result = await readRow(client);
      updated = result;
      if (!updated) throw new Error("No fue posible guardar la configuración del servidor.");
      const nextVersion = existing.settings_version + 1;
      const versioned = await client.query<ServerSettingsRow>(
        `UPDATE cntxt.server_settings SET settings_version = $1, updated_by = $2, updated_at = now()
         WHERE singleton = true
         RETURNING support_contact, support_email, institutional_contact,
           session_lifetime_minutes, session_refresh_minutes,
           maintenance_enabled, maintenance_message, settings_version, updated_at`,
        [nextVersion, actorUserId]
      );
      updated = versioned.rows[0];
      await client.query(
        `INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
         VALUES ($1, 'updated', 'server_settings', '{"singleton":true}'::jsonb, $2, $3, $4)`,
        [actorUserId, category, String(existing.settings_version), String(nextVersion)]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    if (!updated) throw new Error("No fue posible guardar la configuración del servidor.");
    if (sessionSettings) {
      this.authRuntime.updateSessionOptions(sessionSettings.lifetimeMinutes * 60, sessionSettings.refreshMinutes * 60);
    }
    return toPublicSettings(updated);
  }
}
