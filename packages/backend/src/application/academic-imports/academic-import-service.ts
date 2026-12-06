import { ApplicationError } from "../errors";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import type { AcademicImportRepository } from "../ports/academic-import-repository";
import type {
  AcademicImportApplyResult,
  AcademicImportRecords,
  AcademicImportRowKind,
  AcademicImportRows,
  AcademicLoadCallbacks,
  AcademicLoadView
} from "./model";

export class AcademicImportService {
  constructor(
    private readonly repository: AcademicImportRepository,
    private readonly authorization: SiteAuthorizationPort
  ) {}

  authorize(actorUserId: string): Promise<void> {
    return this.requirePermission(actorUserId);
  }

  async prepare(
    actorUserId: string,
    records: AcademicImportRecords,
    fileSha256: string,
    observePhase?: (phase: string, durationMs: number) => void,
    callbacks?: AcademicLoadCallbacks
  ): Promise<AcademicLoadView> {
    await this.requirePermission(actorUserId);
    return this.repository.prepare(records, actorUserId, fileSha256, observePhase, callbacks);
  }

  async get(actorUserId: string, importId: string): Promise<AcademicLoadView> {
    await this.requirePermission(actorUserId);
    return this.repository.get(importId);
  }

  async list(actorUserId: string, limit = 50, offset = 0): Promise<AcademicLoadView[]> {
    await this.requirePermission(actorUserId);
    return this.repository.list(limit, offset);
  }

  async refreshPreview(actorUserId: string, importId: string): Promise<AcademicLoadView> {
    await this.requirePermission(actorUserId);
    return this.repository.refreshPreview(importId);
  }

  async delete(actorUserId: string, importId: string): Promise<void> {
    await this.requirePermission(actorUserId);
    return this.repository.delete(importId, actorUserId);
  }

  async rows(
    actorUserId: string,
    importId: string,
    kind: AcademicImportRowKind,
    limit = 50,
    offset = 0
  ): Promise<AcademicImportRows> {
    await this.requirePermission(actorUserId);
    return this.repository.rows(importId, kind, limit, offset);
  }

  async apply(actorUserId: string, importId: string, confirmed: boolean): Promise<AcademicImportApplyResult> {
    await this.requirePermission(actorUserId);
    if (!confirmed) {
      throw new ApplicationError("IMPORT_CONFIRMATION_REQUIRED", "Confirma expresamente la aplicación de la carga.");
    }
    return this.repository.apply(importId, actorUserId);
  }

  private async requirePermission(actorUserId: string): Promise<void> {
    if (!(await this.authorization.hasPermission(actorUserId, "academic.import"))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para administrar importaciones académicas.");
    }
  }
}
