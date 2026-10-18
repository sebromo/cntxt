import type { Client, QueryResultRow } from "pg";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { from as copyFrom } from "pg-copy-streams";
import { performance } from "node:perf_hooks";
import type { BackendEnv } from "./env";
import { HttpError } from "./errors";
import { withClient } from "./db/postgres";

export type InstitutionalCsvRecord = Record<string, string>;
export type AcademicImportPhase =
  | "validation"
  | "staging_insert"
  | "cross_row_validation"
  | "summary_counts"
  | "preview_snapshot"
  | "preview_counts"
  | "difference_calculation"
  | "preview_assembly"
  | "preview_total"
  | "preview_persist";
export type AcademicImportPhaseObserver = (phase: AcademicImportPhase, durationMs: number) => void;

export interface AcademicImportSummary {
  period: string | null;
  sourceRows: number;
  validRows: number;
  errorRows: number;
  duplicateEnrollments: number;
  students: number;
  groups: number;
  enrollments: number;
  newEnrollments: number;
  changedEnrollments: number;
  unchangedEnrollments: number;
  cancelledEnrollments: number;
  newGroups: number;
  changedGroups: number;
  teacherAssignmentConflicts: number;
  overrideDiscrepancies: number;
  unreportedActiveEnrollments: number;
}

export interface AcademicImportView {
  importId: string;
  period: string | null;
  status: "parsing" | "ready" | "invalid" | "applied" | "failed";
  uploadedAt: string;
  appliedAt: string | null;
  sourceRows: number;
  errorRows: number;
  progressRows: number;
  progressPhase: string | null;
  summary: AcademicImportSummary | Record<string, unknown>;
  failureReason: string | null;
}

export type AcademicImportProgressPhase =
  | "staging"
  | "cross_row_validation"
  | "summary_counts"
  | "preview"
  | "complete"
  | "failed";

export interface AcademicImportCallbacks {
  onCreated?: (importId: string) => void;
  onProgress?: (phase: AcademicImportProgressPhase, processedRows: number) => void;
}

interface StagedRow {
  rowNumber: number;
  periodId: string;
  studentId: string;
  studentFirstName: string;
  studentLastName: string;
  studentEmail: string;
  internalCode: string;
  courseCode: string;
  courseName: string;
  courseAlias: string;
  groupId: string;
  groupNumber: string;
  shift: string;
  schedule: string;
  courseStatus: string;
  teacherId: string;
  teacherFirstName: string;
  teacherLastName: string;
  teacherEmail: string;
  errors: Array<{ code: string; message: string }>;
}

const MAX_IMPORT_ROWS = 250_000;
const INSERT_BATCH_SIZE = 2_500;
const sourceHeaders = {
  period: "Periodo",
  studentId: "Identificacion",
  studentFirstName: "NombresDeEstudiante",
  studentLastName: "ApellidosDeEstudiante",
  studentEmail: "EmailInstitucional",
  internalCode: "CodigoInterno",
  courseName: "Asignatura",
  courseAlias: "AsignaturaSinonimo",
  groupNumber: "Grupo",
  shift: "Jornada",
  courseStatus: "EstadoDeAsignatura",
  schedule: "Horario",
  teacherId: "IdentificacionDocente",
  teacherFirstName: "NombresDeDocente",
  teacherLastName: "ApellidosDeDocente",
  teacherEmail: "EmailInstitucionalDocente"
} as const;

const field = (record: InstitutionalCsvRecord, header: string): string => record[header]?.trim() ?? "";
const normalizeLabel = (value: string): string => value.trim().toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const normalizeEmail = (value: string): string => value.trim().toLowerCase();

const mapRow = (record: InstitutionalCsvRecord, rowNumber: number): StagedRow => {
  const periodId = field(record, sourceHeaders.period);
  const studentId = field(record, sourceHeaders.studentId);
  const internalCode = field(record, sourceHeaders.internalCode);
  const courseName = field(record, sourceHeaders.courseName);
  const courseAlias = field(record, sourceHeaders.courseAlias);
  const groupNumber = field(record, sourceHeaders.groupNumber);
  const aliasSeparator = courseAlias.indexOf(" - ");
  const aliasCode = aliasSeparator < 0 ? "" : courseAlias.slice(0, aliasSeparator).trim();
  const courseCode = aliasCode || internalCode;
  const statusLabel = normalizeLabel(field(record, sourceHeaders.courseStatus));
  const errors: StagedRow["errors"] = [];
  if (!periodId) errors.push({ code: "PERIOD_REQUIRED", message: "Periodo es obligatorio." });
  if (!studentId) errors.push({ code: "STUDENT_ID_REQUIRED", message: "Identificacion es obligatoria." });
  if (!courseCode) errors.push({ code: "COURSE_CODE_REQUIRED", message: "Se requiere AsignaturaSinonimo o CodigoInterno." });
  if (!courseName) errors.push({ code: "COURSE_NAME_REQUIRED", message: "Asignatura es obligatoria." });
  if (!groupNumber) errors.push({ code: "GROUP_NUMBER_REQUIRED", message: "Grupo es obligatorio." });
  if (statusLabel !== "matriculada" && statusLabel !== "cancelada") {
    errors.push({ code: "COURSE_STATUS_UNKNOWN", message: "EstadoDeAsignatura debe ser matriculada o cancelada." });
  }
  if (field(record, sourceHeaders.teacherId) && !field(record, sourceHeaders.teacherEmail)) {
    errors.push({
      code: "TEACHER_INSTITUTIONAL_EMAIL_REQUIRED",
      message: "EmailInstitucionalDocente es obligatorio para autorizar al docente."
    });
  }
  return {
    rowNumber,
    periodId,
    studentId,
    studentFirstName: field(record, sourceHeaders.studentFirstName),
    studentLastName: field(record, sourceHeaders.studentLastName),
    studentEmail: normalizeEmail(field(record, sourceHeaders.studentEmail)),
    internalCode,
    courseCode,
    courseName,
    courseAlias,
    groupId: courseCode && groupNumber ? `${courseCode}-${groupNumber}` : "",
    groupNumber,
    shift: field(record, sourceHeaders.shift),
    schedule: field(record, sourceHeaders.schedule),
    courseStatus: statusLabel,
    teacherId: field(record, sourceHeaders.teacherId),
    teacherFirstName: field(record, sourceHeaders.teacherFirstName),
    teacherLastName: field(record, sourceHeaders.teacherLastName),
    teacherEmail: normalizeEmail(field(record, sourceHeaders.teacherEmail)),
    errors
  };
};

const insertStagedRows = async (client: Client, importId: string, rows: StagedRow[]): Promise<void> => {
  if (rows.length === 0) return;
  const columns = [
    "import_id", "row_number", "period_id", "student_id", "student_first_name", "student_last_name",
    "student_email_institutional", "internal_code", "course_code", "course_name", "course_alias", "group_id", "group_number", "shift",
    "schedule", "course_status", "teacher_id", "teacher_first_name", "teacher_last_name",
    "teacher_email_institutional", "row_errors"
  ];
  const csvField = (value: string | number | null): string => value === null
    ? "\\N"
    : `"${String(value).replaceAll('"', '""')}"`;
  const csvRows = rows.map((row) => [
    importId, row.rowNumber, row.periodId || null, row.studentId || null,
    row.studentFirstName, row.studentLastName, row.studentEmail, row.internalCode || null,
    row.courseCode || null, row.courseName || null, row.courseAlias, row.groupId || null,
    row.groupNumber || null, row.shift, row.schedule, row.courseStatus || null,
    row.teacherId || null, row.teacherFirstName, row.teacherLastName, row.teacherEmail,
    JSON.stringify(row.errors)
  ].map(csvField).join(",") + "\n");
  await pipeline(
    Readable.from(csvRows),
    client.query(copyFrom(`COPY cntxt.academic_import_rows (${columns.join(", ")}) FROM STDIN WITH (FORMAT csv, NULL '\\N')`))
  );
};

