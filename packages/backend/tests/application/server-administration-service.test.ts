import { describe, expect, it, vi } from "vitest";
import { ApplicationError } from "../../src/application/errors";
import { ServerAdministrationService } from "../../src/application/server-administration/server-administration-service";
import type { ServerSettingsRepository } from "../../src/application/ports/server-administration";
import type { SiteAuthorizationPort } from "../../src/application/ports/site-authorization";
import type { ServerSettings } from "../../src/domain/server-administration/model";
import type { ServerDiagnostics } from "@cntxt/shared";

const settings: ServerSettings = {
  general: { supportContact: "", supportEmail: "", institutionalContact: "" },
  sessions: { lifetimeMinutes: 10080, refreshMinutes: 1440 },
  maintenance: { enabled: false, message: "Mantenimiento" },
  settingsVersion: 1,
  updatedAt: "2026-01-01T00:00:00.000Z"
};

const makeService = (isAdministrator = true) => {
  const repository: ServerSettingsRepository = {
    initialize: vi.fn(async () => settings),
    read: vi.fn(async () => settings),
    maintenanceStatus: vi.fn(async () => settings.maintenance),
    updateGeneral: vi.fn(async () => settings),
    updateSessions: vi.fn(async () => settings),
    updateMaintenance: vi.fn(async () => settings),
    cleanupExpiredSessions: vi.fn(async () => 0),
    recordTemporaryUploadCleanup: vi.fn(async () => undefined)
  };
  const authorization: SiteAuthorizationPort = {
    hasPermission: vi.fn(async () => true),
    isAdministrator: vi.fn(async () => isAdministrator)
  };
  const sessionRuntime = { updateSessionOptions: vi.fn() };
  const temporaryUploads = { cleanup: vi.fn(async () => 2) };
  const diagnostics = {
    read: vi.fn(async (): Promise<ServerDiagnostics> => ({
      applicationVersion: "0.1.0",
      nodeVersion: "v26.0.0",
      environment: "test",
      uptimeSeconds: 0,
      database: { available: true, migrationVersion: 1, migrationCount: 1, pool: { total: 1, idle: 1, waiting: 0 } },
      storage: { temporary: true, branding: true },
      trustProxy: "loopback",
      paths: { application: "/app", temporary: "/tmp", branding: "/branding" }
    }))
  };
  return {
    service: new ServerAdministrationService(repository, authorization, sessionRuntime, temporaryUploads, diagnostics),
    repository,
    authorization,
    sessionRuntime,
    temporaryUploads,
    diagnostics
  };
};

describe("ServerAdministrationService", () => {
  it("denies server settings reads to non-administrators", async () => {
    const { service, repository, authorization } = makeService(false);

    await expect(service.read("teacher-1")).rejects.toMatchObject({
      code: "ADMIN_REQUIRED"
    } satisfies Partial<ApplicationError>);

    expect(authorization.isAdministrator).toHaveBeenCalledWith("teacher-1");
    expect(repository.read).not.toHaveBeenCalled();
  });

  it("updates the active authentication session runtime after persistence succeeds", async () => {
    const { service, repository, sessionRuntime } = makeService();

    await service.updateSessions("admin-1", { lifetimeMinutes: 180, refreshMinutes: 30 });

    expect(repository.updateSessions).toHaveBeenCalledWith("admin-1", {
      lifetimeMinutes: 180,
      refreshMinutes: 30
    });
    expect(sessionRuntime.updateSessionOptions).toHaveBeenCalledWith(10800, 1800);
  });

  it("requires explicit cleanup confirmation before deleting data", async () => {
    const { service, repository, temporaryUploads } = makeService();

    await expect(service.cleanup("admin-1", false)).rejects.toMatchObject({
      code: "CONFIRMATION_REQUIRED"
    });
    expect(repository.cleanupExpiredSessions).not.toHaveBeenCalled();
    expect(temporaryUploads.cleanup).not.toHaveBeenCalled();
  });

  it("translates server policy validation into an application error", async () => {
    const { service, repository } = makeService();

    await expect(service.updateSessions("admin-1", { lifetimeMinutes: 0, refreshMinutes: 0 })).rejects.toMatchObject({
      code: "INVALID_SERVER_SETTINGS",
      kind: "validation"
    });
    expect(repository.updateSessions).not.toHaveBeenCalled();
  });

  it("keeps maintenance status publicly readable", async () => {
    const { service, repository, authorization } = makeService(false);

    await expect(service.maintenanceStatus()).resolves.toEqual(settings.maintenance);

    expect(repository.maintenanceStatus).toHaveBeenCalledOnce();
    expect(authorization.isAdministrator).not.toHaveBeenCalled();
  });
});
