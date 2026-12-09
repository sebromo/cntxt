import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { from as copyFrom } from "pg-copy-streams";
import type { Client, QueryResultRow } from "pg";
import type { BackendEnv } from "../../../env";
import { ApplicationError } from "../../../application/errors";
import { withClient } from "../../../db/postgres";
import {
  type AcademicLoadCourseAlias,
  type AcademicLoadIssue,
  type AcademicLoadGroupConflict,
  type AcademicLoadPlan
} from "../../../domain/academic-imports/plan";
import type { AcademicLoadComparison, AcademicLoadSummary } from "../../../domain/academic-imports/summary";
import { isAcademicLoadSummary } from "../../../domain/academic-imports/summary";
import type {
  AcademicImportApplyResult,
  AcademicImportRowKind,
  AcademicImportRows,
  AcademicLoadProgressPhase,
  AcademicLoadStatus,
  AcademicLoadView
} from "../../../application/academic-imports/model";
import type { AcademicImportRepository } from "../../../application/ports/academic-import-repository";

const IMPORT_LOCK_NAMESPACE = "cntxt-academic-import:";
const IMPORT_APPLY_LOCK = "cntxt-academic-import-apply";

interface LoadRow extends QueryResultRow {
  load_id: string;
  period_id: string | null;
  status: AcademicLoadStatus;
  uploaded_at: Date | string;
  applied_at: Date | string | null;
  source_rows: number;
  accepted_rows: number;
  rejected_rows: number;
  preview_fingerprint: string | null;
  progress_rows: number;
  progress_phase: string;
  summary: AcademicLoadSummary | Record<string, unknown>;
  failure_reason: string | null;
}

interface Counts extends QueryResultRow {
  students_seen: string;
  students_created: string;
  students_updated: string;
  teachers_seen: string;
  teachers_created: string;
  teachers_updated: string;
  courses_seen: string;
  courses_created: string;
  courses_updated: string;
  groups_seen: string;
  groups_created: string;
  groups_updated: string;
  enrollments_seen: string;
  enrollments_created: string;
  enrollments_updated: string;
  cancelled_enrollments: string;
  override_discrepancies: string;
  unreported_active_enrollments: string;
}

const viewFromRow = (row: LoadRow): AcademicLoadView => ({
  importId: row.load_id,
  period: row.period_id,
  status: row.status,
  uploadedAt: new Date(row.uploaded_at).toISOString(),
  appliedAt: row.applied_at ? new Date(row.applied_at).toISOString() : null,
  sourceRows: Number(row.source_rows),
  errorRows: Number(row.rejected_rows),
  progressRows: Number(row.progress_rows),
  progressPhase: row.progress_phase,
  summary: row.summary ?? {},
  failureReason: row.failure_reason
});

const loadSelect = `
  SELECT load_id, period_id, status, uploaded_at, applied_at, source_rows,
    accepted_rows, rejected_rows, preview_fingerprint, progress_rows, progress_phase, summary, failure_reason
  FROM cntxt.academic_loads
`;