const markCrossRowErrors = async (client: Client, importId: string): Promise<void> => {
  await client.query(`
    WITH conflicting_enrollments AS (
      SELECT period_id, group_id, student_id
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
      GROUP BY period_id, group_id, student_id
      HAVING count(DISTINCT course_status) > 1
        OR count(DISTINCT NULLIF(student_first_name, '')) > 1
        OR count(DISTINCT NULLIF(student_last_name, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'ENROLLMENT_CONFLICT',
      'message', 'Hay filas contradictorias para la misma matrícula.'
    ))
    FROM conflicting_enrollments AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND (target.period_id, target.group_id, target.student_id) =
          (conflict.period_id, conflict.group_id, conflict.student_id)
  `, [importId]);

  await client.query(`
    WITH conflicting_emails AS (
      SELECT teacher_email_institutional
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
        AND NULLIF(teacher_email_institutional, '') IS NOT NULL
      GROUP BY teacher_email_institutional
      HAVING count(DISTINCT teacher_id) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'TEACHER_INSTITUTIONAL_EMAIL_CONFLICT',
      'message', 'EmailInstitucionalDocente corresponde a más de una identificación docente; no se puede autorizar el acceso.'
    ))
    FROM conflicting_emails AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND target.teacher_email_institutional = conflict.teacher_email_institutional
  `, [importId]);

  await client.query(`
    WITH conflicting_groups AS (
      SELECT period_id, group_id
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
      GROUP BY period_id, group_id
      HAVING count(DISTINCT NULLIF(teacher_id, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'TEACHER_ASSIGNMENT_CONFLICT',
      'message', 'El grupo tiene más de una identificación de docente en el archivo.'
    ))
    FROM conflicting_groups AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND (target.period_id, target.group_id) = (conflict.period_id, conflict.group_id)
  `, [importId]);

  await client.query(`
    WITH conflicting_teachers AS (
      SELECT teacher_id
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb AND NULLIF(teacher_id, '') IS NOT NULL
      GROUP BY teacher_id
      HAVING count(DISTINCT NULLIF(teacher_first_name, '')) > 1
        OR count(DISTINCT NULLIF(teacher_last_name, '')) > 1
        OR count(DISTINCT NULLIF(teacher_email_institutional, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'TEACHER_DATA_CONFLICT',
      'message', 'Los datos de una misma identificación docente son contradictorios.'
    ))
    FROM conflicting_teachers AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND target.teacher_id = conflict.teacher_id
  `, [importId]);

  await client.query(`
    WITH conflicting_students AS (
      SELECT student_id
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
      GROUP BY student_id
      HAVING count(DISTINCT NULLIF(student_first_name, '')) > 1
        OR count(DISTINCT NULLIF(student_last_name, '')) > 1
        OR count(DISTINCT NULLIF(student_email_institutional, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'STUDENT_DATA_CONFLICT',
      'message', 'Los datos de una misma identificación de estudiante son contradictorios.'
    ))
    FROM conflicting_students AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND target.student_id = conflict.student_id
  `, [importId]);

  await client.query(`
    WITH conflicting_groups AS (
      SELECT period_id, group_id
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
      GROUP BY period_id, group_id
      HAVING count(DISTINCT course_code) > 1
        OR count(DISTINCT group_number) > 1
        OR count(DISTINCT NULLIF(course_name, '')) > 1
        OR count(DISTINCT NULLIF(internal_code, '')) > 1
        OR count(DISTINCT NULLIF(shift, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'GROUP_DATA_CONFLICT',
      'message', format(
        'El grupo %s del período %s tiene datos contradictorios en las filas %s; revise asignatura, número y jornada. Se conserva el primer Horario no vacío del CSV.',
        conflict.group_id, conflict.period_id,
        (SELECT string_agg(affected.row_number::text, ', ' ORDER BY affected.row_number)
         FROM cntxt.academic_import_rows affected
         WHERE affected.import_id = $1
           AND affected.period_id = conflict.period_id
           AND affected.group_id = conflict.group_id)
      )
    ))
    FROM conflicting_groups AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND (target.period_id, target.group_id) = (conflict.period_id, conflict.group_id)
  `, [importId]);

  await client.query(`
    WITH conflicting_courses AS (
      SELECT course_code
      FROM cntxt.academic_import_rows
      WHERE import_id = $1 AND row_errors = '[]'::jsonb
      GROUP BY course_code
      HAVING count(DISTINCT NULLIF(course_name, '')) > 1
        OR count(DISTINCT NULLIF(internal_code, '')) > 1
    )
    UPDATE cntxt.academic_import_rows AS target
    SET row_errors = target.row_errors || jsonb_build_array(jsonb_build_object(
      'code', 'COURSE_DATA_CONFLICT',
      'message', 'Hay datos contradictorios para el mismo código de asignatura.'
    ))
    FROM conflicting_courses AS conflict
    WHERE target.import_id = $1 AND target.row_errors = '[]'::jsonb
      AND target.course_code = conflict.course_code
  `, [importId]);
};

