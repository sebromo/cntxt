import { performance } from "node:perf_hooks";
import {
  buildAcademicLoadPlan,
  rejectReferencedAcademicGroups,
  type AcademicLoadPlan,
  type InstitutionalCsvRecord
} from "../../domain/academic-imports/plan";
import {
  buildAcademicLoadSummary,
  isAcademicLoadSummary,
  refreshAcademicLoadSummary
} from "../../domain/academic-imports/summary";
import { ApplicationError } from "../errors";
import type { ActiveImportLeasePort } from "../ports/active-import-lease";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import type { AcademicImportRepository } from "../ports/academic-import-repository";
import type {
  AcademicImportApplyResult,
  AcademicImportRecords,
  AcademicImportRowKind,
  AcademicImportRows,
  AcademicLoadCallbacks,
  AcademicLoadProgressPhase,
  AcademicLoadView
} from "./model";

const MAX_IMPORT_ROWS = 250_000;
const PROGRESS_INTERVAL = 2_500;
const validFileHash = /^[0-9a-f]{64}$/;

const validatePage = (limit: number, offset: number): void => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 250 || !Number.isInteger(offset) || offset < 0) {
    throw new ApplicationError("INVALID_PAGE", "La paginación no es válida.");
  }
};

const isImportRowKind = (kind: string): kind is AcademicImportRowKind =>
  kind === "errors" || kind === "warnings" || kind === "discrepancies";

export class AcademicImportService {
  constructor(
    private readonly repository: AcademicImportRepository,
    private readonly authorization: SiteAuthorizationPort,
    private readonly activeImportLease: ActiveImportLeasePort,
    private readonly allowedDomains: () => readonly string[] = () => []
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
    if (!validFileHash.test(fileSha256)) {
      throw new ApplicationError("INVALID_FILE_HASH", "No se pudo verificar el archivo recibido.");
    }

    return this.activeImportLease.withActiveImportLease(async () => {
      const importId = await this.repository.create(fileSha256, actorUserId);
      let processedRows = 0;
      let plan: AcademicLoadPlan | undefined;
      try {
        callbacks?.onCreated?.(importId);
        const normalizationStarted = performance.now();
        await this.reportProgress(importId, "staging", 0, callbacks);
        const reportProgress = async (phase: AcademicLoadProgressPhase, rows: number): Promise<void> =>
          this.reportProgress(importId, phase, rows, callbacks);
        async function* boundedRecords(): AsyncGenerator<InstitutionalCsvRecord> {
          for await (const record of records) {
            processedRows += 1;
            if (processedRows > MAX_IMPORT_ROWS) {
              throw new ApplicationError("IMPORT_ROW_LIMIT", `El CSV supera el límite de ${MAX_IMPORT_ROWS} filas.`);
            }
            if (processedRows % PROGRESS_INTERVAL === 0) {
              await reportProgress("normalizing", processedRows);
            }
            yield record;
          }
        }

        plan = await buildAcademicLoadPlan(boundedRecords());
        observePhase?.("normalization", performance.now() - normalizationStarted);

        await this.reportProgress(importId, "persisting", processedRows, callbacks);
        await this.repository.stagePlan(importId, plan);

        const conflicts = await this.repository.discoverConflicts(importId);
        const adjustedPlan = rejectReferencedAcademicGroups(plan, conflicts);

        await this.reportProgress(importId, "preview", processedRows, callbacks);
        const previewStarted = performance.now();
        const result = await this.repository.completePreparation(importId, adjustedPlan, conflicts, (comparison) =>
          buildAcademicLoadSummary(adjustedPlan, comparison)
        );
        observePhase?.("preview", performance.now() - previewStarted);
        await this.reportProgress(importId, "complete", processedRows, callbacks);
        return result;
      } catch (error) {
        const reason = error instanceof ApplicationError ? error.message : "Error interno al procesar la carga.";
        const failed = await this.repository.markFailed(importId, reason, plan?.sourceRows ?? processedRows);
        callbacks?.onProgress?.("failed", plan?.sourceRows ?? processedRows);
        return failed;
      }
    });
  }

  recoverInterrupted(): Promise<number> {
    return this.activeImportLease.withExclusiveImportLease(() => this.repository.recoverInterrupted());
  }

  async get(actorUserId: string, importId: string): Promise<AcademicLoadView> {
    await this.requirePermission(actorUserId);
    return this.repository.get(importId);
  }

  async list(actorUserId: string, limit = 50, offset = 0): Promise<AcademicLoadView[]> {
    await this.requirePermission(actorUserId);
    validatePage(limit, offset);
    return this.repository.list(limit, offset);
  }

  async refreshPreview(actorUserId: string, importId: string): Promise<AcademicLoadView> {
    await this.requirePermission(actorUserId);
    const current = await this.repository.get(importId);
    if (current.status !== "ready") {
      throw new ApplicationError(
        "IMPORT_NOT_READY",
        "Solo se puede actualizar la vista previa de una carga con filas aceptadas."
      );
    }
    if (!isAcademicLoadSummary(current.summary)) {
      throw new ApplicationError("IMPORT_NOT_READY", "La vista previa de esta carga no se puede actualizar.");
    }
    return this.repository.refreshPreview(importId, refreshAcademicLoadSummary);
  }

  async delete(actorUserId: string, importId: string): Promise<void> {
    await this.requirePermission(actorUserId);
    const current = await this.repository.get(importId);
    if (current.status === "parsing") {
      throw new ApplicationError(
        "IMPORT_IN_PROGRESS",
        "No se puede eliminar una carga que todavía se está procesando."
      );
    }
    await this.repository.delete(importId, actorUserId);
  }

  async rows(
    actorUserId: string,
    importId: string,
    kind: AcademicImportRowKind,
    limit = 50,
    offset = 0
  ): Promise<AcademicImportRows> {
    await this.requirePermission(actorUserId);
    validatePage(limit, offset);
    if (!isImportRowKind(kind)) {
      throw new ApplicationError("INVALID_IMPORT_ROW_KIND", "El tipo de filas solicitado no es válido.");
    }
    return this.repository.rows(importId, kind, limit, offset);
  }

  async apply(actorUserId: string, importId: string, confirmed: boolean): Promise<AcademicImportApplyResult> {
    await this.requirePermission(actorUserId);
    if (!confirmed) {
      throw new ApplicationError("IMPORT_CONFIRMATION_REQUIRED", "Confirma expresamente la aplicación de la carga.");
    }

    const state = await this.repository.applicationState(importId);
    if (state.status !== "ready") {
      throw new ApplicationError("IMPORT_NOT_READY", "La importación tiene errores o ya fue aplicada.");
    }
    if (state.expired) {
      throw new ApplicationError("IMPORT_PREVIEW_EXPIRED", "La vista previa expiró. Carga el archivo nuevamente.");
    }
    if (state.acceptedRows === 0) {
      throw new ApplicationError("IMPORT_NO_ACCEPTED_ROWS", "La importación no contiene filas aceptadas para aplicar.");
    }
    return this.repository.apply(importId, actorUserId, refreshAcademicLoadSummary, this.allowedDomains());
  }

  private async reportProgress(
    importId: string,
    phase: AcademicLoadProgressPhase,
    processedRows: number,
    callbacks?: AcademicLoadCallbacks
  ): Promise<void> {
    await this.repository.updateProgress(importId, phase, processedRows);
    callbacks?.onProgress?.(phase, processedRows);
  }

  private async requirePermission(actorUserId: string): Promise<void> {
    if (!(await this.authorization.hasPermission(actorUserId, "academic.import"))) {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para administrar importaciones académicas.");
    }
  }
}
