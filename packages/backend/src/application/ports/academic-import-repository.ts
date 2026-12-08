import type { InstitutionalCsvRecord } from "../../domain/academic-imports/plan";
import type { AcademicLoadGroupConflict, AcademicLoadPlan } from "../../domain/academic-imports/plan";
import type { AcademicLoadComparison, AcademicLoadSummary } from "../../domain/academic-imports/summary";
import type {
  AcademicImportApplyResult,
  AcademicImportRowKind,
  AcademicImportRows,
  AcademicLoadProgressPhase,
  AcademicLoadStatus,
  AcademicLoadView
} from "../academic-imports/model";

export interface AcademicImportRepository {
  recoverInterrupted(): Promise<number>;
  create(fileSha256: string, uploadedBy: string): Promise<string>;
  updateProgress(importId: string, phase: AcademicLoadProgressPhase, processedRows: number): Promise<void>;
  stagePlan(importId: string, plan: AcademicLoadPlan): Promise<void>;
  discoverConflicts(importId: string): Promise<AcademicLoadGroupConflict[]>;
  completePreparation(
    importId: string,
    plan: AcademicLoadPlan,
    conflicts: readonly AcademicLoadGroupConflict[],
    summarize: (comparison: AcademicLoadComparison) => AcademicLoadSummary
  ): Promise<AcademicLoadView>;
  markFailed(importId: string, reason: string, processedRows: number): Promise<AcademicLoadView>;
  get(importId: string): Promise<AcademicLoadView>;
  list(limit?: number, offset?: number): Promise<AcademicLoadView[]>;
  refreshPreview(
    importId: string,
    summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
  ): Promise<AcademicLoadView>;
  delete(importId: string, actorUserId: string): Promise<void>;
  rows(importId: string, kind: AcademicImportRowKind, limit?: number, offset?: number): Promise<AcademicImportRows>;
  applicationState(importId: string): Promise<{ status: AcademicLoadStatus; acceptedRows: number; expired: boolean }>;
  apply(
    importId: string,
    actorUserId: string,
    summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary,
    allowedDomains: readonly string[]
  ): Promise<AcademicImportApplyResult>;
}

export type { InstitutionalCsvRecord };
