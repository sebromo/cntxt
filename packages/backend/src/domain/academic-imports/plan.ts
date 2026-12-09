import { normalizeInstitutionalEmail } from "@cntxt/shared";

export type InstitutionalCsvRecord = Record<string, string>;

export type AcademicLoadSeverity = "error" | "warning";
export type AcademicLoadIssueScope = "file" | "row" | "entity";
export type AcademicLoadEntityType = "student" | "teacher" | "course" | "group" | "enrollment" | "file";

export interface AcademicLoadIssue {
  issueKey: string;
  severity: AcademicLoadSeverity;
  scope: AcademicLoadIssueScope;
  entityType: AcademicLoadEntityType;
  entityKey: Record<string, string>;
  rowNumber: number | null;
  affectedRows: number;
  code: string;
  message: string;
  details: Record<string, unknown>;
}

export interface AcademicLoadStudent {
  studentId: string;
  studentCode: string;
  firstName: string;
  lastName: string;
  institutionalEmail: string;
  sourceRows: number;
  firstRowNumber: number;
  rowNumbers: number[];
}

export interface AcademicLoadTeacher {
  teacherId: string;
  firstName: string;
  lastName: string;
  institutionalEmail: string;
  sourceRows: number;
  firstRowNumber: number;
  rowNumbers: number[];
}

export interface AcademicLoadCourse {
  courseCode: string;
  internalCode: string;
  courseName: string;
  courseAlias: string;
  sourceRows: number;
  firstRowNumber: number;
  rowNumbers: number[];
}

export interface AcademicLoadCourseAlias {
  courseCode: string;
  program: string;
  department: string;
  courseAlias: string;
  sourceRows: number;
  firstRowNumber: number;
}

export interface AcademicLoadGroup {
  periodId: string;
  groupId: string;
  courseCode: string;
  groupNumber: string;
  teacherId: string | null;
  teacherFirstName: string;
  teacherLastName: string;
  teacherEmail: string;
  schedule: string;
  shift: string;
  sourceRows: number;
  firstRowNumber: number;
  rowNumbers: number[];
}

export interface AcademicLoadEnrollment {
  periodId: string;
  groupId: string;
  studentId: string;
  courseStatus: "matriculada" | "cancelada";
  sourceRows: number;
  firstRowNumber: number;
  rowNumbers: number[];
}

export interface AcademicLoadPlan {
  periodId: string | null;
  periodIds: string[];
  sourceRows: number;
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  issues: AcademicLoadIssue[];
  students: AcademicLoadStudent[];
  teachers: AcademicLoadTeacher[];
  courses: AcademicLoadCourse[];
  courseAliases: AcademicLoadCourseAlias[];
  groups: AcademicLoadGroup[];
  enrollments: AcademicLoadEnrollment[];
  rejectedEntities: Record<AcademicLoadEntityType, number>;
}

export interface AcademicLoadGroupConflict {
  periodId: string;
  groupId: string;
  sourceRows: number;
  firstRowNumber: number;
}

interface NormalizedRow {
  periodId: string;
  studentId: string;
  studentCode: string;
  studentFirstName: string;
  studentLastName: string;
  studentEmail: string;
  program: string;
  department: string;
  internalCode: string;
  courseCode: string;
  courseName: string;
  courseAlias: string;
  groupNumber: string;
  groupId: string;
  shift: string;
  schedule: string;
  courseStatus: string;
  teacherId: string;
  teacherFirstName: string;
  teacherLastName: string;
  teacherEmail: string;
}

interface RowProblem {
  code: string;
  message: string;
}

interface EntityBucket {
  key: string;
  entityKey: Record<string, string>;
  rowNumbers: number[];
  values: Map<string, string>;
  conflicts: Set<string>;
  warnings: Set<string>;
}