const previewQueries = async (
  client: Client,
  importId: string,
  periodId: string | null,
  observePhase?: AcademicImportPhaseObserver
): Promise<{ summary: AcademicImportSummary; fingerprint: string }> => {
  const snapshotStartedAt = observePhase ? performance.now() : 0;
  await client.query(`
    CREATE TEMP TABLE cntxt_import_source_enrollments ON COMMIT DROP AS
    SELECT DISTINCT ON (period_id, group_id, student_id)
      row_number, period_id, group_id, student_id, student_first_name, student_last_name,
      student_email_institutional, course_status, course_code, course_name, course_alias,
      group_number, shift, schedule, teacher_id, teacher_first_name, teacher_last_name,
      teacher_email_institutional
    FROM cntxt.academic_import_rows
    WHERE import_id = $1 AND row_errors = '[]'::jsonb
    ORDER BY period_id, group_id, student_id, row_number
  `, [importId]);
  await client.query(`
    CREATE UNIQUE INDEX ON cntxt_import_source_enrollments (period_id, group_id, student_id)
  `);
  await client.query("CREATE INDEX ON cntxt_import_source_enrollments (row_number)");
  await client.query(`
    CREATE TEMP TABLE cntxt_import_source_groups ON COMMIT DROP AS
    SELECT period_id, group_id, min(course_code) AS course_code, min(group_number) AS group_number,
      min(course_name) AS course_name, min(course_alias) AS course_alias,
      min(internal_code) AS internal_code, min(shift) AS shift,
      (array_agg(NULLIF(schedule, '') ORDER BY row_number)
        FILTER (WHERE NULLIF(schedule, '') IS NOT NULL))[1] AS schedule,
      CASE WHEN count(DISTINCT NULLIF(teacher_id, '')) > 1 THEN NULL ELSE max(NULLIF(teacher_id, '')) END AS teacher_id
    FROM cntxt.academic_import_rows
    WHERE import_id = $1 AND row_errors = '[]'::jsonb
    GROUP BY period_id, group_id
  `, [importId]);
  await client.query(`
    CREATE UNIQUE INDEX ON cntxt_import_source_groups (period_id, group_id)
  `);
  await client.query("ANALYZE cntxt_import_source_enrollments");
  await client.query("ANALYZE cntxt_import_source_groups");
  if (observePhase) observePhase("preview_snapshot", performance.now() - snapshotStartedAt);

  const statsStartedAt = observePhase ? performance.now() : 0;
  const stats = await client.query<{
    source_rows: string;
    valid_rows: string;
    error_rows: string;
    students: string;
    groups: string;
    enrollments: string;
    duplicate_enrollments: string;
    teacher_assignment_conflicts: string;
  }>(`
    SELECT
      count(*)::text AS source_rows,
      count(*) FILTER (WHERE row_errors = '[]'::jsonb)::text AS valid_rows,
      count(*) FILTER (WHERE row_errors <> '[]'::jsonb)::text AS error_rows,
      count(DISTINCT student_id) FILTER (WHERE row_errors = '[]'::jsonb)::text AS students,
      count(DISTINCT (period_id, group_id)) FILTER (WHERE row_errors = '[]'::jsonb)::text AS groups,
      count(DISTINCT (period_id, group_id, student_id)) FILTER (WHERE row_errors = '[]'::jsonb)::text AS enrollments,
      (count(*) FILTER (WHERE row_errors = '[]'::jsonb) -
        count(DISTINCT (period_id, group_id, student_id)) FILTER (WHERE row_errors = '[]'::jsonb))::text AS duplicate_enrollments,
      count(DISTINCT (period_id, group_id)) FILTER (
        WHERE row_errors @> '[{"code":"TEACHER_ASSIGNMENT_CONFLICT"}]'::jsonb
      )::text AS teacher_assignment_conflicts
    FROM cntxt.academic_import_rows
    WHERE import_id = $1
  `, [importId]);
  if (observePhase) observePhase("preview_counts", performance.now() - statsStartedAt);
  const stat = stats.rows[0];
  if (!stat) throw new Error("No fue posible calcular el resumen del archivo.");

  const comparisonStartedAt = observePhase ? performance.now() : 0;
  const comparison = await client.query<{
    new_enrollments: string;
    changed_enrollments: string;
    unchanged_enrollments: string;
    cancelled_enrollments: string;
    new_groups: string;
    changed_groups: string;
    override_discrepancies: string;
    unreported_active_enrollments: string;
    fingerprint: string;
  }>(`
    WITH compared AS (
      SELECT r.*, e.student_id AS existing_student_id, e.course_status AS existing_course_status,
        eo.override_value AS enrollment_override,
        s.student_first_name AS existing_first_name, s.student_last_name AS existing_last_name,
        s.student_email_institutional AS existing_student_email,
        so_first.override_value AS student_first_override, so_last.override_value AS student_last_override
      FROM cntxt_import_source_enrollments r
      LEFT JOIN cntxt.enrollments e ON e.period_id = r.period_id AND e.group_id = r.group_id AND e.student_id = r.student_id
      LEFT JOIN cntxt.students s ON s.student_id = r.student_id
      LEFT JOIN cntxt.academic_overrides eo ON eo.entity_type = 'enrollment' AND eo.period_id = r.period_id
        AND eo.entity_id = r.group_id AND eo.related_id = r.student_id AND eo.field_name = 'course_status'
      LEFT JOIN cntxt.academic_overrides so_first ON so_first.entity_type = 'student' AND so_first.entity_id = r.student_id
        AND so_first.field_name = 'first_name'
      LEFT JOIN cntxt.academic_overrides so_last ON so_last.entity_type = 'student' AND so_last.entity_id = r.student_id
        AND so_last.field_name = 'last_name'
    ), group_comparison AS (
      SELECT source.*, g.group_id AS existing_group_id,
        c.course_code AS existing_course_code, c.course_name AS existing_course_name,
        co_name.override_value AS course_name_override,
        g.group_number AS existing_group_number, g.schedule AS existing_schedule, g.shift AS existing_shift,
        go_schedule.override_value AS schedule_override, go_shift.override_value AS shift_override,
        g.teacher_id AS existing_teacher_id, go_teacher.override_value AS teacher_override
      FROM cntxt_import_source_groups source
      LEFT JOIN cntxt.academic_groups g ON g.period_id = source.period_id AND g.group_id = source.group_id
      LEFT JOIN cntxt.courses c ON c.course_code = source.course_code
      LEFT JOIN cntxt.academic_overrides co_name ON co_name.entity_type = 'course' AND co_name.entity_id = source.course_code
        AND co_name.field_name = 'course_name'
      LEFT JOIN cntxt.academic_overrides go_schedule ON go_schedule.entity_type = 'group'
        AND go_schedule.period_id = source.period_id AND go_schedule.entity_id = source.group_id AND go_schedule.field_name = 'schedule'
      LEFT JOIN cntxt.academic_overrides go_shift ON go_shift.entity_type = 'group'
        AND go_shift.period_id = source.period_id AND go_shift.entity_id = source.group_id AND go_shift.field_name = 'shift'
      LEFT JOIN cntxt.academic_overrides go_teacher ON go_teacher.entity_type = 'group'
        AND go_teacher.period_id = source.period_id AND go_teacher.entity_id = source.group_id AND go_teacher.field_name = 'teacher_id'
    ), enrollment_counts AS (
      SELECT
        count(*) FILTER (WHERE existing_student_id IS NULL)::text AS new_enrollments,
        count(*) FILTER (WHERE existing_student_id IS NOT NULL AND (
          coalesce(enrollment_override, existing_course_status) IS DISTINCT FROM course_status OR
          (student_first_name <> '' AND student_first_override IS NULL AND student_first_name IS DISTINCT FROM existing_first_name) OR
          (student_last_name <> '' AND student_last_override IS NULL AND student_last_name IS DISTINCT FROM existing_last_name)
          OR (student_email_institutional <> '' AND student_email_institutional IS DISTINCT FROM existing_student_email)
        ))::text AS changed_enrollments,
        count(*) FILTER (WHERE existing_student_id IS NOT NULL AND NOT (
          coalesce(enrollment_override, existing_course_status) IS DISTINCT FROM course_status OR
          (student_first_name <> '' AND student_first_override IS NULL AND student_first_name IS DISTINCT FROM existing_first_name) OR
          (student_last_name <> '' AND student_last_override IS NULL AND student_last_name IS DISTINCT FROM existing_last_name)
          OR (student_email_institutional <> '' AND student_email_institutional IS DISTINCT FROM existing_student_email)
        ))::text AS unchanged_enrollments,
        count(*) FILTER (WHERE course_status = 'cancelada')::text AS cancelled_enrollments
      FROM compared
    ), group_counts AS (
      SELECT
        count(*) FILTER (WHERE existing_group_id IS NULL)::text AS new_groups,
        count(*) FILTER (WHERE existing_group_id IS NOT NULL AND (
          existing_course_code IS DISTINCT FROM course_code OR
          existing_group_number IS DISTINCT FROM group_number OR
          (course_name_override IS NULL AND course_name IS DISTINCT FROM existing_course_name) OR
          (schedule_override IS NULL AND schedule <> '' AND schedule IS DISTINCT FROM existing_schedule) OR
          (shift_override IS NULL AND shift <> '' AND shift IS DISTINCT FROM existing_shift) OR
          (teacher_override IS NULL AND coalesce(existing_teacher_id, '') IS DISTINCT FROM coalesce(teacher_id, ''))
        ))::text AS changed_groups
      FROM group_comparison
    ), discrepancy_count AS (
      SELECT count(*)::text AS total FROM (
        SELECT DISTINCT 'teacher' AS kind, r.teacher_id AS entity_id, 'institutional_email' AS field_name
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'teacher' AND o.entity_id = r.teacher_id AND o.field_name = 'institutional_email'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb AND r.teacher_id <> ''
          AND o.override_value IS DISTINCT FROM r.teacher_email_institutional
        UNION
        SELECT DISTINCT 'teacher', r.teacher_id, o.field_name
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'teacher' AND o.entity_id = r.teacher_id AND o.field_name IN ('first_name', 'last_name')
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          AND o.override_value IS DISTINCT FROM CASE o.field_name
            WHEN 'first_name' THEN r.teacher_first_name ELSE r.teacher_last_name END
        UNION
        SELECT DISTINCT 'student', r.student_id, 'first_name'
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'student' AND o.entity_id = r.student_id AND o.field_name = 'first_name'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb AND r.student_first_name <> ''
          AND o.override_value IS DISTINCT FROM r.student_first_name
        UNION
        SELECT DISTINCT 'student', r.student_id, 'last_name'
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'student' AND o.entity_id = r.student_id AND o.field_name = 'last_name'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb AND r.student_last_name <> ''
          AND o.override_value IS DISTINCT FROM r.student_last_name
        UNION
        SELECT DISTINCT 'course', r.course_code, 'course_name'
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'course' AND o.entity_id = r.course_code AND o.field_name = 'course_name'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          AND o.override_value IS DISTINCT FROM r.course_name
        UNION
        SELECT DISTINCT 'course', r.course_code, 'course_alias'
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'course' AND o.entity_id = r.course_code AND o.field_name = 'course_alias'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          AND o.override_value IS DISTINCT FROM r.course_alias
        UNION
        SELECT DISTINCT 'group', r.group_id, o.field_name
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'group' AND o.period_id = r.period_id AND o.entity_id = r.group_id
          AND o.field_name IN ('teacher_id', 'schedule', 'shift')
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          AND o.override_value IS DISTINCT FROM CASE o.field_name
            WHEN 'teacher_id' THEN coalesce(r.teacher_id, '')
            WHEN 'schedule' THEN r.schedule ELSE r.shift END
        UNION
        SELECT DISTINCT 'enrollment', r.group_id || ':' || r.student_id, 'course_status'
        FROM cntxt.academic_import_rows r JOIN cntxt.academic_overrides o
          ON o.entity_type = 'enrollment' AND o.period_id = r.period_id AND o.entity_id = r.group_id
          AND o.related_id = r.student_id AND o.field_name = 'course_status'
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          AND o.override_value IS DISTINCT FROM r.course_status
      ) discrepancies
    ), unreported AS (
      SELECT count(*)::text AS total
      FROM cntxt.enrollments e
      LEFT JOIN cntxt.academic_overrides eo ON eo.entity_type = 'enrollment' AND eo.period_id = e.period_id
        AND eo.entity_id = e.group_id AND eo.related_id = e.student_id AND eo.field_name = 'course_status'
      WHERE e.period_id = $2
        AND coalesce(nullif(eo.override_value, ''), nullif(e.course_status, ''),
          CASE WHEN e.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
        AND NOT EXISTS (
          SELECT 1 FROM cntxt_import_source_enrollments r
          WHERE r.period_id = e.period_id AND r.group_id = e.group_id AND r.student_id = e.student_id
        )
    ), current_fingerprint AS (
      SELECT md5(
        coalesce(string_agg(md5(jsonb_build_array(
          r.row_number, r.period_id, r.group_id, r.student_id,
          e.course_status, e.active, s.student_first_name, s.student_last_name, s.student_email_institutional,
          eo.override_value, so_first.override_value, so_last.override_value,
          g.course_code, g.group_number, g.teacher_id, g.schedule, g.shift,
          c.course_name, co_name.override_value, go_teacher.override_value,
          go_schedule.override_value, go_shift.override_value
        )::text), '' ORDER BY r.row_number), '') || ':' || (SELECT total FROM unreported)
      ) AS value
      FROM cntxt_import_source_enrollments r
      LEFT JOIN cntxt.enrollments e ON e.period_id = r.period_id AND e.group_id = r.group_id AND e.student_id = r.student_id
      LEFT JOIN cntxt.students s ON s.student_id = r.student_id
      LEFT JOIN cntxt.academic_groups g ON g.period_id = r.period_id AND g.group_id = r.group_id
      LEFT JOIN cntxt.courses c ON c.course_code = r.course_code
      LEFT JOIN cntxt.academic_overrides eo ON eo.entity_type = 'enrollment' AND eo.period_id = r.period_id
        AND eo.entity_id = r.group_id AND eo.related_id = r.student_id AND eo.field_name = 'course_status'
      LEFT JOIN cntxt.academic_overrides so_first ON so_first.entity_type = 'student' AND so_first.entity_id = r.student_id
        AND so_first.field_name = 'first_name'
      LEFT JOIN cntxt.academic_overrides so_last ON so_last.entity_type = 'student' AND so_last.entity_id = r.student_id
        AND so_last.field_name = 'last_name'
      LEFT JOIN cntxt.academic_overrides co_name ON co_name.entity_type = 'course' AND co_name.entity_id = r.course_code
        AND co_name.field_name = 'course_name'
      LEFT JOIN cntxt.academic_overrides go_teacher ON go_teacher.entity_type = 'group'
        AND go_teacher.period_id = r.period_id AND go_teacher.entity_id = r.group_id AND go_teacher.field_name = 'teacher_id'
      LEFT JOIN cntxt.academic_overrides go_schedule ON go_schedule.entity_type = 'group'
        AND go_schedule.period_id = r.period_id AND go_schedule.entity_id = r.group_id AND go_schedule.field_name = 'schedule'
      LEFT JOIN cntxt.academic_overrides go_shift ON go_shift.entity_type = 'group'
        AND go_shift.period_id = r.period_id AND go_shift.entity_id = r.group_id AND go_shift.field_name = 'shift'
      CROSS JOIN unreported
    )
    SELECT enrollment_counts.*, group_counts.*, discrepancy_count.total AS override_discrepancies,
      unreported.total AS unreported_active_enrollments, current_fingerprint.value AS fingerprint
    FROM enrollment_counts CROSS JOIN group_counts CROSS JOIN discrepancy_count
      CROSS JOIN unreported CROSS JOIN current_fingerprint
  `, [importId, periodId]);
  if (observePhase) observePhase("difference_calculation", performance.now() - comparisonStartedAt);
  const row = comparison.rows[0];
  if (!row) throw new Error("No fue posible comparar el archivo con PostgreSQL.");
  const number = (value: string): number => Number.parseInt(value, 10) || 0;
  const assemblyStartedAt = observePhase ? performance.now() : 0;
  const summary: AcademicImportSummary = {
    period: periodId,
    sourceRows: number(stat.source_rows),
    validRows: number(stat.valid_rows),
    errorRows: number(stat.error_rows),
    duplicateEnrollments: number(stat.duplicate_enrollments),
    students: number(stat.students),
    groups: number(stat.groups),
    enrollments: number(stat.enrollments),
    newEnrollments: number(row.new_enrollments),
    changedEnrollments: number(row.changed_enrollments),
    unchangedEnrollments: number(row.unchanged_enrollments),
    cancelledEnrollments: number(row.cancelled_enrollments),
    newGroups: number(row.new_groups),
    changedGroups: number(row.changed_groups),
    teacherAssignmentConflicts: number(stat.teacher_assignment_conflicts),
    overrideDiscrepancies: number(row.override_discrepancies),
    unreportedActiveEnrollments: number(row.unreported_active_enrollments)
  };
  if (observePhase) observePhase("preview_assembly", performance.now() - assemblyStartedAt);
  return { summary, fingerprint: row.fingerprint };
};

