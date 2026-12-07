import { afterEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import type { ServerDiagnostics } from "@cntxt/shared";

vi.mock("../src/auth", () => ({
  createAuth: vi.fn(() => ({}))
}));

import { AuthRuntime } from "../src/auth-runtime";
import {
  validateGeneralSettings,
  validateMaintenanceSettings,
  validateSessionSettings
} from "@cntxt/backend/server-administration";
import { PostgresServerSettingsRepository } from "@cntxt/backend/composition";
import { ServerAdministrationService } from "@cntxt/backend/server-administration";
import type { AuthConfig } from "../src/auth";

interface StoredRow {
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
}

const config: AuthConfig = {
  mode: "password",
  baseURL: "http://localhost:3000",
  secret: "server-settings-test-secret-with-more-than-32-characters",
  allowedOrigins: ["http://localhost:5173"],
  allowedDomain: "example.test",
  allowPasswordSignUp: false
};

const createFakePool = () => {
  let row: StoredRow | undefined;
  const statements: Array<{ text: string; values: unknown[] }> = [];
  const query = async (text: string, values: unknown[] = []) => {
    statements.push({ text, values });
    if (text.includes("INSERT INTO cntxt.server_settings")) {
      row ??= {
        support_contact: "",
        support_email: "",
        institutional_contact: "",
        session_lifetime_minutes: 10080,
        session_refresh_minutes: 1440,
        maintenance_enabled: false,
        maintenance_message: "CNTXT está en mantenimiento. Intenta de nuevo más tarde.",
        settings_version: 1,
        updated_by: "system-bootstrap",
        updated_at: new Date()
      };
      return { rows: [], rowCount: 1 };
    }
    if (text.includes("FROM cntxt.server_settings")) {
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (text.includes("SET support_contact")) {
      if (row) {
        row.support_contact = String(values[0]);
        row.support_email = String(values[1]);
        row.institutional_contact = String(values[2]);
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (text.includes("SET session_lifetime_minutes")) {
      if (row) {
        row.session_lifetime_minutes = Number(values[0]);
        row.session_refresh_minutes = Number(values[1]);
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (text.includes("SET maintenance_enabled")) {
      if (row) {
        row.maintenance_enabled = Boolean(values[0]);
        row.maintenance_message = String(values[1]);
      }
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (text.includes("SET settings_version")) {
      if (row) {
        row.settings_version = Number(values[0]);
        row.updated_by = String(values[1]);
        row.updated_at = new Date();
        return { rows: [{ ...row }], rowCount: 1 };
      }
    }
    return { rows: [], rowCount: 0 };
  };
  const client = { query, release: vi.fn() };
  const pool = {
    connect: vi.fn(async () => client),
    query
  } as unknown as Pool;
  return { pool, statements, getRow: () => row };
};

afterEach(() => vi.clearAllMocks());

const createService = (pool: Pool, runtime: AuthRuntime) =>
  new ServerAdministrationService(
    new PostgresServerSettingsRepository(pool),
    { hasPermission: vi.fn(async () => true), isAdministrator: vi.fn(async () => true) },
    runtime,
    { cleanup: vi.fn(async () => 0) },
    {
      read: vi.fn(async (): Promise<ServerDiagnostics> => ({
        applicationVersion: "0.1.0",
        nodeVersion: "v26.0.0",
        environment: "test",
        uptimeSeconds: 0,
        database: {
          available: true,
          migrationVersion: 1,
          migrationCount: 1,
          pool: { total: 1, idle: 1, waiting: 0 }
        },
        storage: { temporary: true, branding: true },
        trustProxy: "loopback",
        paths: { application: "/app", temporary: "/tmp", branding: "/branding" }
      }))
    }
  );

describe("server settings repository and service", () => {
  it("persists settings and restores the session runtime after reinitialization", async () => {
    const fake = createFakePool();
    const runtime = new AuthRuntime(fake.pool, config);
    const service = createService(fake.pool, runtime);
    await service.initialize();

    const updated = await service.updateSessions("admin-user", { lifetimeMinutes: 180, refreshMinutes: 30 });
    expect(updated.sessions).toEqual({ lifetimeMinutes: 180, refreshMinutes: 30 });
    expect(runtime.snapshot()).toMatchObject({
      sessionLifetimeSeconds: 10800,
      sessionRefreshSeconds: 1800
    });
    runtime.activate(config);
    expect(runtime.snapshot()).toMatchObject({
      sessionLifetimeSeconds: 10800,
      sessionRefreshSeconds: 1800
    });
    expect(fake.getRow()).toMatchObject({
      session_lifetime_minutes: 180,
      session_refresh_minutes: 30,
      settings_version: 2,
      updated_by: "admin-user"
    });
    expect(fake.statements.some((statement) => statement.text.includes("UPDATE cntxt.session"))).toBe(true);

    const restartedRuntime = new AuthRuntime(fake.pool, config);
    await createService(fake.pool, restartedRuntime).initialize();
    expect(restartedRuntime.snapshot()).toMatchObject({
      sessionLifetimeSeconds: 10800,
      sessionRefreshSeconds: 1800
    });
  });

  it("stores general and maintenance preferences with audit versions", async () => {
    const fake = createFakePool();
    const service = createService(fake.pool, new AuthRuntime(fake.pool, config));
    await service.initialize();
    await service.updateGeneral("admin-user", {
      supportContact: "Mesa de ayuda",
      supportEmail: "help@example.test",
      institutionalContact: "Ext. 123"
    });
    const updated = await service.updateMaintenance("admin-user", {
      enabled: true,
      message: "Actualización planificada."
    });
    expect(updated.general).toMatchObject({
      supportContact: "Mesa de ayuda",
      supportEmail: "help@example.test"
    });
    expect(updated.maintenance).toEqual({ enabled: true, message: "Actualización planificada." });
    expect(updated.settingsVersion).toBe(3);
    expect(fake.statements.filter((statement) => statement.text.includes("academic_admin_audit"))).toHaveLength(2);
  });

  it("only requests expired Better Auth sessions during cleanup", async () => {
    const fake = createFakePool();
    const service = createService(fake.pool, new AuthRuntime(fake.pool, config));
    await service.initialize();
    expect(await service.cleanup("admin-user", true)).toEqual({ expiredSessions: 0, temporaryUploads: 0 });
    const deletion = fake.statements.find((statement) => statement.text.includes("DELETE FROM cntxt.session"));
    expect(deletion?.text).toContain('"expiresAt" < now()');
    expect(deletion?.text).not.toMatch(/academic_import|student|teacher|project/i);
  });
});

describe("server settings validation", () => {
  it("validates optional contact details and session policy bounds", () => {
    expect(validateGeneralSettings({ supportContact: "", supportEmail: "", institutionalContact: "" })).toEqual({
      supportContact: "",
      supportEmail: "",
      institutionalContact: ""
    });
    expect(() =>
      validateGeneralSettings({ supportContact: "", supportEmail: "invalid", institutionalContact: "" })
    ).toThrow("formato válido");
    expect(validateSessionSettings({ lifetimeMinutes: 5, refreshMinutes: 1 })).toEqual({
      lifetimeMinutes: 5,
      refreshMinutes: 1
    });
    expect(() => validateSessionSettings({ lifetimeMinutes: 5, refreshMinutes: 6 })).toThrow("no superar la duración");
    expect(() => validateSessionSettings({ lifetimeMinutes: 0, refreshMinutes: 0 })).toThrow(
      "entre 5 minutos y 30 días"
    );
    expect(validateMaintenanceSettings({ enabled: true, message: "Aviso" })).toEqual({
      enabled: true,
      message: "Aviso"
    });
  });
});