const headers = {
  period: "Periodo",
  studentId: "Identificacion",
  studentCode: "CodigoEstudiante",
  studentFirstName: "NombresDeEstudiante",
  studentLastName: "ApellidosDeEstudiante",
  studentEmail: "EmailInstitucional",
  program: "Programa",
  department: "Departamento",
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

const normalized = (record: InstitutionalCsvRecord, header: string): string => record[header]?.trim() ?? "";

const normalizedLabel = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");

const validEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const normalizeRow = (
  record: InstitutionalCsvRecord
): {
  row: NormalizedRow;
  problems: RowProblem[];
} => {
  const periodId = normalized(record, headers.period);
  const studentId = normalized(record, headers.studentId);
  const studentCode = normalized(record, headers.studentCode);
  const studentEmail = normalizeInstitutionalEmail(normalized(record, headers.studentEmail));
  const program = normalized(record, headers.program);
  const department = normalized(record, headers.department);
  const internalCode = normalized(record, headers.internalCode);
  const courseName = normalized(record, headers.courseName);
  const courseAlias = normalized(record, headers.courseAlias);
  const groupNumber = normalized(record, headers.groupNumber);
  const courseCode = internalCode;
  const teacherId = normalized(record, headers.teacherId);
  const teacherEmail = normalizeInstitutionalEmail(normalized(record, headers.teacherEmail));
  const status = normalizedLabel(normalized(record, headers.courseStatus));
  const problems: RowProblem[] = [];

  if (!periodId) problems.push({ code: "PERIOD_REQUIRED", message: "Periodo es obligatorio." });
  if (!studentId) problems.push({ code: "STUDENT_ID_REQUIRED", message: "Identificacion es obligatoria." });
  if (!courseCode) problems.push({ code: "COURSE_CODE_REQUIRED", message: "CodigoInterno es obligatorio." });
  if (!courseName) problems.push({ code: "COURSE_NAME_REQUIRED", message: "Asignatura es obligatoria." });
  if (!groupNumber) problems.push({ code: "GROUP_NUMBER_REQUIRED", message: "Grupo es obligatorio." });
  if (status !== "matriculada" && status !== "cancelada") {
    problems.push({ code: "COURSE_STATUS_UNKNOWN", message: "EstadoDeAsignatura debe ser matriculada o cancelada." });
  }
  return {
    row: {
      periodId,
      studentId,
      studentCode,
      studentFirstName: normalized(record, headers.studentFirstName),
      studentLastName: normalized(record, headers.studentLastName),
      studentEmail,
      program,
      department,
      internalCode,
      courseCode,
      courseName,
      courseAlias,
      groupNumber,
      groupId: courseCode && groupNumber ? `${courseCode}-${groupNumber}` : "",
      shift: normalized(record, headers.shift),
      schedule: normalized(record, headers.schedule),
      courseStatus: status,
      teacherId,
      teacherFirstName: normalized(record, headers.teacherFirstName),
      teacherLastName: normalized(record, headers.teacherLastName),
      teacherEmail
    },
    problems
  };
};

const entityKey = (...values: string[]): string => JSON.stringify(values);

const addToBucket = (
  buckets: Map<string, EntityBucket>,
  key: string,
  keyValues: Record<string, string>,
  rowNumber: number,
  fields: Record<string, string>,
  warningFields: ReadonlySet<string> = new Set()
): void => {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      key,
      entityKey: keyValues,
      rowNumbers: [],
      values: new Map(),
      conflicts: new Set(),
      warnings: new Set()
    };
    buckets.set(key, bucket);
  }
  bucket.rowNumbers.push(rowNumber);
  for (const [field, value] of Object.entries(fields)) {
    if (!value) continue;
    const previous = bucket.values.get(field);
    if (previous === undefined) bucket.values.set(field, value);
    else if (previous !== value) {
      (warningFields.has(field) ? bucket.warnings : bucket.conflicts).add(field);
    }
  }
};

const addFirstOccurrence = (
  buckets: Map<string, EntityBucket>,
  key: string,
  keyValues: Record<string, string>,
  rowNumber: number,
  fields: Record<string, string>
): void => {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      key,
      entityKey: keyValues,
      rowNumbers: [rowNumber],
      values: new Map(Object.entries(fields)),
      conflicts: new Set(),
      warnings: new Set()
    };
    buckets.set(key, bucket);
    return;
  }
  bucket.rowNumbers.push(rowNumber);
};