const importView = (row: QueryResultRow): AcademicImportView => ({
  importId: row.import_id,
  period: row.period_id,
  status: row.status,
  uploadedAt: row.uploaded_at.toISOString(),
  appliedAt: row.applied_at?.toISOString() ?? null,
  sourceRows: row.source_rows,
  errorRows: row.error_rows,
  progressRows: row.progress_rows ?? row.source_rows,
  progressPhase: row.progress_phase ?? null,
  summary: row.summary,
  failureReason: row.failure_reason
});

const updateImportProgress = async (
  env: BackendEnv,
  importId: string,
  phase: AcademicImportProgressPhase,
  processedRows: number,
  callbacks?: AcademicImportCallbacks
): Promise<void> => {
  await withClient(env, async (client) => {
    await client.query(`
      INSERT INTO cntxt.academic_import_progress (import_id, phase, processed_rows)
      VALUES ($1, $2, $3)
      ON CONFLICT (import_id) DO UPDATE
      SET phase = EXCLUDED.phase, processed_rows = EXCLUDED.processed_rows, updated_at = now()
    `, [importId, phase, processedRows]);
  });
  callbacks?.onProgress?.(phase, processedRows);
};

export const prepareAcademicImport = async (
  env: BackendEnv,
  rows: AsyncIterable<InstitutionalCsvRecord>,
  uploadedBy: string,
  fileSha256: string,
  observePhase?: AcademicImportPhaseObserver,
  callbacks?: AcademicImportCallbacks
): Promise<AcademicImportView> => {
  const importId = crypto.randomUUID();
  await withClient(env, async (client) => {
    await client.query(`
      DELETE FROM cntxt.academic_imports
      WHERE expires_at <= now()
    `);
    await client.query(`
      INSERT INTO cntxt.academic_imports (import_id, file_sha256, status, uploaded_by)
      VALUES ($1, $2, 'parsing', $3)
    `, [importId, fileSha256, uploadedBy]);
    await client.query(`
      INSERT INTO cntxt.academic_import_progress (import_id, phase, processed_rows)
      VALUES ($1, 'staging', 0)
    `, [importId]);
  });
  callbacks?.onCreated?.(importId);

  let stagedCount = 0;
  let validationDurationMs = 0;
  let stagingInsertDurationMs = 0;
  try {
    await withClient(env, async (client) => {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      try {
        let batch: StagedRow[] = [];
        let firstPeriod: string | null = null;
        for await (const record of rows) {
          stagedCount += 1;
          if (stagedCount > MAX_IMPORT_ROWS) {
            throw new Error(`El archivo supera el límite de ${MAX_IMPORT_ROWS} filas.`);
          }
          const validationStartedAt = observePhase ? performance.now() : 0;
          const staged = mapRow(record, stagedCount + 1);
          if (firstPeriod === null) firstPeriod = staged.periodId || null;
          else if (staged.periodId && firstPeriod !== staged.periodId) {
            staged.errors.push({ code: "MIXED_PERIODS", message: "El archivo contiene más de un período académico." });
          }
          if (observePhase) validationDurationMs += performance.now() - validationStartedAt;
          batch.push(staged);
          if (batch.length >= INSERT_BATCH_SIZE) {
            const insertStartedAt = observePhase ? performance.now() : 0;
            await insertStagedRows(client, importId, batch);
            if (observePhase) stagingInsertDurationMs += performance.now() - insertStartedAt;
            batch = [];
            await updateImportProgress(env, importId, "staging", stagedCount, callbacks);
          }
        }
        if (batch.length > 0) {
          const insertStartedAt = observePhase ? performance.now() : 0;
          await insertStagedRows(client, importId, batch);
          if (observePhase) stagingInsertDurationMs += performance.now() - insertStartedAt;
          await updateImportProgress(env, importId, "staging", stagedCount, callbacks);
        }
        observePhase?.("validation", validationDurationMs);
        observePhase?.("staging_insert", stagingInsertDurationMs);
        if (stagedCount === 0) throw new Error("El archivo no contiene filas académicas.");
        await client.query("ANALYZE cntxt.academic_import_rows");
        await updateImportProgress(env, importId, "cross_row_validation", stagedCount, callbacks);
        const crossRowStartedAt = observePhase ? performance.now() : 0;
        await markCrossRowErrors(client, importId);
        if (observePhase) observePhase("cross_row_validation", performance.now() - crossRowStartedAt);
        await updateImportProgress(env, importId, "summary_counts", stagedCount, callbacks);
        const summaryStartedAt = observePhase ? performance.now() : 0;
        const totals = await client.query<{ source_rows: string; valid_rows: string; error_rows: string }>(`
          SELECT count(*)::text AS source_rows,
            count(*) FILTER (WHERE row_errors = '[]'::jsonb)::text AS valid_rows,
            count(*) FILTER (WHERE row_errors <> '[]'::jsonb)::text AS error_rows
          FROM cntxt.academic_import_rows WHERE import_id = $1
        `, [importId]);
        const total = totals.rows[0];
        if (!total) throw new Error("No fue posible validar las filas del archivo.");
        const periodResult = await client.query<{ period_id: string | null }>(`
          SELECT min(period_id) AS period_id
          FROM cntxt.academic_import_rows WHERE import_id = $1
        `, [importId]);
        const periodId = periodResult.rows[0]?.period_id ?? null;
        if (observePhase) observePhase("summary_counts", performance.now() - summaryStartedAt);
        await updateImportProgress(env, importId, "preview", stagedCount, callbacks);
        const previewStartedAt = observePhase ? performance.now() : 0;
        const { summary, fingerprint } = await previewQueries(client, importId, periodId, observePhase);
        if (observePhase) observePhase("preview_total", performance.now() - previewStartedAt);
        const status = Number.parseInt(total.error_rows, 10) > 0 ? "invalid" : "ready";
        const persistStartedAt = observePhase ? performance.now() : 0;
        await client.query(`
          UPDATE cntxt.academic_imports
          SET period_id = $2, source_rows = $3, valid_rows = $4, error_rows = $5,
            status = $6, preview_fingerprint = $7, summary = $8::jsonb,
            expires_at = now() + interval '24 hours'
          WHERE import_id = $1
        `, [importId, periodId, total.source_rows, total.valid_rows, total.error_rows,
          status, fingerprint, JSON.stringify(summary)]);
        await client.query("COMMIT");
        if (observePhase) observePhase("preview_persist", performance.now() - persistStartedAt);
        await updateImportProgress(env, importId, "complete", stagedCount, callbacks);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "No fue posible validar el archivo.";
    await withClient(env, async (client) => {
      await client.query(`
        UPDATE cntxt.academic_imports
        SET status = 'failed', source_rows = $2, error_rows = 1,
          summary = jsonb_build_object('errors', jsonb_build_array(jsonb_build_object('message', $3::text))),
          failure_reason = $3::text, expires_at = now() + interval '24 hours'
        WHERE import_id = $1
      `, [importId, stagedCount, reason.slice(0, 500)]);
    });
    await updateImportProgress(env, importId, "failed", stagedCount, callbacks);
  }

  return withClient(env, async (client) => {
    const result = await client.query(`
      SELECT imports.*, progress.phase AS progress_phase, progress.processed_rows AS progress_rows
      FROM cntxt.academic_imports imports
      LEFT JOIN cntxt.academic_import_progress progress USING (import_id)
      WHERE imports.import_id = $1
    `,
      [importId]
    );
    const row = result.rows[0];
    if (!row) throw new Error("No fue posible recuperar la importación creada.");
    return importView(row);
  });
};

export const refreshAcademicImportPreview = async (env: BackendEnv, importId: string): Promise<AcademicImportView> =>
  withClient(env, async (client) => {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    try {
      const result = await client.query<{ status: string; period_id: string | null; expired: boolean }>(
        "SELECT status, period_id, expires_at <= now() AS expired FROM cntxt.academic_imports WHERE import_id = $1 FOR UPDATE",
        [importId]
      );
      const batch = result.rows[0];
      if (!batch) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
      if (batch.expired) throw new HttpError(409, "IMPORT_PREVIEW_EXPIRED", "La vista previa expiró. Carga el archivo nuevamente.");
      if (batch.status !== "ready") throw new HttpError(409, "IMPORT_NOT_READY", "La importación no está lista para vista previa.");
      const { summary, fingerprint } = await previewQueries(client, importId, batch.period_id);
      await client.query(`
        UPDATE cntxt.academic_imports SET preview_fingerprint = $2, summary = $3::jsonb,
          expires_at = now() + interval '24 hours'
        WHERE import_id = $1
      `, [importId, fingerprint, JSON.stringify(summary)]);
      const refreshed = await client.query("SELECT * FROM cntxt.academic_imports WHERE import_id = $1", [importId]);
      await client.query("COMMIT");
      return importView(refreshed.rows[0]);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const getAcademicImport = async (env: BackendEnv, importId: string): Promise<AcademicImportView> =>
  withClient(env, async (client) => {
    const result = await client.query(`
      SELECT imports.*, progress.phase AS progress_phase, progress.processed_rows AS progress_rows
      FROM cntxt.academic_imports imports
      LEFT JOIN cntxt.academic_import_progress progress USING (import_id)
      WHERE imports.import_id = $1 AND imports.expires_at > now()
    `,
      [importId]
    );
    if (!result.rows[0]) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
    return importView(result.rows[0]);
  });

export const listAcademicImports = async (env: BackendEnv, limit = 50, offset = 0): Promise<AcademicImportView[]> =>
  withClient(env, async (client) => {
    const result = await client.query(`
      SELECT imports.*, progress.phase AS progress_phase, progress.processed_rows AS progress_rows
      FROM cntxt.academic_imports imports
      LEFT JOIN cntxt.academic_import_progress progress USING (import_id)
      WHERE imports.expires_at > now()
      ORDER BY imports.uploaded_at DESC, imports.import_id DESC
      LIMIT $1 OFFSET $2
    `, [Math.min(Math.max(limit, 1), 100), Math.max(offset, 0)]);
    return result.rows.map(importView);
  });

export const deleteAcademicImport = async (env: BackendEnv, importId: string, actorUserId: string): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const result = await client.query<{
        status: string;
        period_id: string | null;
        source_rows: number;
        uploaded_at: Date;
      }>(`
        SELECT status, period_id, source_rows, uploaded_at
        FROM cntxt.academic_imports
        WHERE import_id = $1
        FOR UPDATE
      `, [importId]);
      const batch = result.rows[0];
      if (!batch) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
      if (batch.status === "parsing" && Date.now() - batch.uploaded_at.getTime() < 5 * 60 * 1000) {
        throw new HttpError(409, "IMPORT_IN_PROGRESS", "No se puede eliminar una importación que aún se está procesando.");
      }

      await client.query("DELETE FROM cntxt.academic_imports WHERE import_id = $1", [importId]);
      await client.query(`
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value)
        VALUES ($1, 'delete', 'academic_import', $2::jsonb, $3)
      `, [actorUserId, JSON.stringify({ importId }), JSON.stringify({
        status: batch.status,
        period: batch.period_id,
        sourceRows: batch.source_rows
      })]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const listAcademicImportRows = async (
  env: BackendEnv,
  importId: string,
  kind: "errors" | "discrepancies",
  limit = 50,
  offset = 0
): Promise<{ total: number; rows: Array<Record<string, unknown>> }> =>
  withClient(env, async (client) => {
    const existence = await client.query<{ expired: boolean }>(
      "SELECT expires_at <= now() AS expired FROM cntxt.academic_imports WHERE import_id = $1",
      [importId]
    );
    if (!existence.rows[0]) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
    if (existence.rows[0].expired) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
    const boundedLimit = Math.min(Math.max(limit, 1), 100);
    const boundedOffset = Math.max(offset, 0);
    if (kind === "errors") {
      const result = await client.query(`
        SELECT count(*) OVER()::integer AS total, row_number AS "rowNumber", row_errors AS errors
        FROM cntxt.academic_import_rows
        WHERE import_id = $1 AND row_errors <> '[]'::jsonb
        ORDER BY row_number LIMIT $2 OFFSET $3
      `, [importId, boundedLimit, boundedOffset]);
      return { total: result.rows[0]?.total ?? 0, rows: result.rows };
    }
    const result = await client.query(`
      WITH discrepancies AS (
        SELECT DISTINCT r.row_number, r.student_id, r.teacher_id, r.group_id, r.course_code,
          o.entity_type, o.entity_id, o.period_id, o.related_id, o.field_name, o.override_value,
          CASE
            WHEN o.entity_type = 'teacher' AND o.field_name = 'institutional_email' THEN r.teacher_email_institutional
            WHEN o.entity_type = 'teacher' AND o.field_name = 'first_name' THEN r.teacher_first_name
            WHEN o.entity_type = 'teacher' AND o.field_name = 'last_name' THEN r.teacher_last_name
            WHEN o.entity_type = 'student' AND o.field_name = 'first_name' THEN r.student_first_name
            WHEN o.entity_type = 'student' AND o.field_name = 'last_name' THEN r.student_last_name
            WHEN o.entity_type = 'course' AND o.field_name = 'course_name' THEN r.course_name
            WHEN o.entity_type = 'course' AND o.field_name = 'course_alias' THEN r.course_alias
            WHEN o.entity_type = 'group' AND o.field_name = 'schedule' THEN r.schedule
            WHEN o.entity_type = 'group' AND o.field_name = 'shift' THEN r.shift
            WHEN o.entity_type = 'group' AND o.field_name = 'teacher_id' THEN r.teacher_id
            WHEN o.entity_type = 'enrollment' THEN r.course_status
            ELSE ''
          END AS source_value
        FROM cntxt.academic_import_rows r
        JOIN cntxt.academic_overrides o ON (
          (o.entity_type = 'teacher' AND o.entity_id = r.teacher_id AND o.field_name IN ('institutional_email', 'first_name', 'last_name')) OR
          (o.entity_type = 'student' AND o.entity_id = r.student_id AND o.field_name IN ('first_name', 'last_name')) OR
          (o.entity_type = 'course' AND o.entity_id = r.course_code AND o.field_name IN ('course_name', 'course_alias')) OR
          (o.entity_type = 'group' AND o.period_id = r.period_id AND o.entity_id = r.group_id AND o.field_name IN ('teacher_id', 'schedule', 'shift')) OR
          (o.entity_type = 'enrollment' AND o.period_id = r.period_id AND o.entity_id = r.group_id
            AND o.related_id = r.student_id AND o.field_name = 'course_status')
        )
        WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
      )
      SELECT count(*) OVER()::integer AS total, row_number AS "rowNumber", entity_type AS "entityType",
        entity_id AS "entityId", period_id AS period, related_id AS "relatedId", field_name AS field,
        source_value AS "sourceValue", override_value AS "effectiveValue"
      FROM discrepancies
      WHERE override_value IS DISTINCT FROM source_value
      ORDER BY row_number, entity_type, field_name
      LIMIT $2 OFFSET $3
    `, [importId, boundedLimit, boundedOffset]);
    return { total: result.rows[0]?.total ?? 0, rows: result.rows };
  });

export const applyAcademicImport = async (
  env: BackendEnv,
  importId: string,
  actorUserId: string
): Promise<{ import: AcademicImportView; written: { courses: number; teachers: number; groups: number; students: number; enrollments: number } }> =>
  withClient(env, async (client) => {
    await client.query("BEGIN ISOLATION LEVEL SERIALIZABLE");
    try {
      const batchResult = await client.query<{
        status: string;
        period_id: string | null;
        preview_fingerprint: string | null;
        error_rows: number;
      }>(`
        SELECT status, period_id, preview_fingerprint, error_rows
        FROM cntxt.academic_imports WHERE import_id = $1 FOR UPDATE
      `, [importId]);
      const batch = batchResult.rows[0];
      if (!batch) throw new HttpError(404, "IMPORT_NOT_FOUND", "La importación no existe o ya expiró.");
      if (batch.status !== "ready") throw new HttpError(409, "IMPORT_NOT_READY", "La importación tiene errores o ya fue aplicada.");
      if (batch.error_rows > 0) throw new HttpError(422, "IMPORT_HAS_ERRORS", "Corrige los errores antes de aplicar la importación.");
      const expiry = await client.query<{ expired: boolean }>(
        "SELECT expires_at <= now() AS expired FROM cntxt.academic_imports WHERE import_id = $1",
        [importId]
      );
      if (expiry.rows[0]?.expired) throw new HttpError(409, "IMPORT_PREVIEW_EXPIRED", "La vista previa expiró. Carga el archivo nuevamente.");

      const { summary, fingerprint } = await previewQueries(client, importId, batch.period_id);
      if (!batch.preview_fingerprint || batch.preview_fingerprint !== fingerprint) {
        throw new HttpError(409, "IMPORT_PREVIEW_STALE", "Los datos cambiaron desde la vista previa. Actualízala antes de confirmar.");
      }
      if (!batch.period_id) throw new HttpError(422, "IMPORT_PERIOD_REQUIRED", "No se encontró un período válido en el archivo.");

      await client.query(
        "INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO NOTHING",
        [batch.period_id]
      );

      const courses = await client.query(`
        WITH source AS (
          SELECT course_code, min(NULLIF(internal_code, '')) AS internal_code,
            min(course_name) AS course_name,
            CASE WHEN count(DISTINCT NULLIF(course_alias, '')) > 1 THEN NULL
              ELSE max(NULLIF(course_alias, '')) END AS course_alias
          FROM cntxt.academic_import_rows
          WHERE import_id = $1 AND row_errors = '[]'::jsonb
          GROUP BY course_code
        )
        INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias, active)
        SELECT course_code, coalesce(internal_code, ''), course_name, coalesce(course_alias, ''), true FROM source
        ON CONFLICT (course_code) DO UPDATE SET
          internal_code = coalesce(NULLIF(EXCLUDED.internal_code, ''), cntxt.courses.internal_code),
          course_name = EXCLUDED.course_name,
          course_alias = coalesce(NULLIF(EXCLUDED.course_alias, ''), cntxt.courses.course_alias),
          active = true, updated_at = now()
        WHERE (NULLIF(EXCLUDED.internal_code, '') IS NOT NULL AND cntxt.courses.internal_code IS DISTINCT FROM EXCLUDED.internal_code)
          OR cntxt.courses.course_name IS DISTINCT FROM EXCLUDED.course_name
          OR (NULLIF(EXCLUDED.course_alias, '') IS NOT NULL AND cntxt.courses.course_alias IS DISTINCT FROM EXCLUDED.course_alias)
          OR cntxt.courses.active IS DISTINCT FROM true
      `, [importId]);

      const teachers = await client.query(`
        WITH source AS (
          SELECT teacher_id,
            CASE WHEN count(DISTINCT NULLIF(teacher_first_name, '')) > 1 THEN NULL
              ELSE max(NULLIF(teacher_first_name, '')) END AS first_name,
            CASE WHEN count(DISTINCT NULLIF(teacher_last_name, '')) > 1 THEN NULL
              ELSE max(NULLIF(teacher_last_name, '')) END AS last_name,
            CASE WHEN count(DISTINCT NULLIF(teacher_email_institutional, '')) > 1 THEN NULL
              ELSE max(NULLIF(teacher_email_institutional, '')) END AS institutional_email
          FROM cntxt.academic_import_rows
          WHERE import_id = $1 AND row_errors = '[]'::jsonb AND teacher_id IS NOT NULL AND teacher_id <> ''
          GROUP BY teacher_id
        )
        INSERT INTO cntxt.teachers (
          teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name, active
        )
        SELECT teacher_id, coalesce(institutional_email, ''), coalesce(first_name, ''), coalesce(last_name, ''), true FROM source
        ON CONFLICT (teacher_id) DO UPDATE SET
          teacher_email_institutional = coalesce(NULLIF(EXCLUDED.teacher_email_institutional, ''), cntxt.teachers.teacher_email_institutional),
          teacher_first_name = coalesce(NULLIF(EXCLUDED.teacher_first_name, ''), cntxt.teachers.teacher_first_name),
          teacher_last_name = coalesce(NULLIF(EXCLUDED.teacher_last_name, ''), cntxt.teachers.teacher_last_name),
          active = true, updated_at = now()
        WHERE (NULLIF(EXCLUDED.teacher_email_institutional, '') IS NOT NULL AND cntxt.teachers.teacher_email_institutional IS DISTINCT FROM EXCLUDED.teacher_email_institutional)
          OR (NULLIF(EXCLUDED.teacher_first_name, '') IS NOT NULL AND cntxt.teachers.teacher_first_name IS DISTINCT FROM EXCLUDED.teacher_first_name)
          OR (NULLIF(EXCLUDED.teacher_last_name, '') IS NOT NULL AND cntxt.teachers.teacher_last_name IS DISTINCT FROM EXCLUDED.teacher_last_name)
          OR cntxt.teachers.active IS DISTINCT FROM true
      `, [importId]);

      const groups = await client.query(`
        WITH source AS (
          SELECT r.period_id, r.group_id, min(r.course_code) AS course_code,
            max(r.group_number) AS group_number,
            CASE WHEN count(DISTINCT NULLIF(r.teacher_id, '')) > 1 THEN NULL
              ELSE max(NULLIF(r.teacher_id, '')) END AS teacher_id,
            CASE WHEN count(DISTINCT NULLIF(r.teacher_email_institutional, '')) > 1 THEN ''
              ELSE coalesce(max(NULLIF(r.teacher_email_institutional, '')), '') END AS teacher_email,
            CASE WHEN count(DISTINCT NULLIF(r.teacher_first_name, '')) > 1 THEN ''
              ELSE coalesce(max(NULLIF(r.teacher_first_name, '')), '') END AS teacher_first_name,
            CASE WHEN count(DISTINCT NULLIF(r.teacher_last_name, '')) > 1 THEN ''
              ELSE coalesce(max(NULLIF(r.teacher_last_name, '')), '') END AS teacher_last_name,
            coalesce((array_agg(NULLIF(r.schedule, '') ORDER BY r.row_number)
              FILTER (WHERE NULLIF(r.schedule, '') IS NOT NULL))[1], '') AS schedule,
            CASE WHEN count(DISTINCT NULLIF(r.shift, '')) > 1 THEN ''
              ELSE coalesce(max(NULLIF(r.shift, '')), '') END AS shift
          FROM cntxt.academic_import_rows r
          WHERE r.import_id = $1 AND r.row_errors = '[]'::jsonb
          GROUP BY r.period_id, r.group_id
        )
        INSERT INTO cntxt.academic_groups (
          period_id, group_id, course_code, teacher_id, group_number,
          teacher_email_institutional_snapshot, teacher_first_name_snapshot,
          teacher_last_name_snapshot, schedule, shift, active
        )
        SELECT period_id, group_id, course_code, teacher_id, group_number,
          teacher_email, teacher_first_name, teacher_last_name, schedule, shift, true
        FROM source
        ON CONFLICT (period_id, group_id) DO UPDATE SET
          course_code = EXCLUDED.course_code,
          teacher_id = CASE WHEN EXISTS (
            SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
              AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'teacher_id'
          ) THEN cntxt.academic_groups.teacher_id ELSE EXCLUDED.teacher_id END,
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
          OR (NOT EXISTS (
            SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
              AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'teacher_id'
          ) AND cntxt.academic_groups.teacher_id IS DISTINCT FROM EXCLUDED.teacher_id)
          OR (NOT EXISTS (
            SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
              AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'schedule'
          ) AND NULLIF(EXCLUDED.schedule, '') IS NOT NULL AND cntxt.academic_groups.schedule IS DISTINCT FROM EXCLUDED.schedule)
          OR (NOT EXISTS (
            SELECT 1 FROM cntxt.academic_overrides o WHERE o.entity_type = 'group'
              AND o.period_id = EXCLUDED.period_id AND o.entity_id = EXCLUDED.group_id AND o.field_name = 'shift'
          ) AND NULLIF(EXCLUDED.shift, '') IS NOT NULL AND cntxt.academic_groups.shift IS DISTINCT FROM EXCLUDED.shift)
          OR (NULLIF(EXCLUDED.teacher_email_institutional_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_email_institutional_snapshot IS DISTINCT FROM EXCLUDED.teacher_email_institutional_snapshot)
          OR (NULLIF(EXCLUDED.teacher_first_name_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_first_name_snapshot IS DISTINCT FROM EXCLUDED.teacher_first_name_snapshot)
          OR (NULLIF(EXCLUDED.teacher_last_name_snapshot, '') IS NOT NULL AND cntxt.academic_groups.teacher_last_name_snapshot IS DISTINCT FROM EXCLUDED.teacher_last_name_snapshot)
          OR cntxt.academic_groups.active IS DISTINCT FROM true
      `, [importId]);

      const students = await client.query(`
        WITH source AS (
          SELECT student_id, max(NULLIF(student_first_name, '')) AS first_name,
            max(NULLIF(student_last_name, '')) AS last_name,
            max(NULLIF(student_email_institutional, '')) AS institutional_email
          FROM cntxt.academic_import_rows
          WHERE import_id = $1 AND row_errors = '[]'::jsonb
          GROUP BY student_id
        )
        INSERT INTO cntxt.students (student_id, student_first_name, student_last_name, student_email_institutional)
        SELECT student_id, coalesce(first_name, ''), coalesce(last_name, ''), coalesce(institutional_email, '') FROM source
        ON CONFLICT (student_id) DO UPDATE SET
          student_first_name = coalesce(NULLIF(EXCLUDED.student_first_name, ''), cntxt.students.student_first_name),
          student_last_name = coalesce(NULLIF(EXCLUDED.student_last_name, ''), cntxt.students.student_last_name),
          student_email_institutional = coalesce(NULLIF(EXCLUDED.student_email_institutional, ''), cntxt.students.student_email_institutional),
          updated_at = now()
        WHERE (NULLIF(EXCLUDED.student_first_name, '') IS NOT NULL AND cntxt.students.student_first_name IS DISTINCT FROM EXCLUDED.student_first_name)
          OR (NULLIF(EXCLUDED.student_last_name, '') IS NOT NULL AND cntxt.students.student_last_name IS DISTINCT FROM EXCLUDED.student_last_name)
          OR (NULLIF(EXCLUDED.student_email_institutional, '') IS NOT NULL AND cntxt.students.student_email_institutional IS DISTINCT FROM EXCLUDED.student_email_institutional)
      `, [importId]);

      const enrollments = await client.query(`
        WITH source AS (
          SELECT DISTINCT ON (period_id, group_id, student_id)
            period_id, group_id, student_id, course_status
          FROM cntxt.academic_import_rows
          WHERE import_id = $1 AND row_errors = '[]'::jsonb
          ORDER BY period_id, group_id, student_id, row_number
        )
        INSERT INTO cntxt.enrollments (period_id, group_id, student_id, course_status, active)
        SELECT period_id, group_id, student_id, course_status, course_status = 'matriculada' FROM source
        ON CONFLICT (period_id, group_id, student_id) DO UPDATE SET
          course_status = EXCLUDED.course_status,
          active = EXCLUDED.active,
          updated_at = now()
        WHERE cntxt.enrollments.course_status IS DISTINCT FROM EXCLUDED.course_status
          OR cntxt.enrollments.active IS DISTINCT FROM EXCLUDED.active
      `, [importId]);

      await client.query(`
        UPDATE cntxt.academic_groups
        SET active = false, updated_at = now()
        WHERE period_id = $1
          AND active
          AND NOT EXISTS (
            SELECT 1
            FROM cntxt.academic_import_rows source
            WHERE source.import_id = $2
              AND source.row_errors = '[]'::jsonb
              AND source.period_id = cntxt.academic_groups.period_id
              AND source.group_id = cntxt.academic_groups.group_id
          )
      `, [batch.period_id, importId]);

      await client.query(`
        INSERT INTO cntxt.academic_admin_audit
          (actor_user_id, action, entity_type, entity_key, new_value)
        VALUES ($1, 'import_applied', 'academic_import', $2::jsonb, $3)
      `, [actorUserId, JSON.stringify({ importId, period: batch.period_id }), JSON.stringify(summary)]);
      await client.query(`
        UPDATE cntxt.academic_imports
        SET status = 'applied', applied_at = now(), summary = $2::jsonb,
          expires_at = now() + interval '365 days'
        WHERE import_id = $1
      `, [importId, JSON.stringify(summary)]);
      await client.query("DELETE FROM cntxt.academic_import_rows WHERE import_id = $1", [importId]);
      const result = await client.query("SELECT * FROM cntxt.academic_imports WHERE import_id = $1", [importId]);
      await client.query("COMMIT");
      const row = result.rows[0];
      if (!row) throw new Error("No fue posible recuperar el resultado de la importación.");
      return {
        import: importView(row),
        written: {
          courses: courses.rowCount ?? 0,
          teachers: teachers.rowCount ?? 0,
          groups: groups.rowCount ?? 0,
          students: students.rowCount ?? 0,
          enrollments: enrollments.rowCount ?? 0
        }
      };
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof HttpError) throw error;
      const databaseError = error as { code?: string };
      if (databaseError.code === "40001" || databaseError.code === "40P01") {
        throw new HttpError(409, "IMPORT_CONCURRENT_CHANGE", "Los datos cambiaron durante la confirmación. Genera una vista previa nueva.");
      }
      if (databaseError.code === "23503" || databaseError.code === "23505" || databaseError.code === "23514") {
        throw new HttpError(409, "IMPORT_INTEGRITY_CONFLICT", "La importación ya no cumple las relaciones académicas vigentes.");
      }
      throw error;
    }
  });
