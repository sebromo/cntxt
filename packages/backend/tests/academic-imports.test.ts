import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { Pool } from "pg";
import type { BackendEnv } from "../src/env";
import type { AcademicImportPhase, InstitutionalCsvRecord } from "../src/academic-imports";
import {
  applyAcademicImport,
  deleteAcademicImport,
  getAcademicImport,
  listAcademicImports,
  listAcademicImportRows,
  prepareAcademicImport,
  refreshAcademicImportPreview
} from "../src/academic-imports";
import { listAcademicRecords, removeAcademicOverride, writeAcademicRecord } from "../src/academic-admin";
import { CntxtRepository } from "../src/repositories/cntxt";
import { assertDedicatedDatabaseUrl, isLoopbackPostgresUrl } from "../../../apps/api/src/database-safety";
import { ACADEMIC_CSV_HEADERS, readAcademicCsv } from "../../../apps/api/src/academic-csv";

const databaseUrl = process.env.CNTXT_IMPORT_TEST_DATABASE_URL;
const currentDevelopmentDatabase = Boolean(databaseUrl &&
  isLoopbackPostgresUrl(databaseUrl) &&
  process.env.CNTXT_LOCAL_DATABASE_TESTS === "1" &&
  process.env.NODE_ENV === "development" &&
  databaseUrl === process.env.DATABASE_URL &&
  new URL(databaseUrl).pathname === "/cntxt" &&
  decodeURIComponent(new URL(databaseUrl).username) === "cntxt");
