import type { AcademicLoadPlan } from "./plan";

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

export interface AcademicLoadComparison {
  students: { seen: number; created: number; updated: number };
  teachers: { seen: number; created: number; updated: number };
  courses: { seen: number; created: number; updated: number };
  groups: { seen: number; created: number; updated: number };
  enrollments: { seen: number; created: number; updated: number; cancelled: number };
  overrideDiscrepancies: number;
  unreportedActiveEnrollments: number;
}

const withEntityCounts = (
  seen: number,
  created: number,
  updated: number,
  rejected: number
): { seen: number; created: number; updated: number; unchanged: number; rejected: number } => ({
  seen: seen + rejected,
  created,
  updated,
  unchanged: Math.max(0, seen - created - updated),
  rejected
});

export const buildAcademicLoadSummary = (
  plan: AcademicLoadPlan,
  comparison: AcademicLoadComparison
): AcademicLoadSummary => {
  const students = withEntityCounts(
    comparison.students.seen,
    comparison.students.created,
    comparison.students.updated,
    plan.rejectedEntities.student
  );
  const teachers = withEntityCounts(
    comparison.teachers.seen,
    comparison.teachers.created,
    comparison.teachers.updated,
    plan.rejectedEntities.teacher
  );
  const courses = withEntityCounts(
    comparison.courses.seen,
    comparison.courses.created,
    comparison.courses.updated,
    plan.rejectedEntities.course
  );
  const groups = withEntityCounts(
    comparison.groups.seen,
    comparison.groups.created,
    comparison.groups.updated,
    plan.rejectedEntities.group
  );
  const enrollments = withEntityCounts(
    comparison.enrollments.seen,
    comparison.enrollments.created,
    comparison.enrollments.updated,
    plan.rejectedEntities.enrollment
  );

  return {
    period: plan.periodId,
    periods: plan.periodIds,
    sourceRows: plan.sourceRows,
    acceptedRows: plan.acceptedRows,
    rejectedRows: plan.rejectedRows,
    duplicateRows: plan.duplicateRows,
    warningCount: plan.issues.filter((issue) => issue.severity === "warning").length,
    studentsSeen: students.seen,
    studentsCreated: students.created,
    studentsUpdated: students.updated,
    studentsUnchanged: students.unchanged,
    studentsRejected: students.rejected,
    teachersSeen: teachers.seen,
    teachersCreated: teachers.created,
    teachersUpdated: teachers.updated,
    teachersUnchanged: teachers.unchanged,
    teachersRejected: teachers.rejected,
    coursesSeen: courses.seen,
    coursesCreated: courses.created,
    coursesUpdated: courses.updated,
    coursesUnchanged: courses.unchanged,
    coursesRejected: courses.rejected,
    groupsSeen: groups.seen,
    groupsCreated: groups.created,
    groupsUpdated: groups.updated,
    groupsUnchanged: groups.unchanged,
    groupsRejected: groups.rejected,
    enrollmentsSeen: enrollments.seen,
    newEnrollments: enrollments.created,
    changedEnrollments: enrollments.updated,
    unchangedEnrollments: enrollments.unchanged,
    enrollmentsRejected: enrollments.rejected,
    cancelledEnrollments: comparison.enrollments.cancelled,
    overrideDiscrepancies: comparison.overrideDiscrepancies,
    unreportedActiveEnrollments: comparison.unreportedActiveEnrollments
  };
};

export const refreshAcademicLoadSummary = (
  current: AcademicLoadSummary,
  comparison: AcademicLoadComparison
): AcademicLoadSummary => ({
  ...current,
  studentsSeen: comparison.students.seen + current.studentsRejected,
  studentsCreated: comparison.students.created,
  studentsUpdated: comparison.students.updated,
  studentsUnchanged: Math.max(0, comparison.students.seen - comparison.students.created - comparison.students.updated),
  teachersSeen: comparison.teachers.seen + current.teachersRejected,
  teachersCreated: comparison.teachers.created,
  teachersUpdated: comparison.teachers.updated,
  teachersUnchanged: Math.max(0, comparison.teachers.seen - comparison.teachers.created - comparison.teachers.updated),
  coursesSeen: comparison.courses.seen + current.coursesRejected,
  coursesCreated: comparison.courses.created,
  coursesUpdated: comparison.courses.updated,
  coursesUnchanged: Math.max(0, comparison.courses.seen - comparison.courses.created - comparison.courses.updated),
  groupsSeen: comparison.groups.seen + current.groupsRejected,
  groupsCreated: comparison.groups.created,
  groupsUpdated: comparison.groups.updated,
  groupsUnchanged: Math.max(0, comparison.groups.seen - comparison.groups.created - comparison.groups.updated),
  enrollmentsSeen: comparison.enrollments.seen + current.enrollmentsRejected,
  newEnrollments: comparison.enrollments.created,
  changedEnrollments: comparison.enrollments.updated,
  unchangedEnrollments: Math.max(
    0,
    comparison.enrollments.seen - comparison.enrollments.created - comparison.enrollments.updated
  ),
  cancelledEnrollments: comparison.enrollments.cancelled,
  overrideDiscrepancies: comparison.overrideDiscrepancies,
  unreportedActiveEnrollments: comparison.unreportedActiveEnrollments
});

export const isAcademicLoadSummary = (value: unknown): value is AcademicLoadSummary => {
  if (typeof value !== "object" || value === null) return false;
  const summary = value as Record<string, unknown>;
  return (
    (summary["period"] === null || typeof summary["period"] === "string") &&
    Array.isArray(summary["periods"]) &&
    typeof summary["sourceRows"] === "number" &&
    typeof summary["acceptedRows"] === "number" &&
    typeof summary["rejectedRows"] === "number" &&
    typeof summary["studentsRejected"] === "number" &&
    typeof summary["teachersRejected"] === "number" &&
    typeof summary["coursesRejected"] === "number" &&
    typeof summary["groupsRejected"] === "number" &&
    typeof summary["enrollmentsRejected"] === "number"
  );
};