const getLoadWithClient = async (client: Client, importId: string, lock = false): Promise<LoadRow> => {
  const result = await client.query<LoadRow>(`${loadSelect} WHERE load_id = $1${lock ? " FOR UPDATE" : ""}`, [
    importId
  ]);
  const row = result.rows[0];
  if (!row) throw new ApplicationError("IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
  return row;
};

const csvValue = (value: unknown): string =>
  value === null || value === undefined ? "\\N" : `"${String(value).replaceAll('"', '""')}"`;

const copyRows = async <T>(
  client: Client,
  table: string,
  columns: string[],
  rows: readonly T[],
  values: (row: T) => unknown[]
): Promise<void> => {
  if (rows.length === 0) return;
  async function* csvLines(): AsyncGenerator<string> {
    for (const row of rows) yield `${values(row).map(csvValue).join(",")}\n`;
  }
  await pipeline(
    Readable.from(csvLines()),
    client.query(copyFrom(`COPY ${table} (${columns.join(", ")}) FROM STDIN WITH (FORMAT csv, NULL '\\N')`))
  );
};

const findReferencedGroupConflicts = async (client: Client, importId: string): Promise<AcademicLoadGroupConflict[]> => {
  const result = await client.query<{
    period_id: string;
    group_id: string;
    source_rows: number;
    first_row_number: number;
  }>(
    `
    SELECT s.period_id, s.group_id, s.source_rows, s.first_row_number
    FROM cntxt.academic_load_groups s
    LEFT JOIN cntxt.academic_groups current_group
      ON current_group.period_id = s.period_id AND current_group.group_id = s.group_id
    WHERE s.load_id = $1
      AND current_group.group_id IS NOT NULL
      AND (
        current_group.course_code IS DISTINCT FROM s.course_code
        OR current_group.group_number IS DISTINCT FROM s.group_number
        OR (
          s.teacher_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'group' AND o.period_id = s.period_id
              AND o.entity_id = s.group_id AND o.field_name = 'teacher_id'
          )
          AND current_group.teacher_id IS DISTINCT FROM s.teacher_id
        )
      )
      AND (
        EXISTS (
          SELECT 1 FROM cntxt.classroom_projects p
          WHERE p.enrollment_period_id = s.period_id AND p.group_id = s.group_id
        )
        OR EXISTS (
          SELECT 1 FROM cntxt.project_drafts p
          WHERE p.enrollment_period_id = s.period_id AND p.group_id = s.group_id
        )
      )
  `,
    [importId]
  );
  return result.rows.map((row) => ({
    periodId: row.period_id,
    groupId: row.group_id,
    sourceRows: Number(row.source_rows),
    firstRowNumber: Number(row.first_row_number)
  }));
};

const deleteRejectedGroups = async (
  client: Client,
  importId: string,
  conflicts: readonly AcademicLoadGroupConflict[]
): Promise<void> => {
  if (conflicts.length === 0) return;
  const rows = conflicts.map(({ periodId, groupId }) => ({ period_id: periodId, group_id: groupId }));
  await client.query(
    `
    DELETE FROM cntxt.academic_load_groups s
    USING jsonb_to_recordset($2::jsonb) AS bad(period_id text, group_id text)
    WHERE s.load_id = $1 AND s.period_id = bad.period_id AND s.group_id = bad.group_id
  `,
    [importId, JSON.stringify(rows)]
  );
  await client.query(
    `
    DELETE FROM cntxt.academic_load_enrollments e
    USING jsonb_to_recordset($2::jsonb) AS bad(period_id text, group_id text)
    WHERE e.load_id = $1 AND e.period_id = bad.period_id AND e.group_id = bad.group_id
  `,
    [importId, JSON.stringify(rows)]
  );
};

const copyPlan = async (client: Client, importId: string, plan: AcademicLoadPlan): Promise<void> => {
  await copyRows(
    client,
    "cntxt.academic_load_students",
    [
      "load_id",
      "student_id",
      "student_code",
      "student_first_name",
      "student_last_name",
      "student_email_institutional",
      "source_rows",
      "first_row_number"
    ],
    plan.students,
    (row) => [
      importId,
      row.studentId,
      row.studentCode,
      row.firstName,
      row.lastName,
      row.institutionalEmail,
      row.sourceRows,
      row.firstRowNumber
    ]
  );
  await copyRows(
    client,
    "cntxt.academic_load_teachers",
    [
      "load_id",
      "teacher_id",
      "teacher_first_name",
      "teacher_last_name",
      "teacher_email_institutional",
      "source_rows",
      "first_row_number"
    ],
    plan.teachers,
    (row) => [
      importId,
      row.teacherId,
      row.firstName,
      row.lastName,
      row.institutionalEmail,
      row.sourceRows,
      row.firstRowNumber
    ]
  );
  await copyRows(
    client,
    "cntxt.academic_load_courses",
    ["load_id", "course_code", "internal_code", "course_name", "course_alias", "source_rows", "first_row_number"],
    plan.courses,
    (row) => [
      importId,
      row.courseCode,
      row.internalCode,
      row.courseName,
      row.courseAlias,
      row.sourceRows,
      row.firstRowNumber
    ]
  );
  await copyRows(
    client,
    "cntxt.academic_load_course_aliases",
    ["load_id", "course_code", "program", "department", "course_alias", "source_rows", "first_row_number"],
    plan.courseAliases,
    (row: AcademicLoadCourseAlias) => [
      importId,
      row.courseCode,
      row.program,
      row.department,
      row.courseAlias,
      row.sourceRows,
      row.firstRowNumber
    ]
  );
  await copyRows(
    client,
    "cntxt.academic_load_groups",
    [
      "load_id",
      "period_id",
      "group_id",
      "course_code",
      "group_number",
      "teacher_id",
      "teacher_email_institutional_snapshot",
      "teacher_first_name_snapshot",
      "teacher_last_name_snapshot",
      "schedule",
      "shift",
      "source_rows",
      "first_row_number"
    ],
    plan.groups,
    (row) => [
      importId,
      row.periodId,
      row.groupId,
      row.courseCode,
      row.groupNumber,
      row.teacherId,
      row.teacherEmail,
      row.teacherFirstName,
      row.teacherLastName,
      row.schedule,
      row.shift,
      row.sourceRows,
      row.firstRowNumber
    ]
  );
  await copyRows(
    client,
    "cntxt.academic_load_enrollments",
    ["load_id", "period_id", "group_id", "student_id", "course_status", "source_rows", "first_row_number"],
    plan.enrollments,
    (row) => [importId, row.periodId, row.groupId, row.studentId, row.courseStatus, row.sourceRows, row.firstRowNumber]
  );
};

const copyIssues = async (client: Client, importId: string, issues: AcademicLoadIssue[]): Promise<void> =>
  copyRows(
    client,
    "cntxt.academic_load_issues",
    [
      "load_id",
      "issue_key",
      "severity",
      "scope",
      "entity_type",
      "entity_key",
      "row_number",
      "affected_rows",
      "code",
      "message",
      "details"
    ],
    issues,
    (issue) => [
      importId,
      issue.issueKey,
      issue.severity,
      issue.scope,
      issue.entityType,
      JSON.stringify(issue.entityKey),
      issue.rowNumber,
      issue.affectedRows,
      issue.code,
      issue.message,
      JSON.stringify(issue.details)
    ]
  );

const compareLoad = async (
  client: Client,
  importId: string
): Promise<{
  comparison: AcademicLoadComparison;
  fingerprint: string;
}> => {
  const countsResult = await client.query<Counts>(
    `
      WITH students AS (
        SELECT s.*, t.student_id AS existing_id,
          (
            (s.student_code <> '' AND t.student_code IS DISTINCT FROM s.student_code)
            OR (s.student_first_name <> '' AND t.student_first_name IS DISTINCT FROM s.student_first_name)
            OR (s.student_last_name <> '' AND t.student_last_name IS DISTINCT FROM s.student_last_name)
            OR (s.student_email_institutional <> '' AND t.student_email_institutional IS DISTINCT FROM s.student_email_institutional)
          ) AS changed
        FROM cntxt.academic_load_students s
        LEFT JOIN cntxt.students t ON t.student_id = s.student_id
        WHERE s.load_id = $1
      ), teachers AS (
        SELECT s.*, t.teacher_id AS existing_id,
          (
            (s.teacher_first_name <> '' AND t.teacher_first_name IS DISTINCT FROM s.teacher_first_name)
            OR (s.teacher_last_name <> '' AND t.teacher_last_name IS DISTINCT FROM s.teacher_last_name)
            OR (s.teacher_email_institutional <> '' AND t.teacher_email_institutional IS DISTINCT FROM s.teacher_email_institutional)
          ) AS changed
        FROM cntxt.academic_load_teachers s
        LEFT JOIN cntxt.teachers t ON t.teacher_id = s.teacher_id
        WHERE s.load_id = $1
      ), courses AS (
        SELECT s.*, t.course_code AS existing_id,
          (
            t.course_code IS NOT NULL AND (
              t.course_name IS DISTINCT FROM s.course_name
              OR (s.internal_code <> '' AND t.internal_code IS DISTINCT FROM s.internal_code)
              OR (s.course_alias <> '' AND t.course_alias IS DISTINCT FROM s.course_alias)
            )
          ) AS changed
        FROM cntxt.academic_load_courses s
        LEFT JOIN cntxt.courses t ON t.course_code = s.course_code
        WHERE s.load_id = $1
      ), groups AS (
        SELECT s.*, t.group_id AS existing_id,
          (
            t.group_id IS NOT NULL AND (
              t.course_code IS DISTINCT FROM s.course_code
              OR t.group_number IS DISTINCT FROM s.group_number
              OR (s.teacher_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM cntxt.academic_overrides o
                WHERE o.entity_type = 'group' AND o.period_id = s.period_id
                  AND o.entity_id = s.group_id AND o.field_name = 'teacher_id'
              ) AND t.teacher_id IS DISTINCT FROM s.teacher_id)
              OR (s.schedule <> '' AND NOT EXISTS (
                SELECT 1 FROM cntxt.academic_overrides o
                WHERE o.entity_type = 'group' AND o.period_id = s.period_id
                  AND o.entity_id = s.group_id AND o.field_name = 'schedule'
              ) AND t.schedule IS DISTINCT FROM s.schedule)
              OR (s.shift <> '' AND NOT EXISTS (
                SELECT 1 FROM cntxt.academic_overrides o
                WHERE o.entity_type = 'group' AND o.period_id = s.period_id
                  AND o.entity_id = s.group_id AND o.field_name = 'shift'
              ) AND t.shift IS DISTINCT FROM s.shift)
            )
          ) AS changed
        FROM cntxt.academic_load_groups s
        LEFT JOIN cntxt.academic_groups t ON t.period_id = s.period_id AND t.group_id = s.group_id
        WHERE s.load_id = $1
      ), enrollments AS (
        SELECT s.*, t.student_id AS existing_id,
          (t.student_id IS NOT NULL AND (
            t.course_status IS DISTINCT FROM s.course_status
            OR t.active IS DISTINCT FROM (s.course_status = 'matriculada')
          )) AS changed
        FROM cntxt.academic_load_enrollments s
        LEFT JOIN cntxt.enrollments t
          ON t.period_id = s.period_id AND t.group_id = s.group_id AND t.student_id = s.student_id
        WHERE s.load_id = $1
      )
      SELECT
        (SELECT count(*) FROM students)::text AS students_seen,
        (SELECT count(*) FROM students WHERE existing_id IS NULL)::text AS students_created,
        (SELECT count(*) FROM students WHERE existing_id IS NOT NULL AND changed)::text AS students_updated,
        (SELECT count(*) FROM teachers)::text AS teachers_seen,
        (SELECT count(*) FROM teachers WHERE existing_id IS NULL)::text AS teachers_created,
        (SELECT count(*) FROM teachers WHERE existing_id IS NOT NULL AND changed)::text AS teachers_updated,
        (SELECT count(*) FROM courses)::text AS courses_seen,
        (SELECT count(*) FROM courses WHERE existing_id IS NULL)::text AS courses_created,
        (SELECT count(*) FROM courses WHERE existing_id IS NOT NULL AND changed)::text AS courses_updated,
        (SELECT count(*) FROM groups)::text AS groups_seen,
        (SELECT count(*) FROM groups WHERE existing_id IS NULL)::text AS groups_created,
        (SELECT count(*) FROM groups WHERE existing_id IS NOT NULL AND changed)::text AS groups_updated,
        (SELECT count(*) FROM enrollments)::text AS enrollments_seen,
        (SELECT count(*) FROM enrollments WHERE existing_id IS NULL)::text AS enrollments_created,
        (SELECT count(*) FROM enrollments WHERE existing_id IS NOT NULL AND changed)::text AS enrollments_updated,
        (SELECT count(*) FROM enrollments WHERE course_status = 'cancelada')::text AS cancelled_enrollments,
        (
          (SELECT count(*) FROM cntxt.academic_load_students s JOIN cntxt.academic_overrides o
            ON o.entity_type = 'student' AND o.entity_id = s.student_id AND o.period_id = ''
            AND o.related_id = '' AND o.field_name IN ('first_name', 'last_name', 'institutional_email')
            AND ((o.field_name = 'first_name' AND s.student_first_name <> '' AND o.override_value IS DISTINCT FROM s.student_first_name)
              OR (o.field_name = 'last_name' AND s.student_last_name <> '' AND o.override_value IS DISTINCT FROM s.student_last_name)
              OR (o.field_name = 'institutional_email' AND s.student_email_institutional <> ''
                AND lower(btrim(o.override_value)) IS DISTINCT FROM lower(btrim(s.student_email_institutional))))
            WHERE s.load_id = $1)
          + (SELECT count(*) FROM cntxt.academic_load_teachers s JOIN cntxt.academic_overrides o
            ON o.entity_type = 'teacher' AND o.entity_id = s.teacher_id AND o.period_id = ''
            AND o.related_id = '' AND ((o.field_name = 'first_name' AND s.teacher_first_name <> '' AND o.override_value IS DISTINCT FROM s.teacher_first_name)
              OR (o.field_name = 'last_name' AND s.teacher_last_name <> '' AND o.override_value IS DISTINCT FROM s.teacher_last_name)
              OR (o.field_name = 'institutional_email' AND s.teacher_email_institutional <> ''
                AND lower(btrim(o.override_value)) IS DISTINCT FROM lower(btrim(s.teacher_email_institutional))))
            WHERE s.load_id = $1)
          + (SELECT count(*) FROM cntxt.academic_load_courses s JOIN cntxt.academic_overrides o
            ON o.entity_type = 'course' AND o.entity_id = s.course_code AND o.period_id = ''
            AND o.related_id = '' AND ((o.field_name = 'course_name' AND o.override_value IS DISTINCT FROM s.course_name)
              OR (o.field_name = 'course_alias' AND s.course_alias <> '' AND o.override_value IS DISTINCT FROM s.course_alias))
            WHERE s.load_id = $1)
          + (SELECT count(*) FROM cntxt.academic_load_groups s JOIN cntxt.academic_overrides o
            ON o.entity_type = 'group' AND o.period_id = s.period_id AND o.entity_id = s.group_id
            AND ((o.field_name = 'teacher_id' AND s.teacher_id IS NOT NULL AND o.override_value IS DISTINCT FROM s.teacher_id)
              OR (o.field_name = 'schedule' AND s.schedule <> '' AND o.override_value IS DISTINCT FROM s.schedule)
              OR (o.field_name = 'shift' AND s.shift <> '' AND o.override_value IS DISTINCT FROM s.shift))
            WHERE s.load_id = $1)
          + (SELECT count(*) FROM cntxt.academic_load_enrollments s JOIN cntxt.academic_overrides o
            ON o.entity_type = 'enrollment' AND o.period_id = s.period_id AND o.entity_id = s.group_id
            AND o.related_id = s.student_id AND o.field_name = 'course_status'
            AND o.override_value IS DISTINCT FROM s.course_status WHERE s.load_id = $1)
        )::text AS override_discrepancies,
        (SELECT count(*) FROM cntxt.enrollments e
          LEFT JOIN cntxt.academic_overrides o ON o.entity_type = 'enrollment'
            AND o.period_id = e.period_id AND o.entity_id = e.group_id AND o.related_id = e.student_id
            AND o.field_name = 'course_status'
          WHERE e.period_id IN (
            SELECT DISTINCT s.period_id FROM cntxt.academic_load_groups s WHERE s.load_id = $1
          )
            AND coalesce(o.override_value, e.course_status) = 'matriculada'
            AND NOT EXISTS (SELECT 1 FROM cntxt.academic_load_enrollments s
              WHERE s.load_id = $1 AND s.period_id = e.period_id AND s.group_id = e.group_id
                AND s.student_id = e.student_id)
            )::text AS unreported_active_enrollments
    `,
    [importId]
  );
  const fingerprintResult = await client.query<{ fingerprint: string }>(
    `
      SELECT md5(concat_ws('|',
        coalesce((SELECT string_agg(jsonb_build_array(s.student_id, to_jsonb(t),
          coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.field_name) FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'student' AND o.entity_id = s.student_id AND o.period_id = ''), '[]'::jsonb)
          )::text, '' ORDER BY s.student_id)
          FROM cntxt.academic_load_students s LEFT JOIN cntxt.students t ON t.student_id = s.student_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(s.teacher_id, to_jsonb(t),
          coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.field_name) FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'teacher' AND o.entity_id = s.teacher_id AND o.period_id = ''), '[]'::jsonb)
          )::text, '' ORDER BY s.teacher_id)
          FROM cntxt.academic_load_teachers s LEFT JOIN cntxt.teachers t ON t.teacher_id = s.teacher_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(s.course_code, to_jsonb(t),
          coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.field_name) FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'course' AND o.entity_id = s.course_code AND o.period_id = ''), '[]'::jsonb)
          )::text, '' ORDER BY s.course_code)
          FROM cntxt.academic_load_courses s LEFT JOIN cntxt.courses t ON t.course_code = s.course_code
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(s.course_code, s.program, s.department, s.course_alias,
          to_jsonb(a))::text, '' ORDER BY s.course_code, s.program, s.department, s.course_alias)
          FROM cntxt.academic_load_course_aliases s LEFT JOIN cntxt.course_aliases a
            ON a.course_code = s.course_code AND a.program = s.program AND a.department = s.department
              AND a.course_alias = s.course_alias
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(s.period_id, s.group_id, to_jsonb(t),
          coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.field_name) FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'group' AND o.period_id = s.period_id AND o.entity_id = s.group_id), '[]'::jsonb)
          )::text, '' ORDER BY s.period_id, s.group_id)
          FROM cntxt.academic_load_groups s LEFT JOIN cntxt.academic_groups t
            ON t.period_id = s.period_id AND t.group_id = s.group_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(s.period_id, s.group_id, s.student_id, to_jsonb(t),
          coalesce((SELECT jsonb_agg(to_jsonb(o) ORDER BY o.field_name) FROM cntxt.academic_overrides o
            WHERE o.entity_type = 'enrollment' AND o.period_id = s.period_id
              AND o.entity_id = s.group_id AND o.related_id = s.student_id), '[]'::jsonb)
          )::text, '' ORDER BY s.period_id, s.group_id, s.student_id)
          FROM cntxt.academic_load_enrollments s LEFT JOIN cntxt.enrollments t
            ON t.period_id = s.period_id AND t.group_id = s.group_id AND t.student_id = s.student_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(p.enrollment_period_id, p.group_id,
          p.project_id, p.course_code, p.teacher_id, p.group_number)::text, '' ORDER BY p.project_id)
          FROM cntxt.classroom_projects p JOIN cntxt.academic_load_groups s
            ON s.period_id = p.enrollment_period_id AND s.group_id = p.group_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(jsonb_build_array(p.enrollment_period_id, p.group_id,
          p.project_id, p.course_code, p.teacher_id, p.group_number)::text, '' ORDER BY p.project_id)
          FROM cntxt.project_drafts p JOIN cntxt.academic_load_groups s
            ON s.period_id = p.enrollment_period_id AND s.group_id = p.group_id
          WHERE s.load_id = $1), ''),
        coalesce((SELECT string_agg(to_jsonb(p)::text, '' ORDER BY p.period_id)
          FROM cntxt.periods p WHERE EXISTS (
            SELECT 1 FROM cntxt.academic_load_groups s
            WHERE s.load_id = $1 AND s.period_id = p.period_id
          )), '')
      )) AS fingerprint
    `,
    [importId]
  );
  const counts = countsResult.rows[0];
  const fingerprint = fingerprintResult.rows[0]?.fingerprint;
  if (!counts || !fingerprint) throw new Error("No se pudo construir la vista previa de la carga.");
  const number = (value: string): number => Number(value);
  return {
    comparison: {
      students: {
        seen: number(counts.students_seen),
        created: number(counts.students_created),
        updated: number(counts.students_updated)
      },
      teachers: {
        seen: number(counts.teachers_seen),
        created: number(counts.teachers_created),
        updated: number(counts.teachers_updated)
      },
      courses: {
        seen: number(counts.courses_seen),
        created: number(counts.courses_created),
        updated: number(counts.courses_updated)
      },
      groups: {
        seen: number(counts.groups_seen),
        created: number(counts.groups_created),
        updated: number(counts.groups_updated)
      },
      enrollments: {
        seen: number(counts.enrollments_seen),
        created: number(counts.enrollments_created),
        updated: number(counts.enrollments_updated),
        cancelled: number(counts.cancelled_enrollments)
      },
      overrideDiscrepancies: number(counts.override_discrepancies),
      unreportedActiveEnrollments: number(counts.unreported_active_enrollments)
    },
    fingerprint
  };
};

const pageArgs = (limit: number, offset: number): void => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 250 || !Number.isInteger(offset) || offset < 0) {
    throw new ApplicationError("INVALID_PAGE", "La paginación no es válida.");
  }
};