const addComplementaryOccurrence = (
  buckets: Map<string, EntityBucket>,
  key: string,
  keyValues: Record<string, string>,
  rowNumber: number,
  fields: Record<string, string>
): void => {
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = {
      key,
      entityKey: keyValues,
      rowNumbers: [],
      values: new Map(),
      conflicts: new Set(),
      warnings: new Set()
    };
    buckets.set(key, bucket);
  }
  bucket.rowNumbers.push(rowNumber);
  for (const [field, value] of Object.entries(fields)) {
    if (value && !bucket.values.has(field)) bucket.values.set(field, value);
  }
};

const fieldLabels: Record<string, string> = {
  schedule: "horario",
  shift: "jornada",
  teacherFirstName: "nombres del docente sin identificación",
  teacherLastName: "apellidos del docente sin identificación"
};

const describeFields = (fields: ReadonlySet<string>): string =>
  [...fields].map((field) => fieldLabels[field] ?? field).join(", ");

export const buildAcademicLoadPlan = async (
  records: AsyncIterable<InstitutionalCsvRecord>
): Promise<AcademicLoadPlan> => {
  const issues = new Map<string, AcademicLoadIssue>();
  const rejectedRowNumbers = new Set<number>();
  const periods = new Set<string>();
  const students = new Map<string, EntityBucket>();
  const teachers = new Map<string, EntityBucket>();
  const courses = new Map<string, EntityBucket>();
  const courseAliases = new Map<
    string,
    {
      courseCode: string;
      program: string;
      department: string;
      courseAlias: string;
      sourceRows: number;
      firstRowNumber: number;
    }
  >();
  const groups = new Map<string, EntityBucket>();
  const enrollments = new Map<string, EntityBucket>();
  const invalidTeacherIds = new Set<string>();
  const teacherIdsByGroup = new Map<string, Map<string, number[]>>();
  const teacherIdsByGroupPeriod = new Map<string, Set<string>>();
  const groupRowsByIdentity = new Map<string, number[]>();
  let sourceRows = 0;
  let duplicateRows = 0;

  const addIssue = (issue: Omit<AcademicLoadIssue, "issueKey">, key: string): void => {
    const issueKey = `${issue.scope}:${issue.code}:${key}`;
    if (!issues.has(issueKey)) issues.set(issueKey, { ...issue, issueKey });
  };

  for await (const record of records) {
    sourceRows += 1;
    const rowNumber = sourceRows + 1;
    const { row, problems } = normalizeRow(record);
    if (problems.length > 0) {
      rejectedRowNumbers.add(rowNumber);
      for (const problem of problems) {
        addIssue(
          {
            severity: "error",
            scope: "row",
            entityType: "file",
            entityKey: { rowNumber: String(rowNumber) },
            rowNumber,
            affectedRows: 1,
            code: problem.code,
            message: problem.message,
            details: {}
          },
          `${rowNumber}:${problem.code}`
        );
      }
      continue;
    }

    periods.add(row.periodId);
    const studentKey = entityKey(row.studentId);
    const firstStudentOccurrence = !students.has(studentKey);
    if (firstStudentOccurrence && row.studentEmail && !validEmail(row.studentEmail)) {
      addIssue(
        {
          severity: "warning",
          scope: "row",
          entityType: "student",
          entityKey: { studentId: row.studentId },
          rowNumber,
          affectedRows: 1,
          code: "STUDENT_EMAIL_INVALID",
          message: "Se omite el correo institucional del estudiante porque no tiene un formato válido.",
          details: {}
        },
        `${rowNumber}:student-email-invalid`
      );
    }
    addFirstOccurrence(students, studentKey, { studentId: row.studentId }, rowNumber, {
      studentCode: row.studentCode,
      studentFirstName: row.studentFirstName,
      studentLastName: row.studentLastName,
      studentEmail: row.studentEmail && validEmail(row.studentEmail) ? row.studentEmail : ""
    });
    if (row.teacherId) {
      addFirstOccurrence(teachers, entityKey(row.teacherId), { teacherId: row.teacherId }, rowNumber, {
        firstName: row.teacherFirstName,
        lastName: row.teacherLastName,
        institutionalEmail: row.teacherEmail
      });
    } else if (row.teacherEmail) {
      addIssue(
        {
          severity: "warning",
          scope: "row",
          entityType: "teacher",
          entityKey: { rowNumber: String(rowNumber) },
          rowNumber,
          affectedRows: 1,
          code: "TEACHER_EMAIL_WITHOUT_ID",
          message: "Se ignora el correo docente porque no hay identificación docente.",
          details: {}
        },
        `${rowNumber}:teacher-email-without-id`
      );
    }

    const courseKey = entityKey(row.internalCode);
    addComplementaryOccurrence(courses, courseKey, { courseCode: row.internalCode }, rowNumber, {
      internalCode: row.internalCode,
      courseName: row.courseName,
      courseAlias: row.courseAlias
    });
    if (row.program || row.department || row.courseAlias) {
      const aliasKey = entityKey(row.internalCode, row.program, row.department, row.courseAlias);
      const alias = courseAliases.get(aliasKey);
      if (alias) alias.sourceRows += 1;
      else {
        courseAliases.set(aliasKey, {
          courseCode: row.internalCode,
          program: row.program,
          department: row.department,
          courseAlias: row.courseAlias,
          sourceRows: 1,
          firstRowNumber: rowNumber
        });
      }
    }

    const groupKey = entityKey(row.periodId, row.groupId);
    const groupIdentity = entityKey(row.internalCode, row.groupNumber);
    addToBucket(
      groups,
      groupKey,
      { periodId: row.periodId, groupId: row.groupId },
      rowNumber,
      {
        courseCode: row.internalCode,
        groupNumber: row.groupNumber,
        shift: row.shift,
        schedule: row.schedule,
        teacherFirstName: row.teacherId ? "" : row.teacherFirstName,
        teacherLastName: row.teacherId ? "" : row.teacherLastName
      },
      new Set(["shift", "schedule", "teacherFirstName", "teacherLastName"])
    );
    const rowsForGroup = groupRowsByIdentity.get(groupIdentity) ?? [];
    rowsForGroup.push(rowNumber);
    groupRowsByIdentity.set(groupIdentity, rowsForGroup);
    if (row.teacherId) {
      const teacherRows = teacherIdsByGroup.get(groupIdentity) ?? new Map<string, number[]>();
      const assignedRows = teacherRows.get(row.teacherId) ?? [];
      assignedRows.push(rowNumber);
      teacherRows.set(row.teacherId, assignedRows);
      teacherIdsByGroup.set(groupIdentity, teacherRows);
      const periodTeacherIds = teacherIdsByGroupPeriod.get(groupKey) ?? new Set<string>();
      periodTeacherIds.add(row.teacherId);
      teacherIdsByGroupPeriod.set(groupKey, periodTeacherIds);
    }

    const enrollmentKey = entityKey(row.periodId, row.groupId, row.studentId);
    addToBucket(
      enrollments,
      enrollmentKey,
      {
        periodId: row.periodId,
        groupId: row.groupId,
        studentId: row.studentId
      },
      rowNumber,
      { courseStatus: row.courseStatus }
    );
  }

  for (const bucket of teachers.values()) {
    const email = bucket.values.get("institutionalEmail") ?? "";
    if (email && !validEmail(email)) {
      const teacherId = bucket.entityKey.teacherId ?? "";
      invalidTeacherIds.add(bucket.key);
      addIssue(
        {
          severity: "warning",
          scope: "entity",
          entityType: "teacher",
          entityKey: { teacherId },
          rowNumber: bucket.rowNumbers[0] ?? null,
          affectedRows: bucket.rowNumbers.length,
          code: "TEACHER_EMAIL_INVALID",
          message:
            "El docente no se importa ni se asigna porque su primer correo institucional no tiene un formato válido.",
          details: { sampleRows: bucket.rowNumbers.slice(0, 5) }
        },
        `teacher-email-invalid:${bucket.key}`
      );
    }
  }

  const teacherIdsByEmail = new Map<string, Set<string>>();
  for (const bucket of teachers.values()) {
    if (invalidTeacherIds.has(bucket.key)) continue;
    const email = bucket.values.get("institutionalEmail");
    if (!email) continue;
    const ids = teacherIdsByEmail.get(email) ?? new Set<string>();
    ids.add(bucket.entityKey.teacherId ?? "");
    teacherIdsByEmail.set(email, ids);
  }
  for (const [email, ids] of teacherIdsByEmail) {
    if (ids.size < 2) continue;
    const affected = [...ids].flatMap((id) => teachers.get(entityKey(id))?.rowNumbers ?? []);
    addIssue(
      {
        severity: "warning",
        scope: "entity",
        entityType: "teacher",
        entityKey: { institutionalEmail: email },
        rowNumber: affected[0] ?? null,
        affectedRows: affected.length,
        code: "TEACHER_EMAIL_SHARED",
        message: "El correo institucional se repite entre identificaciones docentes; se conservan ambas identidades.",
        details: { sampleRows: affected.slice(0, 5), additionalRows: Math.max(0, affected.length - 5) }
      },
      `teacher-email:${email}`
    );
  }

  const teacherByGroup = new Map<string, string>();
  for (const [groupIdentity, teachersForGroup] of teacherIdsByGroup) {
    const validIds = [...teachersForGroup.keys()].filter((id) => !invalidTeacherIds.has(entityKey(id)));
    if (validIds.length === 1) {
      teacherByGroup.set(groupIdentity, validIds[0] ?? "");
    } else if (validIds.length > 1) {
      const affectedRows = groupRowsByIdentity.get(groupIdentity) ?? [];
      const firstGroup = [...groups.values()].find(
        (bucket) =>
          entityKey(bucket.values.get("courseCode") ?? "", bucket.values.get("groupNumber") ?? "") === groupIdentity
      );
      addIssue(
        {
          severity: "warning",
          scope: "entity",
          entityType: "group",
          entityKey: {
            courseCode: firstGroup?.values.get("courseCode") ?? "",
            groupNumber: firstGroup?.values.get("groupNumber") ?? ""
          },
          rowNumber: affectedRows[0] ?? null,
          affectedRows: affectedRows.length,
          code: "GROUP_TEACHER_CONFLICT",
          message: "El grupo tiene varias identificaciones docentes válidas; se conserva sin docente asignado.",
          details: {
            teacherCount: validIds.length,
            sampleRows: affectedRows.slice(0, 5),
            additionalRows: Math.max(0, affectedRows.length - 5)
          }
        },
        `group-teachers:${groupIdentity}`
      );
    }
  }

  for (const bucket of groups.values()) {
    if (bucket.warnings.size === 0) continue;
    addIssue(
      {
        severity: "warning",
        scope: "entity",
        entityType: "group",
        entityKey: bucket.entityKey,
        rowNumber: bucket.rowNumbers[0] ?? null,
        affectedRows: bucket.rowNumbers.length,
        code: "GROUP_METADATA_VARIATION",
        message: `Las filas informan datos complementarios distintos (${describeFields(bucket.warnings)}); se conserva el primer valor no vacío.`,
        details: {
          fields: [...bucket.warnings],
          sampleRows: bucket.rowNumbers.slice(0, 5),
          additionalRows: Math.max(0, bucket.rowNumbers.length - 5)
        }
      },
      `group-metadata:${bucket.key}`
    );
  }

  for (const bucket of enrollments.values()) {
    if (bucket.conflicts.size > 0) {
      for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
      addIssue(
        {
          severity: "error",
          scope: "entity",
          entityType: "enrollment",
          entityKey: bucket.entityKey,
          rowNumber: bucket.rowNumbers[0] ?? null,
          affectedRows: bucket.rowNumbers.length,
          code: "ENROLLMENT_STATUS_CONFLICT",
          message: "La misma matrícula del estudiante en el mismo grupo y período tiene estados distintos.",
          details: { sampleRows: bucket.rowNumbers.slice(0, 5) }
        },
        `enrollment-status:${bucket.key}`
      );
    } else if (bucket.rowNumbers.length > 1) {
      duplicateRows += bucket.rowNumbers.length - 1;
      addIssue(
        {
          severity: "warning",
          scope: "entity",
          entityType: "enrollment",
          entityKey: bucket.entityKey,
          rowNumber: bucket.rowNumbers[0] ?? null,
          affectedRows: bucket.rowNumbers.length,
          code: "DUPLICATE_ENROLLMENT_ROWS",
          message: "La matrícula aparece repetida con el mismo estado; se procesa una sola vez.",
          details: { duplicateRows: bucket.rowNumbers.length - 1, sampleRows: bucket.rowNumbers.slice(0, 5) }
        },
        `duplicate-enrollment:${bucket.key}`
      );
    }
  }

  const validStudents = [...students.values()].map((bucket) => ({
    studentId: bucket.entityKey.studentId ?? "",
    studentCode: bucket.values.get("studentCode") ?? "",
    firstName: bucket.values.get("studentFirstName") ?? "",
    lastName: bucket.values.get("studentLastName") ?? "",
    institutionalEmail: bucket.values.get("studentEmail") ?? "",
    sourceRows: bucket.rowNumbers.length,
    firstRowNumber: bucket.rowNumbers[0] ?? 0,
    rowNumbers: bucket.rowNumbers
  }));
  const validTeachers = [...teachers.values()]
    .filter((bucket) => !invalidTeacherIds.has(bucket.key))
    .map((bucket) => ({
      teacherId: bucket.entityKey.teacherId ?? "",
      firstName: bucket.values.get("firstName") ?? "",
      lastName: bucket.values.get("lastName") ?? "",
      institutionalEmail: bucket.values.get("institutionalEmail") ?? "",
      sourceRows: bucket.rowNumbers.length,
      firstRowNumber: bucket.rowNumbers[0] ?? 0,
      rowNumbers: bucket.rowNumbers
    }));
  const validCourses = [...courses.values()].map((bucket) => ({
    courseCode: bucket.entityKey.courseCode ?? "",
    internalCode: bucket.values.get("internalCode") ?? "",
    courseName: bucket.values.get("courseName") ?? "",
    courseAlias: bucket.values.get("courseAlias") ?? "",
    sourceRows: bucket.rowNumbers.length,
    firstRowNumber: bucket.rowNumbers[0] ?? 0,
    rowNumbers: bucket.rowNumbers
  }));
  const validGroups = [...groups.values()].map((bucket) => {
    const courseCode = bucket.values.get("courseCode") ?? "";
    const groupNumber = bucket.values.get("groupNumber") ?? "";
    const groupIdentity = entityKey(courseCode, groupNumber);
    const groupTeacherId = teacherByGroup.get(groupIdentity) ?? "";
    const teacherId = teacherIdsByGroupPeriod.get(bucket.key)?.has(groupTeacherId) ? groupTeacherId : "";
    const teacher = teacherId ? teachers.get(entityKey(teacherId)) : undefined;
    return {
      periodId: bucket.entityKey.periodId ?? "",
      groupId: bucket.entityKey.groupId ?? "",
      courseCode,
      groupNumber,
      teacherId: teacherId || null,
      teacherFirstName: teacher?.values.get("firstName") ?? bucket.values.get("teacherFirstName") ?? "",
      teacherLastName: teacher?.values.get("lastName") ?? bucket.values.get("teacherLastName") ?? "",
      teacherEmail: teacher?.values.get("institutionalEmail") ?? "",
      schedule: bucket.values.get("schedule") ?? "",
      shift: bucket.values.get("shift") ?? "",
      sourceRows: bucket.rowNumbers.length,
      firstRowNumber: bucket.rowNumbers[0] ?? 0,
      rowNumbers: bucket.rowNumbers
    };
  });
  const validEnrollments = [...enrollments.values()]
    .filter((bucket) => bucket.conflicts.size === 0)
    .map((bucket) => ({
      periodId: bucket.entityKey.periodId ?? "",
      groupId: bucket.entityKey.groupId ?? "",
      studentId: bucket.entityKey.studentId ?? "",
      courseStatus: (bucket.values.get("courseStatus") ?? "matriculada") as "matriculada" | "cancelada",
      sourceRows: bucket.rowNumbers.length,
      firstRowNumber: bucket.rowNumbers[0] ?? 0,
      rowNumbers: bucket.rowNumbers
    }));

  const periodIds = [...periods].sort();
  const rejectedEntities: Record<AcademicLoadEntityType, number> = {
    student: 0,
    teacher: teachers.size - validTeachers.length,
    course: 0,
    group: 0,
    enrollment: enrollments.size - validEnrollments.length,
    file: 0
  };

  if (sourceRows === 0) {
    addIssue(
      {
        severity: "error",
        scope: "file",
        entityType: "file",
        entityKey: {},
        rowNumber: null,
        affectedRows: 0,
        code: "CSV_EMPTY",
        message: "El archivo no contiene filas académicas.",
        details: {}
      },
      "empty-file"
    );
  }

  return {
    periodId: periodIds.length === 1 ? (periodIds[0] ?? null) : null,
    periodIds,
    sourceRows,
    acceptedRows: Math.max(0, sourceRows - rejectedRowNumbers.size),
    rejectedRows: rejectedRowNumbers.size,
    duplicateRows,
    issues: [...issues.values()],
    students: validStudents,
    teachers: validTeachers,
    courses: validCourses,
    courseAliases: [...courseAliases.values()],
    groups: validGroups,
    enrollments: validEnrollments,
    rejectedEntities
  };
};

