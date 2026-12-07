import { ApplicationError } from "../errors";
import type {
  ServerDiagnosticsPort,
  ServerSettingsRepository,
  SessionRuntimePort,
  TemporaryUploadCleanupPort
} from "../ports/server-administration";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import {
  ServerSettingsPolicyError,
  validateGeneralSettings,
  validateMaintenanceSettings,
  validateSessionSettings
} from "../../domain/server-administration/model";

export class ServerAdministrationService {
  constructor(
    private readonly repository: ServerSettingsRepository,
    private readonly authorization: SiteAuthorizationPort,
    private readonly sessionRuntime: SessionRuntimePort,
    private readonly temporaryUploads: TemporaryUploadCleanupPort,
    private readonly diagnostics: ServerDiagnosticsPort
  ) {}

  async initialize(): Promise<void> {
    const settings = await this.repository.initialize();
    this.sessionRuntime.updateSessionOptions(
      settings.sessions.lifetimeMinutes * 60,
      settings.sessions.refreshMinutes * 60
    );
  }

  read(actorUserId: string) {
    return this.withAdministrator(actorUserId, () => this.repository.read());
  }

  maintenanceStatus() {
    return this.repository.maintenanceStatus();
  }

  updateGeneral(actorUserId: string, input: unknown) {
    return this.withAdministrator(actorUserId, () =>
      this.repository.updateGeneral(actorUserId, validateGeneralSettings(input))
    );
  }

  async updateSessions(actorUserId: string, input: unknown) {
    return this.withAdministrator(actorUserId, async () => {
      const settings = validateSessionSettings(input);
      const updated = await this.repository.updateSessions(actorUserId, settings);
      this.sessionRuntime.updateSessionOptions(settings.lifetimeMinutes * 60, settings.refreshMinutes * 60);
      return updated;
    });
  }

  updateMaintenance(actorUserId: string, input: unknown) {
    return this.withAdministrator(actorUserId, () =>
      this.repository.updateMaintenance(actorUserId, validateMaintenanceSettings(input))
    );
  }

  async cleanup(actorUserId: string, confirmed: boolean) {
    return this.withAdministrator(actorUserId, async () => {
      if (!confirmed) {
        throw new ApplicationError("CONFIRMATION_REQUIRED", "Confirma expresamente la limpieza de datos temporales.");
      }
      const expiredSessions = await this.repository.cleanupExpiredSessions(actorUserId);
      const temporaryUploads = await this.temporaryUploads.cleanup();
      await this.repository.recordTemporaryUploadCleanup(actorUserId, temporaryUploads);
      return { expiredSessions, temporaryUploads };
    });
  }

  diagnosticsFor(actorUserId: string) {
    return this.withAdministrator(actorUserId, () => this.diagnostics.read());
  }

  private async withAdministrator<T>(actorUserId: string, operation: () => Promise<T>): Promise<T> {
    if (!(await this.authorization.isAdministrator(actorUserId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    }
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ServerSettingsPolicyError) {
        throw new ApplicationError("INVALID_SERVER_SETTINGS", error.message, undefined, "validation");
      }
      throw error;
    }
  }
}