const withImportTransaction = async <T>(
  env: BackendEnv,
  isolation: "READ COMMITTED" | "REPEATABLE READ" | "SERIALIZABLE",
  importId: string,
  operation: (client: Client) => Promise<T>,
  serializeCanonicalWrites = false
): Promise<T> =>
  withClient(env, async (client) => {
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
    try {
      // Lifecycle writes serialize per import; canonical writes add a second, consistently ordered global lock.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1 || $2, 0))", [
        IMPORT_LOCK_NAMESPACE,
        importId
      ]);
      if (serializeCanonicalWrites) {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [IMPORT_APPLY_LOCK]);
      }
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

const createAcademicImport = async (env: BackendEnv, fileSha256: string, uploadedBy: string): Promise<string> => {
  const importId = randomUUID();
  await withClient(env, async (client) => {
    await client.query(
      `
      INSERT INTO cntxt.academic_loads (load_id, file_sha256, uploaded_by, status, progress_phase)
      VALUES ($1, $2, $3, 'parsing', 'receiving')
    `,
      [importId, fileSha256, uploadedBy]
    );
  });
  return importId;
};

const updateAcademicImportProgress = async (
  env: BackendEnv,
  importId: string,
  phase: AcademicLoadProgressPhase,
  processedRows: number
): Promise<void> => {
  await withImportTransaction(env, "READ COMMITTED", importId, async (client) => {
    await client.query(
      `
      UPDATE cntxt.academic_loads
      SET progress_phase = $2, progress_rows = $3
      WHERE load_id = $1 AND status = 'parsing'
    `,
      [importId, phase, processedRows]
    );
  });
};