export const rejectReferencedAcademicGroups = (
  plan: AcademicLoadPlan,
  conflicts: readonly AcademicLoadGroupConflict[]
): AcademicLoadPlan => {
  if (conflicts.length === 0) return plan;

  const keyFor = (periodId: string, groupId: string): string => JSON.stringify([periodId, groupId]);
  const conflictedGroups = new Set(conflicts.map(({ periodId, groupId }) => keyFor(periodId, groupId)));
  const droppedEnrollments = plan.enrollments.filter((enrollment) =>
    conflictedGroups.has(keyFor(enrollment.periodId, enrollment.groupId))
  );
  const rejectedRows = conflicts.reduce((count, conflict) => count + conflict.sourceRows, 0);
  const issues: AcademicLoadIssue[] = conflicts.map((conflict) => ({
    issueKey: `entity:GROUP_DATABASE_CONFLICT:${keyFor(conflict.periodId, conflict.groupId)}`,
    severity: "error",
    scope: "entity",
    entityType: "group",
    entityKey: { periodId: conflict.periodId, groupId: conflict.groupId },
    rowNumber: conflict.firstRowNumber,
    affectedRows: conflict.sourceRows,
    code: "GROUP_REFERENCED_BY_PROJECT",
    message: "No se puede cambiar la identidad del grupo porque hay proyectos o borradores que lo referencian.",
    details: {
      sampleRows: [conflict.firstRowNumber],
      additionalRows: Math.max(0, conflict.sourceRows - 1)
    }
  }));

  return {
    ...plan,
    acceptedRows: Math.max(0, plan.acceptedRows - rejectedRows),
    rejectedRows: plan.sourceRows - Math.max(0, plan.acceptedRows - rejectedRows),
    issues: [...plan.issues, ...issues],
    groups: plan.groups.filter((group) => !conflictedGroups.has(keyFor(group.periodId, group.groupId))),
    enrollments: plan.enrollments.filter(
      (enrollment) => !conflictedGroups.has(keyFor(enrollment.periodId, enrollment.groupId))
    ),
    rejectedEntities: {
      ...plan.rejectedEntities,
      group: plan.rejectedEntities.group + conflicts.length,
      enrollment: plan.rejectedEntities.enrollment + droppedEnrollments.length
    }
  };
};
