import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { Pool } from "pg";
import type { BackendEnv } from "../src/env";
import type { InstitutionalCsvRecord } from "../src/academic-imports";
import {
  applyAcademicImport,
  listAcademicImportRows,
  prepareAcademicImport,
  refreshAcademicImportPreview
} from "../src/academic-imports";
import { listAcademicRecords, removeAcademicOverride, writeAcademicRecord } from "../src/academic-admin";
import { CntxtRepository } from "../src/repositories/cntxt";
import { assertDedicatedDatabaseUrl } from "../../../apps/api/src/database-safety";

const databaseUrl = process.env.CNTXT_IMPORT_TEST_DATABASE_URL;
if (databaseUrl) {
  assertDedicatedDatabaseUrl(databaseUrl, "test", [
    process.env.DATABASE_URL,
    process.env.AUTH_TEST_DATABASE_URL
  ]);
}

const describeWithDatabase = databaseUrl ? describe : describe.skip;

describeWithDatabase("academic import PostgreSQL integration", () => {
  const pool = new Pool({ connectionString: databaseUrl });
  const runId = crypto.randomUUID().replaceAll("-", "");
  const env = {
    PG_POOL: pool,
    ALLOWED_ORIGIN: "http://localhost",
    GOOGLE_ALLOWED_DOMAIN: "example.test",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_SERVICE_ACCOUNT_JSON: "",
    PERIODO_MATRICULAS: "",
    PERIODO_OPERATIVO: "",
    ENVIRONMENT: "test",
    GOOGLE_SHEETS_INFO_ID: "",
    GOOGLE_SHEETS_ENROLLMENTS_ID: "",
    GOOGLE_SHEETS_ENROLLMENTS_TAB: "",
    GOOGLE_SHEETS_CURRICULUM_IDS: ""
  } as BackendEnv;
  let periodId = "";
  let actorId = "";
  let courseCode = "";
  let teacherId = "";
  let authUserId = "";
  let studentIds: string[] = [];
  let preserveRowsForBenchmarkCleanup = false;

  beforeAll(async () => {
    await pool.query("CREATE SCHEMA IF NOT EXISTS cntxt");
    for (const version of ["001_initial", "002_teacher_email_default", "003_unassigned_teacher_groups",
      "004_curriculum_hierarchy", "005_explicit_entity_column_names", "006_institutional_teacher_email",
      "007_project_drafts", "008_academic_imports"]) {
      const sql = await readFile(new URL(`../src/db/migrations/${version}.sql`, import.meta.url), "utf8");
      await pool.query(sql);
    }
  });

  beforeEach(() => {
    const testId = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    periodId = `CNTXT-IMPORT-TEST-${testId}`;
    env.PERIODO_MATRICULAS = periodId;
    env.PERIODO_OPERATIVO = periodId;
    actorId = `import-test-${runId}-${testId}`;
    courseCode = `COURSE-${testId}`;
    teacherId = `TEACHER-${testId}`;
    authUserId = `auth-${testId}`;
    studentIds = [];
    preserveRowsForBenchmarkCleanup = false;
  });

  afterEach(async () => {
    if (preserveRowsForBenchmarkCleanup) return;
    await pool.query("DELETE FROM cntxt.academic_imports WHERE uploaded_by = $1", [actorId]);
    await pool.query("DELETE FROM cntxt.academic_admin_audit WHERE actor_user_id = $1", [actorId]);
    await pool.query("DELETE FROM cntxt.teacher_auth_links WHERE auth_user_id = $1", [authUserId]);
    await pool.query("DELETE FROM cntxt.project_drafts WHERE enrollment_period_id = $1", [periodId]);
    await pool.query("DELETE FROM cntxt.classroom_projects WHERE enrollment_period_id = $1", [periodId]);
    await pool.query("DELETE FROM cntxt.enrollments WHERE period_id = $1", [periodId]);
    await pool.query("DELETE FROM cntxt.academic_groups WHERE period_id = $1", [periodId]);
    await pool.query("DELETE FROM cntxt.academic_overrides WHERE entity_id = ANY($1::text[]) OR related_id = ANY($1::text[])", [[
      courseCode, teacherId, `${courseCode}-01`, ...studentIds
    ]]);
    await pool.query("DELETE FROM cntxt.courses WHERE course_code = $1", [courseCode]);
    await pool.query("DELETE FROM cntxt.teachers WHERE teacher_id = $1", [teacherId]);
    await pool.query("DELETE FROM cntxt.students WHERE student_id = ANY($1::text[])", [studentIds]);
    await pool.query("DELETE FROM cntxt.periods WHERE period_id = $1", [periodId]);
  });

  afterAll(async () => {
    await pool.end();
  });

  const record = (studentId: string, changes: Partial<InstitutionalCsvRecord> = {}): InstitutionalCsvRecord => ({
    Periodo: periodId,
    Identificacion: studentId,
    NombresDeEstudiante: "Synthetic",
    ApellidosDeEstudiante: "Student",
    CodigoInterno: courseCode,
    Asignatura: "Synthetic course",
    AsignaturaSinonimo: "",
    Grupo: "01",
    Jornada: "Day",
    EstadoDeAsignatura: "matriculada",
    Horario: "Monday",
    IdentificacionDocente: teacherId,
    NombresDeDocente: "Synthetic",
    ApellidosDeDocente: "Teacher",
    EmailInstitucionalDocente: "teacher@example.test",
    ...changes
  });

  const prepare = (records: InstitutionalCsvRecord[]) => prepareAcademicImport(
    env,
    (async function* () { yield* records; })(),
    actorId,
    "a".repeat(64)
  );

  it("applies explicit cancellations, retains absent enrollments, and is idempotent", async () => {
    const firstStudent = `STUDENT-${crypto.randomUUID()}`;
    const absentStudent = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [firstStudent, absentStudent];
    const initial = await prepare([record(firstStudent), record(absentStudent)]);
    expect(initial.status).toBe("ready");
    const firstApply = await applyAcademicImport(env, initial.importId, actorId);
    expect(firstApply.import.status).toBe("applied");
    expect(firstApply.written.enrollments).toBe(2);

    const cancellation = record(firstStudent, { EstadoDeAsignatura: "cancelada" });
    const next = await prepare([cancellation]);
    expect(next.summary).toMatchObject({ cancelledEnrollments: 1, unreportedActiveEnrollments: 1 });
    await applyAcademicImport(env, next.importId, actorId);
    const states = await pool.query<{ student_id: string; active: boolean }>(`
      SELECT student_id, active FROM cntxt.enrollments
      WHERE period_id = $1 ORDER BY student_id
    `, [periodId]);
    expect(Object.fromEntries(states.rows.map((row) => [row.student_id, row.active]))).toEqual({
      [absentStudent]: true,
      [firstStudent]: false
    });

    const repeated = await prepare([cancellation]);
    const repeatedApply = await applyAcademicImport(env, repeated.importId, actorId);
    expect(repeatedApply.written).toEqual({ courses: 0, teachers: 0, groups: 0, students: 0, enrollments: 0 });
  });

  it("preserves local overrides and lists the incoming source discrepancy", async () => {
    const studentId = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [studentId];
    const initial = await prepare([record(studentId)]);
    await applyAcademicImport(env, initial.importId, actorId);
    await writeAcademicRecord(env, actorId, "student", { student_id: studentId }, { first_name: "Manual" }, false);

    const incoming = await prepare([record(studentId, { NombresDeEstudiante: "Updated" })]);
    expect(incoming.summary).toMatchObject({ overrideDiscrepancies: 1 });
    const discrepancies = await listAcademicImportRows(env, incoming.importId, "discrepancies");
    expect(discrepancies.rows).toContainEqual(expect.objectContaining({
      entityType: "student",
      entityId: studentId,
      field: "first_name",
      sourceValue: "Updated",
      effectiveValue: "Manual"
    }));
    await applyAcademicImport(env, incoming.importId, actorId);
    const values = await pool.query<{ student_first_name: string; override_value: string }>(`
      SELECT s.student_first_name, o.override_value
      FROM cntxt.students s JOIN cntxt.academic_overrides o
        ON o.entity_type = 'student' AND o.entity_id = s.student_id AND o.field_name = 'first_name'
      WHERE s.student_id = $1
    `, [studentId]);
    expect(values.rows[0]).toEqual({ student_first_name: "Updated", override_value: "Manual" });
    await removeAcademicOverride(env, actorId, "student", { student_id: studentId }, "first_name");
  });

  it("enforces a local enrollment correction in the roster after a later import", async () => {
    const studentId = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [studentId];
    const initial = await prepare([record(studentId)]);
    await applyAcademicImport(env, initial.importId, actorId);
    await pool.query(`
      INSERT INTO cntxt.teacher_auth_links
        (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
      VALUES ($1, $2, 'urn:cntxt:better-auth', $2, $3)
    `, [teacherId, authUserId, actorId]);

    const user = { email: "unrelated@example.test", subject: authUserId };
    expect((await new CntxtRepository(env).studentsForGroup(`${courseCode}-01`, user)).map((item) => item.identificacion))
      .toEqual([studentId]);
    await writeAcademicRecord(env, actorId, "enrollment", {
      period_id: periodId, group_id: `${courseCode}-01`, student_id: studentId
    }, { course_status: "cancelada" }, false);
    expect(await new CntxtRepository(env).studentsForGroup(`${courseCode}-01`, user)).toEqual([]);
    const records = await listAcademicRecords(env, "enrollment", studentId, periodId);
    expect(records.records[0]).toMatchObject({ course_status: "cancelada", active: false });

    const laterImport = await prepare([record(studentId)]);
    expect(laterImport.summary).toMatchObject({ overrideDiscrepancies: 1 });
    await applyAcademicImport(env, laterImport.importId, actorId);
    expect(await new CntxtRepository(env).studentsForGroup(`${courseCode}-01`, user)).toEqual([]);
    await removeAcademicOverride(env, actorId, "enrollment", {
      period_id: periodId, group_id: `${courseCode}-01`, student_id: studentId
    }, "course_status");
    expect((await new CntxtRepository(env).studentsForGroup(`${courseCode}-01`, user)).map((item) => item.identificacion))
      .toEqual([studentId]);
  });

  it("rejects stale previews and permits confirmation after refreshing", async () => {
    const studentId = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [studentId];
    const initial = await prepare([record(studentId)]);
    await applyAcademicImport(env, initial.importId, actorId);

    const changed = await prepare([record(studentId, { NombresDeEstudiante: "Previewed" })]);
    await pool.query("UPDATE cntxt.students SET student_first_name = 'Concurrent edit' WHERE student_id = $1", [studentId]);
    await expect(applyAcademicImport(env, changed.importId, actorId)).rejects.toMatchObject({
      status: 409,
      code: "IMPORT_PREVIEW_STALE"
    });
    await refreshAcademicImportPreview(env, changed.importId);
    await expect(applyAcademicImport(env, changed.importId, actorId)).resolves.toMatchObject({
      import: { status: "applied" }
    });
  });

  it("invalidates a group whose rows assign multiple teacher identities", async () => {
    const firstStudent = `STUDENT-${crypto.randomUUID()}`;
    const secondStudent = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [firstStudent, secondStudent];
    const invalid = await prepare([
      record(firstStudent),
      record(secondStudent, { IdentificacionDocente: `${teacherId}-OTHER` })
    ]);
    expect(invalid.status).toBe("invalid");
    expect(invalid.summary).toMatchObject({ teacherAssignmentConflicts: 1, errorRows: 2 });
    const errors = await listAcademicImportRows(env, invalid.importId, "errors");
    expect(errors.rows).toHaveLength(2);
    await expect(applyAcademicImport(env, invalid.importId, actorId)).rejects.toMatchObject({
      status: 409,
      code: "IMPORT_NOT_READY"
    });
  });

  it.skipIf(process.env.CNTXT_IMPORT_BENCHMARK !== "1")("stages 50000 synthetic rows incrementally", async () => {
    preserveRowsForBenchmarkCleanup = true;
    async function* records() {
      for (let index = 0; index < 50_000; index += 1) {
        yield record(`BENCH-${runId}-${index}`);
      }
    }
    const before = process.memoryUsage();
    const started = performance.now();
    const batch = await prepareAcademicImport(env, records(), actorId, "b".repeat(64));
    const elapsedMs = performance.now() - started;
    const after = process.memoryUsage();
    expect(batch).toMatchObject({ status: "ready", sourceRows: 50_000, errorRows: 0 });
    console.info(JSON.stringify({
      rows: batch.sourceRows,
      elapsedMs: Math.round(elapsedMs),
      rssDeltaMiB: Math.round((after.rss - before.rss) / 1024 / 1024),
      heapUsedDeltaMiB: Math.round((after.heapUsed - before.heapUsed) / 1024 / 1024)
    }));
  }, 120_000);
});
