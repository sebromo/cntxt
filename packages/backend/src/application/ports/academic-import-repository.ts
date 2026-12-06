import type { InstitutionalCsvRecord } from "../../domain/academic-imports/plan";
import type {
  AcademicImportApplyResult,
  AcademicImportRecords,
  AcademicImportRowKind,
  AcademicImportRows,
  AcademicLoadCallbacks,
  AcademicLoadView
} from "../academic-imports/model";

export interface AcademicImportRepository {
  prepare(
    records: AcademicImportRecords,
    uploadedBy: string,
    fileSha256: string,
    observePhase?: (phase: string, durationMs: number) => void,
    callbacks?: AcademicLoadCallbacks
  ): Promise<AcademicLoadView>;
  get(importId: string): Promise<AcademicLoadView>;
  list(limit?: number, offset?: number): Promise<AcademicLoadView[]>;
  refreshPreview(importId: string): Promise<AcademicLoadView>;
  delete(importId: string, actorUserId: string): Promise<void>;
  rows(importId: string, kind: AcademicImportRowKind, limit?: number, offset?: number): Promise<AcademicImportRows>;
  apply(importId: string, actorUserId: string): Promise<AcademicImportApplyResult>;
}

export type { InstitutionalCsvRecord };