const stageAcademicImportPlan = async (env: BackendEnv, importId: string, plan: AcademicLoadPlan): Promise<void> =>
  withImportTransaction(env, "READ COMMITTED", importId, async (client) => {
    await copyPlan(client, importId, plan);
    await copyIssues(client, importId, plan.issues);
  });

const discoverAcademicImportConflicts = async (
  env: BackendEnv,
  importId: string
): Promise<AcademicLoadGroupConflict[]> => withClient(env, (client) => findReferencedGroupConflicts(client, importId));

const sameConflicts = (
  left: readonly AcademicLoadGroupConflict[],
  right: readonly AcademicLoadGroupConflict[]
): boolean =>
  left.length === right.length &&
  left.every(
    (conflict, index) =>
      conflict.periodId === right[index]?.periodId &&
      conflict.groupId === right[index]?.groupId &&
      conflict.sourceRows === right[index]?.sourceRows &&
      conflict.firstRowNumber === right[index]?.firstRowNumber
  );

const completeAcademicImportPreparation = async (
  env: BackendEnv,
  importId: string,
  plan: AcademicLoadPlan,
  conflicts: readonly AcademicLoadGroupConflict[],
  summarize: (comparison: AcademicLoadComparison) => AcademicLoadSummary
): Promise<AcademicLoadView> =>
  withImportTransaction(env, "REPEATABLE READ", importId, async (client) => {
    await getLoadWithClient(client, importId, true);
    const currentConflicts = await findReferencedGroupConflicts(client, importId);
    if (!sameConflicts(conflicts, currentConflicts)) {
      throw new ApplicationError(
        "IMPORT_PREVIEW_STALE",
        "Los datos cambiaron durante la preparación. Actualiza la vista previa e inténtalo nuevamente."
      );
    }
    await deleteRejectedGroups(client, importId, conflicts);
    await client.query("DELETE FROM cntxt.academic_load_issues WHERE load_id = $1", [importId]);
    await copyIssues(client, importId, plan.issues);
    const { comparison, fingerprint } = await compareLoad(client, importId);
    const summary = summarize(comparison);
    await client.query(
      `
      UPDATE cntxt.academic_loads
      SET status = $2, period_id = $3, source_rows = $4, accepted_rows = $5,
        rejected_rows = $6, warning_count = $7, preview_fingerprint = $8,
        summary = $9::jsonb, progress_phase = 'complete', progress_rows = $4,
        failure_reason = NULL
      WHERE load_id = $1
    `,
      [
        importId,
        plan.acceptedRows > 0 ? "ready" : "invalid",
        plan.periodId,
        plan.sourceRows,
        plan.acceptedRows,
        plan.rejectedRows,
        summary.warningCount,
        fingerprint,
        JSON.stringify(summary)
      ]
    );
    return viewFromRow(await getLoadWithClient(client, importId));
  });

const markAcademicImportFailed = async (
  env: BackendEnv,
  importId: string,
  reason: string,
  processedRows: number
): Promise<AcademicLoadView> => {
  await withImportTransaction(env, "READ COMMITTED", importId, async (client) => {
    await client.query(
      `
      UPDATE cntxt.academic_loads
      SET status = 'failed', progress_phase = 'failed', failure_reason = $2,
        source_rows = $3, progress_rows = $3
      WHERE load_id = $1
    `,
      [importId, reason.slice(0, 500), processedRows]
    );
  });
  return getAcademicImport(env, importId);
};

