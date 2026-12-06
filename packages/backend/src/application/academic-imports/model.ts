import type { AcademicLoadIssue, InstitutionalCsvRecord } from "../../domain/academic-imports/plan";
import type { AcademicLoadSummary } from "../../domain/academic-imports/summary";
export type { AcademicLoadSummary } from "../../domain/academic-imports/summary";

export type AcademicLoadStatus = "parsing" | "ready" | "invalid" | "applied" | "failed" | "legacy";

export interface AcademicLoadView {
  importId: string;
  period: string | null;
  status: AcademicLoadStatus;
  uploadedAt: string;
  appliedAt: string | null;
  sourceRows: number;
  errorRows: number;
  progressRows: number;
  progressPhase: string | null;
  summary: AcademicLoadSummary | Record<string, unknown>;
  failureReason: string | null;
}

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
