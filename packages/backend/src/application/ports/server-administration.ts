import type { ServerDiagnostics } from "@cntxt/shared";
import type { ServerSettings } from "../../domain/server-administration/model";

export interface ServerSettingsRepository {
  initialize(): Promise<ServerSettings>;
  read(): Promise<ServerSettings>;
  maintenanceStatus(): Promise<ServerSettings["maintenance"]>;
  updateGeneral(actorUserId: string, settings: ServerSettings["general"]): Promise<ServerSettings>;
  updateSessions(actorUserId: string, settings: ServerSettings["sessions"]): Promise<ServerSettings>;
  updateMaintenance(actorUserId: string, settings: ServerSettings["maintenance"]): Promise<ServerSettings>;
  cleanupExpiredSessions(actorUserId: string): Promise<number>;
  recordTemporaryUploadCleanup(actorUserId: string, deletedDirectories: number): Promise<void>;
}

export interface SessionRuntimePort {
  updateSessionOptions(lifetimeSeconds: number, refreshSeconds: number): void;
}

export interface TemporaryUploadCleanupPort {
  cleanup(): Promise<number>;
}

export interface ServerDiagnosticsPort {
  read(): Promise<ServerDiagnostics>;
}