const recoverInterruptedAcademicImports = async (env: BackendEnv): Promise<number> =>
  withClient(env, async (client) => {
    const result = await client.query(
      `
      UPDATE cntxt.academic_loads
      SET status = 'failed',
        source_rows = GREATEST(source_rows, progress_rows),
        progress_rows = GREATEST(progress_rows, source_rows),
        progress_phase = 'failed',
        failure_reason = 'Import processing was interrupted by API shutdown.'
      WHERE status = 'parsing'
    `
    );
    return result.rowCount ?? 0;
  });

export const getAcademicImport = async (env: BackendEnv, importId: string): Promise<AcademicLoadView> =>
  withClient(env, async (client) => viewFromRow(await getLoadWithClient(client, importId)));

export const listAcademicImports = async (env: BackendEnv, limit = 50, offset = 0): Promise<AcademicLoadView[]> => {
  pageArgs(limit, offset);
  return withClient(env, async (client) => {
    const result = await client.query<LoadRow>(
      `${loadSelect} ORDER BY uploaded_at DESC, load_id DESC LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return result.rows.map(viewFromRow);
  });
};

const refreshAcademicImportPreview = async (
  env: BackendEnv,
  importId: string,
  summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
): Promise<AcademicLoadView> =>
  withImportTransaction(env, "REPEATABLE READ", importId, async (client) => {
    const load = await getLoadWithClient(client, importId, true);
    if (load.status !== "ready") {
      throw new ApplicationError(
        "IMPORT_NOT_READY",
        "Solo se puede actualizar la vista previa de una carga con filas aceptadas."
      );
    }
    if (!isAcademicLoadSummary(load.summary)) {
      throw new ApplicationError("IMPORT_NOT_READY", "La vista previa de esta carga no se puede actualizar.");
    }
    const { comparison, fingerprint } = await compareLoad(client, importId);
    const summary = summarize(load.summary, comparison);
    await client.query(
      `
      UPDATE cntxt.academic_loads SET preview_fingerprint = $2, summary = $3::jsonb
      WHERE load_id = $1
    `,
      [importId, fingerprint, JSON.stringify(summary)]
    );
    return viewFromRow(await getLoadWithClient(client, importId));
  });

const deleteAcademicImport = async (env: BackendEnv, importId: string, actorUserId: string): Promise<void> =>
  withImportTransaction(env, "READ COMMITTED", importId, async (client) => {
    const load = await getLoadWithClient(client, importId, true);
    if (load.status === "parsing") {
      throw new ApplicationError(
        "IMPORT_IN_PROGRESS",
        "No se puede eliminar una carga que todavía se está procesando."
      );
    }
    await client.query("DELETE FROM cntxt.academic_loads WHERE load_id = $1", [importId]);
    await client.query(
      `
        INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
        VALUES ($1, 'delete', 'academic_load', $2::jsonb, 'load_id', $3, NULL)
      `,
      [actorUserId, JSON.stringify({ loadId: importId }), importId]
    );
  });

export const listAcademicImportRows = async (
  env: BackendEnv,
  importId: string,
  kind: "errors" | "warnings" | "discrepancies",
  limit = 50,
  offset = 0
): Promise<{ total: number; rows: Array<Record<string, unknown>> }> => {
  pageArgs(limit, offset);
  return withClient(env, async (client) => {
    await getLoadWithClient(client, importId);
    if (kind !== "discrepancies") {
      const severity = kind === "errors" ? "error" : "warning";
      const result = await client.query<{
        total: string;
        issue_key: string;
        severity: string;
        scope: string;
        entity_type: string;
        entity_key: Record<string, unknown>;
        row_number: number | null;
        affected_rows: number;
        code: string;
        message: string;
        details: Record<string, unknown>;
      }>(
        `
        SELECT count(*) OVER()::text AS total, issue_key, severity, scope, entity_type,
          entity_key, row_number, affected_rows, code, message, details
        FROM cntxt.academic_load_issues
        WHERE load_id = $1 AND severity = $2
        ORDER BY row_number NULLS FIRST, issue_key
        LIMIT $3 OFFSET $4
      `,
        [importId, severity, limit, offset]
      );
      return {
        total: Number(result.rows[0]?.total ?? 0),
        rows: result.rows.map((row) => ({
          rowNumber: row.row_number,
          issues: [{ code: row.code, message: row.message }],
          severity: row.severity,
          scope: row.scope,
          entityType: row.entity_type,
          entityKey: row.entity_key,
          affectedRows: row.affected_rows,
          details: row.details
        }))
      };
    }
    const result = await client.query<{
      total: string;
      row_number: number;
      entity_type: string;
      entity_id: string;
      field: string;
      source_value: string;
      effective_value: string;
    }>(
      `
      WITH differences AS (
        SELECT s.first_row_number AS row_number, 'student'::text AS entity_type,
          s.student_id AS entity_id, o.field_name AS field,
          CASE o.field_name
            WHEN 'first_name' THEN s.student_first_name
            WHEN 'last_name' THEN s.student_last_name
            ELSE s.student_email_institutional
          END AS source_value,
          o.override_value AS effective_value
        FROM cntxt.academic_load_students s JOIN cntxt.academic_overrides o
          ON o.entity_type = 'student' AND o.entity_id = s.student_id AND o.period_id = ''
          AND o.related_id = '' AND o.field_name IN ('first_name', 'last_name', 'institutional_email')
        WHERE s.load_id = $1 AND
          ((o.field_name = 'first_name' AND s.student_first_name <> '' AND o.override_value IS DISTINCT FROM s.student_first_name)
          OR (o.field_name = 'last_name' AND s.student_last_name <> '' AND o.override_value IS DISTINCT FROM s.student_last_name)
          OR (o.field_name = 'institutional_email' AND s.student_email_institutional <> ''
            AND lower(btrim(o.override_value)) IS DISTINCT FROM lower(btrim(s.student_email_institutional))))
        UNION ALL
        SELECT s.first_row_number, 'teacher', s.teacher_id, o.field_name,
          CASE o.field_name WHEN 'first_name' THEN s.teacher_first_name
            WHEN 'last_name' THEN s.teacher_last_name ELSE s.teacher_email_institutional END,
          o.override_value
        FROM cntxt.academic_load_teachers s JOIN cntxt.academic_overrides o
          ON o.entity_type = 'teacher' AND o.entity_id = s.teacher_id AND o.period_id = '' AND o.related_id = ''
        WHERE s.load_id = $1 AND
          ((o.field_name = 'first_name' AND s.teacher_first_name <> '' AND o.override_value IS DISTINCT FROM s.teacher_first_name)
          OR (o.field_name = 'last_name' AND s.teacher_last_name <> '' AND o.override_value IS DISTINCT FROM s.teacher_last_name)
          OR (o.field_name = 'institutional_email' AND s.teacher_email_institutional <> ''
            AND lower(btrim(o.override_value)) IS DISTINCT FROM lower(btrim(s.teacher_email_institutional))))
        UNION ALL
        SELECT s.first_row_number, 'course', s.course_code, o.field_name,
          CASE o.field_name WHEN 'course_name' THEN s.course_name ELSE s.course_alias END, o.override_value
        FROM cntxt.academic_load_courses s JOIN cntxt.academic_overrides o
          ON o.entity_type = 'course' AND o.entity_id = s.course_code AND o.period_id = '' AND o.related_id = ''
        WHERE s.load_id = $1 AND
          ((o.field_name = 'course_name' AND o.override_value IS DISTINCT FROM s.course_name)
          OR (o.field_name = 'course_alias' AND s.course_alias <> '' AND o.override_value IS DISTINCT FROM s.course_alias))
        UNION ALL
        SELECT s.first_row_number, 'group', s.group_id, o.field_name,
          CASE o.field_name WHEN 'teacher_id' THEN coalesce(s.teacher_id, '')
            WHEN 'schedule' THEN s.schedule ELSE s.shift END, o.override_value
        FROM cntxt.academic_load_groups s JOIN cntxt.academic_overrides o
          ON o.entity_type = 'group' AND o.period_id = s.period_id AND o.entity_id = s.group_id
        WHERE s.load_id = $1 AND
          ((o.field_name = 'teacher_id' AND s.teacher_id IS NOT NULL AND o.override_value IS DISTINCT FROM s.teacher_id)
          OR (o.field_name = 'schedule' AND s.schedule <> '' AND o.override_value IS DISTINCT FROM s.schedule)
          OR (o.field_name = 'shift' AND s.shift <> '' AND o.override_value IS DISTINCT FROM s.shift))
        UNION ALL
        SELECT s.first_row_number, 'enrollment', s.group_id || '/' || s.student_id,
          'course_status', s.course_status, o.override_value
        FROM cntxt.academic_load_enrollments s JOIN cntxt.academic_overrides o
          ON o.entity_type = 'enrollment' AND o.period_id = s.period_id
          AND o.entity_id = s.group_id AND o.related_id = s.student_id AND o.field_name = 'course_status'
        WHERE s.load_id = $1 AND o.override_value IS DISTINCT FROM s.course_status
        UNION ALL
        SELECT s.first_row_number, 'teacher', s.teacher_id, 'account_name',
          concat_ws(' ', nullif(btrim(s.teacher_first_name), ''), nullif(btrim(s.teacher_last_name), '')),
          account.name
        FROM cntxt.academic_load_teachers s
        LEFT JOIN cntxt.teachers current ON current.teacher_id = s.teacher_id
        LEFT JOIN cntxt.academic_overrides email_override
          ON email_override.entity_type = 'teacher' AND email_override.entity_id = s.teacher_id
            AND email_override.field_name = 'institutional_email'
        JOIN cntxt."user" account
          ON lower(btrim(account.email)) = lower(btrim(s.teacher_email_institutional))
            OR lower(btrim(account.email)) = lower(btrim(coalesce(
              nullif(email_override.override_value, ''), current.teacher_email_institutional, ''
            )))
        WHERE s.load_id = $1
          AND (s.teacher_first_name <> '' OR s.teacher_last_name <> '')
          AND lower(regexp_replace(btrim(account.name), '\\s+', ' ', 'g'))
            IS DISTINCT FROM lower(regexp_replace(btrim(concat_ws(
              ' ', nullif(s.teacher_first_name, ''), nullif(s.teacher_last_name, '')
            )), '\\s+', ' ', 'g'))
        UNION ALL
        SELECT s.first_row_number, 'teacher', s.teacher_id, 'account_email',
          s.teacher_email_institutional, account.email
        FROM cntxt.academic_load_teachers s
        LEFT JOIN cntxt.teachers current ON current.teacher_id = s.teacher_id
        LEFT JOIN cntxt.academic_overrides email_override
          ON email_override.entity_type = 'teacher' AND email_override.entity_id = s.teacher_id
            AND email_override.field_name = 'institutional_email'
        JOIN cntxt."user" account
          ON lower(btrim(account.email)) = lower(btrim(s.teacher_email_institutional))
            OR lower(btrim(account.email)) = lower(btrim(coalesce(
              nullif(email_override.override_value, ''), current.teacher_email_institutional, ''
            )))
        WHERE s.load_id = $1 AND nullif(btrim(s.teacher_email_institutional), '') IS NOT NULL
          AND lower(btrim(account.email)) IS DISTINCT FROM lower(btrim(s.teacher_email_institutional))
        UNION ALL
        SELECT s.first_row_number, 'student', s.student_id, 'account_name',
          concat_ws(' ', nullif(btrim(s.student_first_name), ''), nullif(btrim(s.student_last_name), '')),
          account.name
        FROM cntxt.academic_load_students s
        LEFT JOIN cntxt.students current ON current.student_id = s.student_id
        LEFT JOIN cntxt.academic_overrides email_override
          ON email_override.entity_type = 'student' AND email_override.entity_id = s.student_id
            AND email_override.field_name = 'institutional_email'
        JOIN cntxt."user" account
          ON lower(btrim(account.email)) = lower(btrim(s.student_email_institutional))
            OR lower(btrim(account.email)) = lower(btrim(coalesce(
              nullif(email_override.override_value, ''), current.student_email_institutional, ''
            )))
        WHERE s.load_id = $1
          AND (s.student_first_name <> '' OR s.student_last_name <> '')
          AND lower(regexp_replace(btrim(account.name), '\\s+', ' ', 'g'))
            IS DISTINCT FROM lower(regexp_replace(btrim(concat_ws(
              ' ', nullif(s.student_first_name, ''), nullif(s.student_last_name, '')
            )), '\\s+', ' ', 'g'))
        UNION ALL
        SELECT s.first_row_number, 'student', s.student_id, 'account_email',
          s.student_email_institutional, account.email
        FROM cntxt.academic_load_students s
        LEFT JOIN cntxt.students current ON current.student_id = s.student_id
        LEFT JOIN cntxt.academic_overrides email_override
          ON email_override.entity_type = 'student' AND email_override.entity_id = s.student_id
            AND email_override.field_name = 'institutional_email'
        JOIN cntxt."user" account
          ON lower(btrim(account.email)) = lower(btrim(s.student_email_institutional))
            OR lower(btrim(account.email)) = lower(btrim(coalesce(
              nullif(email_override.override_value, ''), current.student_email_institutional, ''
            )))
        WHERE s.load_id = $1 AND nullif(btrim(s.student_email_institutional), '') IS NOT NULL
          AND lower(btrim(account.email)) IS DISTINCT FROM lower(btrim(s.student_email_institutional))
      )
      SELECT count(*) OVER()::text AS total, row_number, entity_type, entity_id,
        field, source_value, effective_value
      FROM differences ORDER BY row_number, entity_type, entity_id, field
      LIMIT $2 OFFSET $3
    `,
      [importId, limit, offset]
    );
    return {
      total: Number(result.rows[0]?.total ?? 0),
      rows: result.rows.map((row) => ({
        rowNumber: Number(row.row_number),
        entityType: row.entity_type,
        entityId: row.entity_id,
        field: row.field,
        sourceValue: row.source_value,
        effectiveValue: row.effective_value
      }))
    };
  });
};

const applyLoad = async (
  client: Client,
  importId: string,
  actorUserId: string,
  summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
): Promise<{
  written: { courses: number; teachers: number; groups: number; students: number; enrollments: number };
}> => {
  const load = await getLoadWithClient(client, importId, true);
  if (load.status !== "ready") {
    throw new ApplicationError("IMPORT_NOT_READY", "La importación tiene errores o ya fue aplicada.");
  }
  if (load.accepted_rows === 0) {
    throw new ApplicationError("IMPORT_NO_ACCEPTED_ROWS", "La importación no contiene filas aceptadas para aplicar.");
  }
  const expiry = await client.query<{ expired: boolean }>(
    "SELECT expires_at <= now() AS expired FROM cntxt.academic_loads WHERE load_id = $1",
    [importId]
  );
  if (expiry.rows[0]?.expired) {
    throw new ApplicationError("IMPORT_PREVIEW_EXPIRED", "La vista previa expiró. Carga el archivo nuevamente.");
  }
  const { comparison, fingerprint } = await compareLoad(client, importId);
  if (!load.preview_fingerprint || load.preview_fingerprint !== fingerprint) {
    throw new ApplicationError(
      "IMPORT_PREVIEW_STALE",
      "Los datos cambiaron desde la vista previa. Actualízala antes de confirmar."
    );
  }
  if (!isAcademicLoadSummary(load.summary)) {
    throw new ApplicationError("IMPORT_NOT_READY", "La vista previa de esta carga no se puede aplicar.");
  }
  const summary = summarize(load.summary, comparison);

  await client.query(
    `
    INSERT INTO cntxt.periods (period_id)
    SELECT DISTINCT period_id FROM cntxt.academic_load_groups WHERE load_id = $1
    ON CONFLICT DO NOTHING
  `,
    [importId]
  );
  const students = await client.query(
    `
    INSERT INTO cntxt.students (
      student_id, student_code, student_first_name, student_last_name, student_email_institutional
    )
    SELECT student_id, student_code, student_first_name, student_last_name, student_email_institutional
    FROM cntxt.academic_load_students WHERE load_id = $1
    ON CONFLICT (student_id) DO UPDATE SET
      student_code = coalesce(NULLIF(EXCLUDED.student_code, ''), cntxt.students.student_code),
      student_first_name = coalesce(NULLIF(EXCLUDED.student_first_name, ''), cntxt.students.student_first_name),
      student_last_name = coalesce(NULLIF(EXCLUDED.student_last_name, ''), cntxt.students.student_last_name),
      student_email_institutional = coalesce(NULLIF(EXCLUDED.student_email_institutional, ''), cntxt.students.student_email_institutional),
      updated_at = now()
    WHERE (NULLIF(EXCLUDED.student_code, '') IS NOT NULL AND cntxt.students.student_code IS DISTINCT FROM EXCLUDED.student_code)
      OR (NULLIF(EXCLUDED.student_first_name, '') IS NOT NULL AND cntxt.students.student_first_name IS DISTINCT FROM EXCLUDED.student_first_name)
      OR (NULLIF(EXCLUDED.student_last_name, '') IS NOT NULL AND cntxt.students.student_last_name IS DISTINCT FROM EXCLUDED.student_last_name)
      OR (NULLIF(EXCLUDED.student_email_institutional, '') IS NOT NULL AND cntxt.students.student_email_institutional IS DISTINCT FROM EXCLUDED.student_email_institutional)
  `,
    [importId]
  );
  const teachers = await client.query(
    `
    INSERT INTO cntxt.teachers (
      teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name, active
    )
    SELECT teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name, true
    FROM cntxt.academic_load_teachers WHERE load_id = $1
    ON CONFLICT (teacher_id) DO UPDATE SET
      teacher_email_institutional = coalesce(NULLIF(EXCLUDED.teacher_email_institutional, ''), cntxt.teachers.teacher_email_institutional),
      teacher_first_name = coalesce(NULLIF(EXCLUDED.teacher_first_name, ''), cntxt.teachers.teacher_first_name),
      teacher_last_name = coalesce(NULLIF(EXCLUDED.teacher_last_name, ''), cntxt.teachers.teacher_last_name),
      active = true, updated_at = now()
    WHERE (NULLIF(EXCLUDED.teacher_email_institutional, '') IS NOT NULL AND cntxt.teachers.teacher_email_institutional IS DISTINCT FROM EXCLUDED.teacher_email_institutional)
      OR (NULLIF(EXCLUDED.teacher_first_name, '') IS NOT NULL AND cntxt.teachers.teacher_first_name IS DISTINCT FROM EXCLUDED.teacher_first_name)
      OR (NULLIF(EXCLUDED.teacher_last_name, '') IS NOT NULL AND cntxt.teachers.teacher_last_name IS DISTINCT FROM EXCLUDED.teacher_last_name)
      OR cntxt.teachers.active IS DISTINCT FROM true
  `,
    [importId]
  );
  const courses = await client.query(
    `
    INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias, active)
    SELECT course_code, internal_code, course_name, course_alias, true
    FROM cntxt.academic_load_courses WHERE load_id = $1
    ON CONFLICT (course_code) DO UPDATE SET
      internal_code = coalesce(NULLIF(EXCLUDED.internal_code, ''), cntxt.courses.internal_code),
      course_name = EXCLUDED.course_name,
      course_alias = coalesce(NULLIF(EXCLUDED.course_alias, ''), cntxt.courses.course_alias),
      active = true, updated_at = now()
    WHERE cntxt.courses.course_name IS DISTINCT FROM EXCLUDED.course_name
      OR (NULLIF(EXCLUDED.internal_code, '') IS NOT NULL AND cntxt.courses.internal_code IS DISTINCT FROM EXCLUDED.internal_code)
      OR (NULLIF(EXCLUDED.course_alias, '') IS NOT NULL AND cntxt.courses.course_alias IS DISTINCT FROM EXCLUDED.course_alias)
      OR cntxt.courses.active IS DISTINCT FROM true
  `,
    [importId]
  );
  await client.query(
    `
    INSERT INTO cntxt.course_aliases (course_code, program, department, course_alias)
    SELECT course_code, program, department, course_alias
    FROM cntxt.academic_load_course_aliases WHERE load_id = $1
    ON CONFLICT DO NOTHING
  `,
    [importId]
  );
  const groups = await client.query(
    `
    INSERT INTO cntxt.academic_groups (
      period_id, group_id, course_code, teacher_id, group_number,
      teacher_email_institutional_snapshot, teacher_first_name_snapshot,
      teacher_last_name_snapshot, schedule, shift, active
    )
    SELECT period_id, group_id, course_code, teacher_id, group_number,
      teacher_email_institutional_snapshot, teacher_first_name_snapshot,
      teacher_last_name_snapshot, schedule, shift, true
    FROM cntxt.academic_load_groups WHERE load_id = $1
    ON CONFLICT (period_id, group_id) DO UPDATE SET
      course_code = EXCLUDED.course_code,
      teacher_id = CASE WHEN EXISTS (
        SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'teacher_id'
      ) THEN cntxt.academic_groups.teacher_id ELSE coalesce(EXCLUDED.teacher_id, cntxt.academic_groups.teacher_id) END,
      group_number = EXCLUDED.group_number,
      teacher_email_institutional_snapshot = coalesce(NULLIF(EXCLUDED.teacher_email_institutional_snapshot, ''), cntxt.academic_groups.teacher_email_institutional_snapshot),
      teacher_first_name_snapshot = coalesce(NULLIF(EXCLUDED.teacher_first_name_snapshot, ''), cntxt.academic_groups.teacher_first_name_snapshot),
      teacher_last_name_snapshot = coalesce(NULLIF(EXCLUDED.teacher_last_name_snapshot, ''), cntxt.academic_groups.teacher_last_name_snapshot),
      schedule = CASE WHEN EXISTS (
        SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'schedule'
      ) THEN cntxt.academic_groups.schedule ELSE coalesce(NULLIF(EXCLUDED.schedule, ''), cntxt.academic_groups.schedule) END,
      shift = CASE WHEN EXISTS (
        SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'shift'
      ) THEN cntxt.academic_groups.shift ELSE coalesce(NULLIF(EXCLUDED.shift, ''), cntxt.academic_groups.shift) END,
      active = true, updated_at = now()
    WHERE cntxt.academic_groups.course_code IS DISTINCT FROM EXCLUDED.course_code
      OR cntxt.academic_groups.group_number IS DISTINCT FROM EXCLUDED.group_number
      OR (NULLIF(EXCLUDED.teacher_id, '') IS NOT NULL AND cntxt.academic_groups.teacher_id IS DISTINCT FROM EXCLUDED.teacher_id
        AND NOT EXISTS (SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'teacher_id'))
      OR (NULLIF(EXCLUDED.schedule, '') IS NOT NULL AND cntxt.academic_groups.schedule IS DISTINCT FROM EXCLUDED.schedule
        AND NOT EXISTS (SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'schedule'))
      OR (NULLIF(EXCLUDED.shift, '') IS NOT NULL AND cntxt.academic_groups.shift IS DISTINCT FROM EXCLUDED.shift
        AND NOT EXISTS (SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
          AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'shift'))
      OR (NULLIF(EXCLUDED.teacher_email_institutional_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_email_institutional_snapshot IS DISTINCT FROM EXCLUDED.teacher_email_institutional_snapshot)
      OR (NULLIF(EXCLUDED.teacher_first_name_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_first_name_snapshot IS DISTINCT FROM EXCLUDED.teacher_first_name_snapshot)
      OR (NULLIF(EXCLUDED.teacher_last_name_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_last_name_snapshot IS DISTINCT FROM EXCLUDED.teacher_last_name_snapshot)
      OR cntxt.academic_groups.active IS DISTINCT FROM true
  `,
    [importId]
  );
  const enrollments = await client.query(
    `
    INSERT INTO cntxt.enrollments (period_id, group_id, student_id, course_status, active)
    SELECT period_id, group_id, student_id, course_status, course_status = 'matriculada'
    FROM cntxt.academic_load_enrollments WHERE load_id = $1
    ON CONFLICT (period_id, group_id, student_id) DO UPDATE SET
      course_status = EXCLUDED.course_status, active = EXCLUDED.active, updated_at = now()
    WHERE cntxt.enrollments.course_status IS DISTINCT FROM EXCLUDED.course_status
      OR cntxt.enrollments.active IS DISTINCT FROM EXCLUDED.active
  `,
    [importId]
  );
  await client.query(
    `
    INSERT INTO cntxt.academic_admin_audit
      (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
    VALUES ($1, 'apply', 'academic_load', $2::jsonb, 'file_sha256', $3, $4)
  `,
    [actorUserId, JSON.stringify({ loadId: importId, periods: summary.periods }), load.load_id, JSON.stringify(summary)]
  );
  await client.query(
    `
    UPDATE cntxt.academic_loads
    SET status = 'applied', applied_at = now(), expires_at = now() + interval '365 days',
      summary = $2::jsonb, progress_phase = 'complete'
    WHERE load_id = $1
  `,
    [importId, JSON.stringify(summary)]
  );
  return {
    written: {
      courses: courses.rowCount ?? 0,
      teachers: teachers.rowCount ?? 0,
      groups: groups.rowCount ?? 0,
      students: students.rowCount ?? 0,
      enrollments: enrollments.rowCount ?? 0
    }
  };
};

const applyAcademicImport = async (
  env: BackendEnv,
  importId: string,
  actorUserId: string,
  summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
): Promise<{
  import: AcademicLoadView;
  written: { courses: number; teachers: number; groups: number; students: number; enrollments: number };
}> =>
  withImportTransaction(
    env,
    "SERIALIZABLE",
    importId,
    async (client) => {
      const { written } = await applyLoad(client, importId, actorUserId, summarize);
      const load = await getLoadWithClient(client, importId);
      return { import: viewFromRow(load), written };
    },
    true
  );

const getAcademicImportApplicationState = async (
  env: BackendEnv,
  importId: string
): Promise<{ status: AcademicLoadStatus; acceptedRows: number; expired: boolean }> =>
  withClient(env, async (client) => {
    const result = await client.query<{
      status: AcademicLoadStatus;
      accepted_rows: number;
      expired: boolean;
    }>(
      `
      SELECT status, accepted_rows, expires_at <= now() AS expired
      FROM cntxt.academic_loads WHERE load_id = $1
    `,
      [importId]
    );
    const row = result.rows[0];
    if (!row) throw new ApplicationError("IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
    return { status: row.status, acceptedRows: Number(row.accepted_rows), expired: row.expired };
  });

export class PostgresAcademicImportRepository implements AcademicImportRepository {
  constructor(private readonly env: BackendEnv) {}

  recoverInterrupted(): Promise<number> {
    return recoverInterruptedAcademicImports(this.env);
  }

  create(fileSha256: string, uploadedBy: string): Promise<string> {
    if (!/^[0-9a-f]{64}$/.test(fileSha256)) {
      throw new ApplicationError("INVALID_FILE_HASH", "No se pudo verificar el archivo recibido.");
    }
    return createAcademicImport(this.env, fileSha256, uploadedBy);
  }

  updateProgress(importId: string, phase: AcademicLoadProgressPhase, processedRows: number): Promise<void> {
    return updateAcademicImportProgress(this.env, importId, phase, processedRows);
  }

  stagePlan(importId: string, plan: AcademicLoadPlan): Promise<void> {
    return stageAcademicImportPlan(this.env, importId, plan);
  }

  discoverConflicts(importId: string): Promise<AcademicLoadGroupConflict[]> {
    return discoverAcademicImportConflicts(this.env, importId);
  }

  completePreparation(
    importId: string,
    plan: AcademicLoadPlan,
    conflicts: readonly AcademicLoadGroupConflict[],
    summarize: (comparison: AcademicLoadComparison) => AcademicLoadSummary
  ): Promise<AcademicLoadView> {
    return completeAcademicImportPreparation(this.env, importId, plan, conflicts, summarize);
  }

  markFailed(importId: string, reason: string, processedRows: number): Promise<AcademicLoadView> {
    return markAcademicImportFailed(this.env, importId, reason, processedRows);
  }

  get(importId: string): Promise<AcademicLoadView> {
    return getAcademicImport(this.env, importId);
  }

  list(limit = 50, offset = 0): Promise<AcademicLoadView[]> {
    return listAcademicImports(this.env, limit, offset);
  }

  refreshPreview(
    importId: string,
    summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
  ): Promise<AcademicLoadView> {
    return refreshAcademicImportPreview(this.env, importId, summarize);
  }

  delete(importId: string, actorUserId: string): Promise<void> {
    return deleteAcademicImport(this.env, importId, actorUserId);
  }

  rows(importId: string, kind: AcademicImportRowKind, limit = 50, offset = 0): Promise<AcademicImportRows> {
    return listAcademicImportRows(this.env, importId, kind, limit, offset);
  }

  applicationState(importId: string): Promise<{ status: AcademicLoadStatus; acceptedRows: number; expired: boolean }> {
    return getAcademicImportApplicationState(this.env, importId);
  }

  apply(
    importId: string,
    actorUserId: string,
    summarize: (current: AcademicLoadSummary, comparison: AcademicLoadComparison) => AcademicLoadSummary
  ): Promise<AcademicImportApplyResult> {
    return applyAcademicImport(this.env, importId, actorUserId, summarize);
  }
}
