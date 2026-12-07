import type { AcademicLoadIssue, InstitutionalCsvRecord } from "../../domain/academic-imports/plan";
import type { AdminImport } from "@cntxt/shared";
export type { AcademicLoadSummary } from "../../domain/academic-imports/summary";

export type AcademicLoadStatus = AdminImport["status"];
export type AcademicLoadView = AdminImport;

export type AcademicLoadProgressPhase = "staging" | "normalizing" | "persisting" | "preview" | "complete" | "failed";

export interface AcademicLoadCallbacks {
  onCreated?: (importId: string) => void;
  onProgress?: (phase: AcademicLoadProgressPhase, processedRows: number) => void;
}

export type AcademicImportRowKind = "errors" | "warnings" | "discrepancies";

export interface AcademicImportRows {
  total: number;
  rows: Array<Record<string, unknown>>;
}

export interface AcademicImportApplyResult {
  import: AcademicLoadView;
  written: { courses: number; teachers: number; groups: number; students: number; enrollments: number };
}

export type AcademicImportRecords = AsyncIterable<InstitutionalCsvRecord>;
export type AcademicImportIssue = AcademicLoadIssue;