if (databaseUrl && !currentDevelopmentDatabase) {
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
    PERIODO_MATRICULAS: "",
    PERIODO_OPERATIVO: ""
  } as BackendEnv;
  let periodId = "";
  let actorId = "";
  let courseCode = "";
  let teacherId = "";
  let authUserId = "";
  let studentIds: string[] = [];
  let benchmarkStudentIdPrefix = "";
  let benchmarkReport: Record<string, unknown> | null = null;

  beforeAll(async () => {
    if (currentDevelopmentDatabase) {
      const identity = await pool.query<{ database_name: string; role_name: string }>(
        "SELECT current_database() AS database_name, current_user AS role_name"
      );
      if (identity.rows[0]?.database_name !== "cntxt" || identity.rows[0]?.role_name !== "cntxt") {
        throw new Error("Local import tests are restricted to database and role cntxt.");
      }
      const tables = await pool.query<{ imports: boolean; rows: boolean; overrides: boolean; audit: boolean }>(`
        SELECT to_regclass($1) IS NOT NULL AS imports,
          to_regclass($2) IS NOT NULL AS rows,
          to_regclass($3) IS NOT NULL AS overrides,
          to_regclass($4) IS NOT NULL AS audit
      `, ["cntxt.academic_imports", "cntxt.academic_import_rows", "cntxt.academic_overrides", "cntxt.academic_admin_audit"]);
      if (Object.values(tables.rows[0] ?? {}).some((exists) => !exists)) {
        throw new Error("Local import tests require the academic import schema to be applied.");
      }
      return;
    }
    await pool.query("CREATE SCHEMA IF NOT EXISTS cntxt");
    for (const version of ["001_initial", "002_teacher_email_default", "003_unassigned_teacher_groups",
      "004_curriculum_hierarchy", "005_explicit_entity_column_names", "006_institutional_teacher_email",
      "007_project_drafts", "008_academic_imports", "009_installation_auth_settings",
      "010_institutional_student_email", "011_institutional_student_email_staging",
      "012_academic_import_progress"]) {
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
    benchmarkStudentIdPrefix = `BENCH-${runId}-${testId}-`;
    benchmarkReport = null;
  });

  afterEach(async () => {
    const cleanupStartedAt = performance.now();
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
    await pool.query("DELETE FROM cntxt.academic_overrides WHERE entity_id LIKE $1 OR related_id LIKE $1", [`${benchmarkStudentIdPrefix}%`]);
    await pool.query("DELETE FROM cntxt.courses WHERE course_code = $1", [courseCode]);
    await pool.query("DELETE FROM cntxt.teachers WHERE teacher_id = $1", [teacherId]);
    await pool.query("DELETE FROM cntxt.students WHERE student_id = ANY($1::text[])", [studentIds]);
    await pool.query("DELETE FROM cntxt.students WHERE student_id LIKE $1", [`${benchmarkStudentIdPrefix}%`]);
    await pool.query("DELETE FROM cntxt.periods WHERE period_id = $1", [periodId]);
    if (benchmarkReport) {
      benchmarkReport.databaseCleanupMs = Math.round(performance.now() - cleanupStartedAt);
      const memory = process.memoryUsage();
      benchmarkReport.rssAfterCleanupMiB = Math.round(memory.rss / 1024 / 1024);
      benchmarkReport.heapAfterCleanupMiB = Math.round(memory.heapUsed / 1024 / 1024);
      console.info(JSON.stringify(benchmarkReport));
      benchmarkReport = null;
    }
  });

  afterAll(async () => {
    await pool.end();
  });

  const record = (studentId: string, changes: Partial<InstitutionalCsvRecord> = {}): InstitutionalCsvRecord => ({
    Periodo: periodId,
    Identificacion: studentId,
    CodigoEstudiante: `CODE-${studentId}`,
    TipoDeIdentificacion: "CC",
    NombresDeEstudiante: "Synthetic",
    ApellidosDeEstudiante: "Student",
    EmailInstitucional: `${studentId.toLowerCase()}@students.example.test`,
    Email: "excluded@example.test",
    TelefonoEstudiante: "excluded",
    CelularEstudiante: "excluded",
    DireccionEstudiante: "excluded",
    CodigoInterno: courseCode,
    Asignatura: "Synthetic course",
    AsignaturaSinonimo: "",
    Programa: "Program",
    Convenio: "",
    Departamento: "",
    EstadoDeEstudiante: "Activo",
    Grupo: "01",
    Jornada: "Day",
    EstadoDeAsignatura: "matriculada",
    Horario: "Monday",
    IdentificacionDocente: teacherId,
    NombresDeDocente: "Synthetic",
    ApellidosDeDocente: "Teacher",
    EmailDocente: "excluded@example.test",
    EmailInstitucionalDocente: "teacher@example.test",
    ...changes
  });

  const prepare = (records: InstitutionalCsvRecord[]) => prepareAcademicImport(
    env,
    (async function* () { yield* records; })(),
    actorId,
    "a".repeat(64)
  );

  it("deletes one import and its staging without undoing applied academic data", async () => {
    const studentId = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [studentId];
    const batch = await prepare([record(studentId)]);
    await applyAcademicImport(env, batch.importId, actorId);

    await deleteAcademicImport(env, batch.importId, actorId);

    await expect(getAcademicImport(env, batch.importId)).rejects.toMatchObject({ status: 404 });
    const staged = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM cntxt.academic_import_rows WHERE import_id = $1",
      [batch.importId]
    );
    expect(staged.rows[0]?.count).toBe("0");
    const enrollment = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM cntxt.enrollments WHERE period_id = $1 AND group_id = $2 AND student_id = $3",
      [periodId, `${courseCode}-01`, studentId]
    );
    expect(enrollment.rows[0]?.count).toBe("1");
    const audit = await pool.query<{ action: string; entity_type: string }>(
      "SELECT action, entity_type FROM cntxt.academic_admin_audit WHERE actor_user_id = $1 AND entity_key->>'importId' = $2",
      [actorId, batch.importId]
    );
    expect(audit.rows[0]).toEqual({ action: "delete", entity_type: "academic_import" });
  });

  it("hides expired previews and purges their staged rows", async () => {
    const expiredStudentId = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [expiredStudentId];
    const expired = await prepare([record(expiredStudentId)]);
    await pool.query(
      "UPDATE cntxt.academic_imports SET expires_at = now() - interval '1 second' WHERE import_id = $1",
      [expired.importId]
    );

    await expect(getAcademicImport(env, expired.importId)).rejects.toMatchObject({ status: 404 });
    expect((await listAcademicImports(env)).some((item) => item.importId === expired.importId)).toBe(false);
    await expect(listAcademicImportRows(env, expired.importId, "errors"))
      .rejects.toMatchObject({ status: 404 });
    await expect(refreshAcademicImportPreview(env, expired.importId))
      .rejects.toMatchObject({ status: 409, code: "IMPORT_PREVIEW_EXPIRED" });
    await expect(applyAcademicImport(env, expired.importId, actorId))
      .rejects.toMatchObject({ status: 409, code: "IMPORT_PREVIEW_EXPIRED" });

    const stagedBeforeCleanup = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM cntxt.academic_import_rows WHERE import_id = $1",
      [expired.importId]
    );
    expect(stagedBeforeCleanup.rows[0]?.count).toBe("1");

    const next = await prepare([record(`STUDENT-${crypto.randomUUID()}`)]);
    expect(next.status).toBe("ready");
    const expiredAfterCleanup = await pool.query<{ imports: string; rows: string }>(`
      SELECT count(i.import_id)::text AS imports, count(r.import_id)::text AS rows
      FROM cntxt.academic_imports i
      LEFT JOIN cntxt.academic_import_rows r ON r.import_id = i.import_id
      WHERE i.import_id = $1
    `, [expired.importId]);
    expect(expiredAfterCleanup.rows[0]).toEqual({ imports: "0", rows: "0" });
  });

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

  it("uses the first non-empty schedule when group rows report different values", async () => {
    const firstStudent = `STUDENT-${crypto.randomUUID()}`;
    const secondStudent = `STUDENT-${crypto.randomUUID()}`;
    studentIds = [firstStudent, secondStudent];
    const imported = await prepare([
      record(firstStudent, { Horario: "Saturday: 07:00 - 11:00" }),
      record(secondStudent, { Horario: "Friday: 18:00 - 22:00" })
    ]);

    expect(imported.status).toBe("ready");
    expect(imported.summary.errorRows).toBe(0);
    await applyAcademicImport(env, imported.importId, actorId);

    const result = await pool.query<{ schedule: string }>(
      "SELECT schedule FROM cntxt.academic_groups WHERE period_id = $1 AND group_id = $2",
      [periodId, `${courseCode}-01`]
    );
    expect(result.rows[0]?.schedule).toBe("Saturday: 07:00 - 11:00");
  });

  it.skipIf(process.env.CNTXT_IMPORT_BENCHMARK !== "1")("imports 50000 synthetic CSV rows through apply and cleanup", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cntxt-import-benchmark-"));
    const csvPath = join(directory, "synthetic.csv");
    let csvReadParseMs = 0;
    const phaseDurations: Partial<Record<AcademicImportPhase, number>> = {};
    const encodeCsvField = (value: string): string => /[",\r\n]/.test(value)
      ? `"${value.replaceAll('"', '""')}"`
      : value;
    async function* csvLines() {
      yield `${ACADEMIC_CSV_HEADERS.join(",")}\n`;
      for (let index = 0; index < 50_000; index += 1) {
        const row = record(`${benchmarkStudentIdPrefix}${index}`);
        yield `${ACADEMIC_CSV_HEADERS.map((header) => encodeCsvField(row[header] ?? "")).join(",")}\n`;
      }
    }
    await pipeline(Readable.from(csvLines()), createWriteStream(csvPath, { flags: "wx" }));
    const before = process.memoryUsage();
    const started = performance.now();
    async function* measuredCsvRows() {
      const iterator = readAcademicCsv(csvPath)[Symbol.asyncIterator]();
      while (true) {
        const parseStarted = performance.now();
        const result = await iterator.next();
        csvReadParseMs += performance.now() - parseStarted;
        if (result.done) return;
        yield result.value;
      }
    }
    try {
      const batch = await prepareAcademicImport(env, measuredCsvRows(), actorId, "b".repeat(64), (phase, durationMs) => {
        phaseDurations[phase] = (phaseDurations[phase] ?? 0) + durationMs;
      });
      const stageAndPreviewMs = performance.now() - started;
      expect(batch).toMatchObject({ status: "ready", sourceRows: 50_000, errorRows: 0 });
      const applyStarted = performance.now();
      const applied = await applyAcademicImport(env, batch.importId, actorId);
      const applyMs = performance.now() - applyStarted;
      expect(applied.import.status).toBe("applied");
      expect(applied.import.sourceRows).toBe(50_000);
      expect(applied.import.errorRows).toBe(0);
      expect(applied.written.students).toBe(50_000);
      expect(applied.written.enrollments).toBe(50_000);
      const after = process.memoryUsage();
      const csvCleanupStarted = performance.now();
      await rm(directory, { recursive: true, force: true });
      const csvFileCleanupMs = performance.now() - csvCleanupStarted;
      benchmarkReport = {
        rows: batch.sourceRows,
        csvReadParseMs: Math.round(csvReadParseMs),
        ...Object.fromEntries(Object.entries(phaseDurations).map(([name, value]) => [name, Math.round(value ?? 0)])),
        stageAndPreviewMs: Math.round(stageAndPreviewMs),
        rowsPerSecond: Math.round(batch.sourceRows / (stageAndPreviewMs / 1000)),
        applyMs: Math.round(applyMs),
        validation: { status: batch.status, sourceRows: batch.sourceRows, validRows: batch.summary.validRows, errorRows: batch.errorRows },
        rssDeltaMiB: Math.round((after.rss - before.rss) / 1024 / 1024),
        heapUsedDeltaMiB: Math.round((after.heapUsed - before.heapUsed) / 1024 / 1024),
        csvFileCleanupMs: Math.round(csvFileCleanupMs)
      };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 600_000);
});
