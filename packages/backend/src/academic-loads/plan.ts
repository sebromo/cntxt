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
  sourceRows: number;
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  issues: AcademicLoadIssue[];
  students: AcademicLoadStudent[];
  teachers: AcademicLoadTeacher[];
  courses: AcademicLoadCourse[];
  groups: AcademicLoadGroup[];
  enrollments: AcademicLoadEnrollment[];
  rejectedEntities: Record<AcademicLoadEntityType, number>;
}

interface NormalizedRow {
  periodId: string;
  studentId: string;
  studentCode: string;
  studentFirstName: string;
  studentLastName: string;
  studentEmail: string;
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

const normalized = (record: InstitutionalCsvRecord, header: string): string =>
  record[header]?.trim() ?? "";

const normalizedLabel = (value: string): string => value.trim().toLowerCase()
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

const validEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const normalizeRow = (record: InstitutionalCsvRecord): {
  row: NormalizedRow;
  problems: RowProblem[];
} => {
  const periodId = normalized(record, headers.period);
  const studentId = normalized(record, headers.studentId);
  const studentCode = normalized(record, headers.studentCode);
  const studentEmail = normalized(record, headers.studentEmail).toLowerCase();
  const internalCode = normalized(record, headers.internalCode);
  const courseName = normalized(record, headers.courseName);
  const courseAlias = normalized(record, headers.courseAlias);
  const groupNumber = normalized(record, headers.groupNumber);
  const aliasSeparator = courseAlias.indexOf(" - ");
  const aliasCode = aliasSeparator < 0 ? "" : courseAlias.slice(0, aliasSeparator).trim();
  const courseCode = aliasCode || internalCode;
  const teacherId = normalized(record, headers.teacherId);
  const teacherEmail = normalized(record, headers.teacherEmail).toLowerCase();
  const status = normalizedLabel(normalized(record, headers.courseStatus));
  const problems: RowProblem[] = [];

  if (!periodId) problems.push({ code: "PERIOD_REQUIRED", message: "Periodo es obligatorio." });
  if (!studentId) problems.push({ code: "STUDENT_ID_REQUIRED", message: "Identificacion es obligatoria." });
  if (!courseCode) problems.push({ code: "COURSE_CODE_REQUIRED", message: "Se requiere AsignaturaSinonimo o CodigoInterno." });
  if (!courseName) problems.push({ code: "COURSE_NAME_REQUIRED", message: "Asignatura es obligatoria." });
  if (!groupNumber) problems.push({ code: "GROUP_NUMBER_REQUIRED", message: "Grupo es obligatorio." });
  if (status !== "matriculada" && status !== "cancelada") {
    problems.push({ code: "COURSE_STATUS_UNKNOWN", message: "EstadoDeAsignatura debe ser matriculada o cancelada." });
  }
  if (studentEmail && !validEmail(studentEmail)) {
    problems.push({ code: "STUDENT_EMAIL_INVALID", message: "EmailInstitucional no tiene un formato válido." });
  }
  if (teacherId && !teacherEmail) {
    problems.push({
      code: "TEACHER_INSTITUTIONAL_EMAIL_REQUIRED",
      message: "EmailInstitucionalDocente es obligatorio cuando se informa una identificación docente."
    });
  } else if (teacherEmail && !teacherId) {
    problems.push({
      code: "TEACHER_ID_REQUIRED_FOR_EMAIL",
      message: "IdentificacionDocente es obligatoria cuando se informa EmailInstitucionalDocente."
    });
  } else if (teacherEmail && !validEmail(teacherEmail)) {
    problems.push({ code: "TEACHER_EMAIL_INVALID", message: "EmailInstitucionalDocente no tiene un formato válido." });
  }

  return {
    row: {
      periodId,
      studentId,
      studentCode,
      studentFirstName: normalized(record, headers.studentFirstName),
      studentLastName: normalized(record, headers.studentLastName),
      studentEmail,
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

const fieldLabels: Record<string, string> = {
  studentCode: "código de estudiante",
  studentFirstName: "nombres del estudiante",
  studentLastName: "apellidos del estudiante",
  studentEmail: "correo institucional del estudiante",
  firstName: "nombres del docente",
  lastName: "apellidos del docente",
  institutionalEmail: "correo institucional",
  internalCode: "código interno",
  courseName: "nombre de la asignatura",
  courseAlias: "sinónimo de la asignatura",
  courseCode: "código de asignatura",
  groupNumber: "número de grupo",
  teacherId: "identificación docente",
  schedule: "horario",
  shift: "jornada",
  courseStatus: "estado de matrícula"
};

const describeFields = (fields: ReadonlySet<string>): string =>
  [...fields].map((field) => fieldLabels[field] ?? field).join(", ");

export const buildAcademicLoadPlan = async (
  records: AsyncIterable<InstitutionalCsvRecord>
): Promise<AcademicLoadPlan> => {
  const issues = new Map<string, AcademicLoadIssue>();
  const rejectedRowNumbers = new Set<number>();
  const periods = new Map<string, number>();
  const students = new Map<string, EntityBucket>();
  const teachers = new Map<string, EntityBucket>();
  const courses = new Map<string, EntityBucket>();
  const groups = new Map<string, EntityBucket>();
  const enrollments = new Map<string, EntityBucket>();
  let sourceRows = 0;
  let duplicateRows = 0;
  const badStudents = new Set<string>();
  const badTeachers = new Set<string>();
  const badCourses = new Set<string>();
  const badGroups = new Set<string>();
  const badEnrollments = new Set<string>();

  const addIssue = (
    issue: Omit<AcademicLoadIssue, "issueKey">,
    key: string
  ): void => {
    const issueKey = `${issue.scope}:${issue.code}:${key}`;
    if (!issues.has(issueKey)) issues.set(issueKey, { ...issue, issueKey });
  };

  for await (const record of records) {
    sourceRows += 1;
    const rowNumber = sourceRows + 1;
    const { row, problems } = normalizeRow(record);
    if (row.periodId) periods.set(row.periodId, (periods.get(row.periodId) ?? 0) + 1);
    if (problems.length > 0) {
      rejectedRowNumbers.add(rowNumber);
      for (const problem of problems) {
        addIssue({
          severity: "error",
          scope: "row",
          entityType: "file",
          entityKey: { rowNumber: String(rowNumber) },
          rowNumber,
          affectedRows: 1,
          code: problem.code,
          message: problem.message,
          details: {}
        }, `${rowNumber}:${problem.code}`);
      }
      continue;
    }

    addToBucket(students, entityKey(row.studentId), { studentId: row.studentId }, rowNumber, {
      studentCode: row.studentCode,
      studentFirstName: row.studentFirstName,
      studentLastName: row.studentLastName,
      studentEmail: row.studentEmail
    });
    if (row.teacherId) {
      addToBucket(teachers, entityKey(row.teacherId), { teacherId: row.teacherId }, rowNumber, {
        firstName: row.teacherFirstName,
        lastName: row.teacherLastName,
        institutionalEmail: row.teacherEmail
      });
    }
    addToBucket(courses, entityKey(row.courseCode), { courseCode: row.courseCode }, rowNumber, {
      internalCode: row.internalCode,
      courseName: row.courseName,
      courseAlias: row.courseAlias
    });
    const groupKey = entityKey(row.periodId, row.groupId);
    addToBucket(groups, groupKey, { periodId: row.periodId, groupId: row.groupId }, rowNumber, {
      courseCode: row.courseCode,
      groupNumber: row.groupNumber,
      teacherId: row.teacherId,
      teacherFirstName: row.teacherId ? "" : row.teacherFirstName,
      teacherLastName: row.teacherId ? "" : row.teacherLastName,
      teacherEmail: row.teacherId ? "" : row.teacherEmail,
      shift: row.shift,
      schedule: row.schedule
    }, new Set(["schedule"]));
    const enrollmentKey = entityKey(row.periodId, row.groupId, row.studentId);
    addToBucket(enrollments, enrollmentKey, {
      periodId: row.periodId,
      groupId: row.groupId,
      studentId: row.studentId
    }, rowNumber, { courseStatus: row.courseStatus });
  }

  const addEntityIssue = (
    entity: AcademicLoadEntityType,
    bucket: EntityBucket,
    code: string,
    message: string,
    fields: ReadonlySet<string> = bucket.conflicts
  ): void => {
    addIssue({
      severity: "error",
      scope: "entity",
      entityType: entity,
      entityKey: bucket.entityKey,
      rowNumber: bucket.rowNumbers[0] ?? null,
      affectedRows: bucket.rowNumbers.length,
      code,
      message,
      details: {
        fields: [...fields],
        sampleRows: bucket.rowNumbers.slice(0, 5),
        additionalRows: Math.max(0, bucket.rowNumbers.length - 5)
      }
    }, `${entity}:${bucket.key}`);
  };

  for (const bucket of students.values()) {
    if (bucket.conflicts.size === 0) continue;
    badStudents.add(bucket.key);
    for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
    addEntityIssue("student", bucket, "STUDENT_DATA_CONFLICT",
      `La identificación del estudiante tiene valores discrepantes en ${describeFields(bucket.conflicts)}.`);
  }
  for (const bucket of teachers.values()) {
    if (bucket.conflicts.size === 0) continue;
    badTeachers.add(bucket.key);
    for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
    addEntityIssue("teacher", bucket, "TEACHER_DATA_CONFLICT",
      `La identificación docente tiene valores discrepantes en ${describeFields(bucket.conflicts)}.`);
  }

  const teacherIdsByEmail = new Map<string, Set<string>>();
  for (const bucket of teachers.values()) {
    const email = bucket.values.get("institutionalEmail");
    if (!email) continue;
    const ids = teacherIdsByEmail.get(email) ?? new Set<string>();
    ids.add(bucket.entityKey.teacherId ?? "");
    teacherIdsByEmail.set(email, ids);
  }
  const conflictingTeacherEmails = new Set<string>();
  for (const [email, ids] of teacherIdsByEmail) {
    if (ids.size < 2) continue;
    conflictingTeacherEmails.add(email);
    const affected = [...ids].flatMap((id) => teachers.get(entityKey(id))?.rowNumbers ?? []);
    for (const rowNumber of affected) rejectedRowNumbers.add(rowNumber);
    addIssue({
      severity: "error",
      scope: "entity",
      entityType: "teacher",
      entityKey: { institutionalEmail: email },
      rowNumber: affected[0] ?? null,
      affectedRows: affected.length,
      code: "TEACHER_EMAIL_SHARED",
      message: "Un correo institucional docente está asociado a más de una identificación.",
      details: { sampleRows: affected.slice(0, 5), additionalRows: Math.max(0, affected.length - 5) }
    }, `teacher-email:${email}`);
    for (const id of ids) badTeachers.add(entityKey(id));
  }

  for (const bucket of courses.values()) {
    if (bucket.conflicts.size === 0) continue;
    badCourses.add(bucket.key);
    for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
    addEntityIssue("course", bucket, "COURSE_DATA_CONFLICT",
      `El código de asignatura tiene valores discrepantes en ${describeFields(bucket.conflicts)}.`);
  }
  for (const bucket of groups.values()) {
    if (bucket.conflicts.size === 0) continue;
    badGroups.add(bucket.key);
    for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
    const code = bucket.conflicts.has("teacherId") ? "TEACHER_ASSIGNMENT_CONFLICT" : "GROUP_DATA_CONFLICT";
    const message = code === "TEACHER_ASSIGNMENT_CONFLICT"
      ? "El grupo tiene más de una identificación docente."
      : `El grupo tiene valores discrepantes en ${describeFields(bucket.conflicts)}.`;
    addEntityIssue("group", bucket, code, message);
  }
  for (const bucket of groups.values()) {
    if (bucket.warnings.size === 0) continue;
    addIssue({
      severity: "warning",
      scope: "entity",
      entityType: "group",
      entityKey: bucket.entityKey,
      rowNumber: bucket.rowNumbers[0] ?? null,
      affectedRows: bucket.rowNumbers.length,
      code: "GROUP_SCHEDULE_VARIATION",
      message: "Las filas informan horarios diferentes; se conserva el primer horario no vacío del CSV.",
      details: { fields: [...bucket.warnings], sampleRows: bucket.rowNumbers.slice(0, 5) }
    }, `group-schedule:${bucket.key}`);
  }
  for (const bucket of enrollments.values()) {
    if (bucket.conflicts.size > 0) {
      badEnrollments.add(bucket.key);
      for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
      addEntityIssue("enrollment", bucket, "ENROLLMENT_STATUS_CONFLICT",
        "La misma matrícula tiene estados distintos en el archivo.");
    } else if (bucket.rowNumbers.length > 1) {
      duplicateRows += bucket.rowNumbers.length - 1;
      addIssue({
        severity: "warning",
        scope: "entity",
        entityType: "enrollment",
        entityKey: bucket.entityKey,
        rowNumber: bucket.rowNumbers[0] ?? null,
        affectedRows: bucket.rowNumbers.length,
        code: "DUPLICATE_ENROLLMENT_ROWS",
        message: "La matrícula aparece repetida con el mismo estado; se procesa una sola vez.",
        details: { duplicateRows: bucket.rowNumbers.length - 1, sampleRows: bucket.rowNumbers.slice(0, 5) }
      }, `duplicate-enrollment:${bucket.key}`);
    }
  }

  const schedulesByGroup = new Map<string, string>();
  const teacherEmailsById = new Map<string, string>();
  for (const bucket of teachers.values()) {
    teacherEmailsById.set(bucket.entityKey.teacherId ?? "", bucket.values.get("institutionalEmail") ?? "");
  }
  const periodIds = [...periods.keys()];
  if (periodIds.length > 1) {
    rejectedRowNumbers.clear();
    for (let rowNumber = 2; rowNumber <= sourceRows + 1; rowNumber += 1) rejectedRowNumbers.add(rowNumber);
    addIssue({
      severity: "error",
      scope: "file",
      entityType: "file",
      entityKey: {},
      rowNumber: null,
      affectedRows: sourceRows,
      code: "MIXED_PERIODS",
      message: "El archivo contiene más de un período académico; carga un archivo por período.",
      details: { periodCount: periodIds.length }
    }, "mixed-periods");
  }

  for (const [key, bucket] of groups) {
    const schedule = bucket.values.get("schedule");
    if (schedule) schedulesByGroup.set(key, schedule);
  }

  for (const bucket of groups.values()) {
    const courseKey = entityKey(bucket.values.get("courseCode") ?? "");
    const teacherId = bucket.values.get("teacherId") ?? "";
    const teacherKey = entityKey(teacherId);
    if (badCourses.has(courseKey) || (teacherId && badTeachers.has(teacherKey))) {
      badGroups.add(bucket.key);
      for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
      addEntityIssue("group", bucket, "GROUP_REFERENCE_CONFLICT",
        "El grupo depende de una asignatura o docente con datos contradictorios.", new Set());
    }
  }
  for (const bucket of enrollments.values()) {
    const studentKey = entityKey(bucket.entityKey.studentId ?? "");
    const groupKey = entityKey(bucket.entityKey.periodId ?? "", bucket.entityKey.groupId ?? "");
    if (badStudents.has(studentKey) || badGroups.has(groupKey)) {
      badEnrollments.add(bucket.key);
      for (const rowNumber of bucket.rowNumbers) rejectedRowNumbers.add(rowNumber);
      addEntityIssue("enrollment", bucket, "ENROLLMENT_REFERENCE_CONFLICT",
        "La matrícula depende de un estudiante o grupo con datos contradictorios.", new Set());
    }
  }

  const validStudents = [...students.values()].filter((bucket) => !badStudents.has(bucket.key)).map((bucket) => ({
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
    .filter((bucket) => !badTeachers.has(bucket.key))
    .map((bucket) => ({
      teacherId: bucket.entityKey.teacherId ?? "",
      firstName: bucket.values.get("firstName") ?? "",
      lastName: bucket.values.get("lastName") ?? "",
      institutionalEmail: bucket.values.get("institutionalEmail") ?? "",
      sourceRows: bucket.rowNumbers.length,
      firstRowNumber: bucket.rowNumbers[0] ?? 0,
      rowNumbers: bucket.rowNumbers
    }));
  const validCourses = [...courses.values()].filter((bucket) => !badCourses.has(bucket.key)).map((bucket) => ({
    courseCode: bucket.entityKey.courseCode ?? "",
    internalCode: bucket.values.get("internalCode") ?? "",
    courseName: bucket.values.get("courseName") ?? "",
    courseAlias: bucket.values.get("courseAlias") ?? "",
    sourceRows: bucket.rowNumbers.length,
    firstRowNumber: bucket.rowNumbers[0] ?? 0,
    rowNumbers: bucket.rowNumbers
  }));
  const validGroups = [...groups.values()]
    .filter((bucket) => !badGroups.has(bucket.key))
    .map((bucket) => {
      const teacherId = bucket.values.get("teacherId") ?? "";
      const teacher = teacherId ? teachers.get(entityKey(teacherId)) : undefined;
      return {
        periodId: bucket.entityKey.periodId ?? "",
        groupId: bucket.entityKey.groupId ?? "",
        courseCode: bucket.values.get("courseCode") ?? "",
        groupNumber: bucket.values.get("groupNumber") ?? "",
        teacherId: teacherId || null,
        teacherFirstName: teacher?.values.get("firstName") ?? bucket.values.get("teacherFirstName") ?? "",
        teacherLastName: teacher?.values.get("lastName") ?? bucket.values.get("teacherLastName") ?? "",
        teacherEmail: teacherEmailsById.get(teacherId) ?? bucket.values.get("teacherEmail") ?? "",
        schedule: schedulesByGroup.get(bucket.key) ?? "",
        shift: bucket.values.get("shift") ?? "",
        sourceRows: bucket.rowNumbers.length,
        firstRowNumber: bucket.rowNumbers[0] ?? 0,
        rowNumbers: bucket.rowNumbers
      };
    });
  const validEnrollments = [...enrollments.values()]
    .filter((bucket) => !badEnrollments.has(bucket.key))
    .filter((bucket) => {
      const studentKey = entityKey(bucket.entityKey.studentId ?? "");
      const groupKey = entityKey(bucket.entityKey.periodId ?? "", bucket.entityKey.groupId ?? "");
      return !badStudents.has(studentKey) && !badGroups.has(groupKey);
    })
    .map((bucket) => ({
      periodId: bucket.entityKey.periodId ?? "",
      groupId: bucket.entityKey.groupId ?? "",
      studentId: bucket.entityKey.studentId ?? "",
      courseStatus: (bucket.values.get("courseStatus") ?? "matriculada") as "matriculada" | "cancelada",
      sourceRows: bucket.rowNumbers.length,
      firstRowNumber: bucket.rowNumbers[0] ?? 0,
      rowNumbers: bucket.rowNumbers
    }));

  const rejectedEntities: Record<AcademicLoadEntityType, number> = {
    student: students.size - validStudents.length,
    teacher: teachers.size - validTeachers.length,
    course: courses.size - validCourses.length,
    group: groups.size - validGroups.length,
    enrollment: enrollments.size - validEnrollments.length,
    file: 0
  };

  if (sourceRows === 0) {
    addIssue({
      severity: "error",
      scope: "file",
      entityType: "file",
      entityKey: {},
      rowNumber: null,
      affectedRows: 0,
      code: "CSV_EMPTY",
      message: "El archivo no contiene filas académicas.",
      details: {}
    }, "empty-file");
  }

  return {
    periodId: periodIds.length === 1 ? periodIds[0] ?? null : null,
    sourceRows,
    acceptedRows: Math.max(0, sourceRows - rejectedRowNumbers.size),
    rejectedRows: rejectedRowNumbers.size,
    duplicateRows,
    issues: [...issues.values()],
    students: validStudents,
    teachers: validTeachers,
    courses: validCourses,
    groups: validGroups,
    enrollments: validEnrollments,
    rejectedEntities
  };
};
