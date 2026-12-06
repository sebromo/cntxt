import type { AcademicLoadIssue, InstitutionalCsvRecord } from "../../domain/academic-imports/plan";

export interface AcademicLoadSummary {
  period: string | null;
  periods: string[];
  sourceRows: number;
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  warningCount: number;
  studentsSeen: number;
  studentsCreated: number;
  studentsUpdated: number;
  studentsUnchanged: number;
  studentsRejected: number;
  teachersSeen: number;
  teachersCreated: number;
  teachersUpdated: number;
  teachersUnchanged: number;
  teachersRejected: number;
  coursesSeen: number;
  coursesCreated: number;
  coursesUpdated: number;
  coursesUnchanged: number;
  coursesRejected: number;
  groupsSeen: number;
  groupsCreated: number;
  groupsUpdated: number;
  groupsUnchanged: number;
  groupsRejected: number;
  enrollmentsSeen: number;
  newEnrollments: number;
  changedEnrollments: number;
  unchangedEnrollments: number;
  enrollmentsRejected: number;
  cancelledEnrollments: number;
  overrideDiscrepancies: number;
  unreportedActiveEnrollments: number;
}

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
