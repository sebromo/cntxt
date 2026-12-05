import type { Client } from "pg";
import type { BackendEnv } from "./env";
import { HttpError } from "./errors";
import { withClient } from "./db/postgres";

export type AcademicEntity = "teacher" | "student" | "course" | "group" | "enrollment";
export type AcademicEntityKey = Record<string, string>;
export type AcademicFields = Record<string, string>;

const allowedFields: Record<AcademicEntity, Set<string>> = {
  teacher: new Set(["first_name", "last_name", "institutional_email"]),
  student: new Set(["first_name", "last_name", "institutional_email"]),
  course: new Set(["course_name", "course_alias"]),
  group: new Set(["teacher_id", "schedule", "shift"]),
  enrollment: new Set(["course_status"])
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const entities = new Set<AcademicEntity>(["teacher", "student", "course", "group", "enrollment"]);

export const isAcademicEntity = (value: string): value is AcademicEntity => entities.has(value as AcademicEntity);

export const isAcademicAdmin = async (env: BackendEnv, authUserId: string): Promise<boolean> => {
  if (!authUserId) return false;
  return withClient(env, async (client) => {
    const result = await client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
    return Boolean(result.rowCount);
  });
};

const boundedInteger = (value: number, fallback: number, maximum: number): number =>
  Number.isInteger(value) ? Math.min(Math.max(value, 0), maximum) : fallback;

export const listAcademicRecords = async (
  env: BackendEnv,
  entity: AcademicEntity,
  search: string,
  period: string,
  limit = 50,
  offset = 0
): Promise<{ total: number; records: Array<Record<string, unknown>> }> =>
  withClient(env, async (client) => {
    const pageSize = Math.min(Math.max(boundedInteger(limit, 50, 100), 1), 100);
    const pageOffset = boundedInteger(offset, 0, 1_000_000);
    const criterion = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const queries: Record<AcademicEntity, { sql: string; values: unknown[] }> = {
      teacher: {
        sql: `SELECT count(*) OVER()::integer AS total, t.teacher_id AS id,
          coalesce(f.override_value, t.teacher_first_name) AS first_name,
          coalesce(l.override_value, t.teacher_last_name) AS last_name,
          coalesce(e.override_value, t.teacher_email_institutional) AS institutional_email,
          t.active
        FROM cntxt.teachers t
        LEFT JOIN cntxt.academic_overrides f ON f.entity_type = 'teacher' AND f.entity_id = t.teacher_id AND f.field_name = 'first_name'
        LEFT JOIN cntxt.academic_overrides l ON l.entity_type = 'teacher' AND l.entity_id = t.teacher_id AND l.field_name = 'last_name'
        LEFT JOIN cntxt.academic_overrides e ON e.entity_type = 'teacher' AND e.entity_id = t.teacher_id AND e.field_name = 'institutional_email'
        WHERE t.teacher_id ILIKE $1 ESCAPE '\\' OR coalesce(f.override_value, t.teacher_first_name) ILIKE $1 ESCAPE '\\'
          OR coalesce(l.override_value, t.teacher_last_name) ILIKE $1 ESCAPE '\\'
          OR coalesce(e.override_value, t.teacher_email_institutional) ILIKE $1 ESCAPE '\\'
        ORDER BY t.teacher_id LIMIT $2 OFFSET $3`,
        values: [criterion, pageSize, pageOffset]
      },
      student: {
        sql: `SELECT count(*) OVER()::integer AS total, s.student_id AS id,
          coalesce(f.override_value, s.student_first_name) AS first_name,
          coalesce(l.override_value, s.student_last_name) AS last_name,
          s.student_email_institutional AS institutional_email
        FROM cntxt.students s
        LEFT JOIN cntxt.academic_overrides f ON f.entity_type = 'student' AND f.entity_id = s.student_id AND f.field_name = 'first_name'
        LEFT JOIN cntxt.academic_overrides l ON l.entity_type = 'student' AND l.entity_id = s.student_id AND l.field_name = 'last_name'
        WHERE s.student_id ILIKE $1 ESCAPE '\\' OR coalesce(f.override_value, s.student_first_name) ILIKE $1 ESCAPE '\\'
          OR coalesce(l.override_value, s.student_last_name) ILIKE $1 ESCAPE '\\'
        ORDER BY s.student_id LIMIT $2 OFFSET $3`,
        values: [criterion, pageSize, pageOffset]
      },
      course: {
        sql: `SELECT count(*) OVER()::integer AS total, c.course_code AS id, c.internal_code,
          coalesce(n.override_value, c.course_name) AS course_name,
          coalesce(a.override_value, c.course_alias) AS course_alias, c.active
        FROM cntxt.courses c
        LEFT JOIN cntxt.academic_overrides n ON n.entity_type = 'course' AND n.entity_id = c.course_code AND n.field_name = 'course_name'
        LEFT JOIN cntxt.academic_overrides a ON a.entity_type = 'course' AND a.entity_id = c.course_code AND a.field_name = 'course_alias'
        WHERE c.course_code ILIKE $1 ESCAPE '\\' OR c.internal_code ILIKE $1 ESCAPE '\\'
          OR coalesce(n.override_value, c.course_name) ILIKE $1 ESCAPE '\\'
        ORDER BY c.course_code LIMIT $2 OFFSET $3`,
        values: [criterion, pageSize, pageOffset]
      },
      group: {
        sql: `SELECT count(*) OVER()::integer AS total, g.period_id AS period, g.group_id AS id,
          g.course_code, g.group_number,
          coalesce(t.override_value, g.teacher_id, '') AS teacher_id,
          coalesce(s.override_value, g.schedule) AS schedule,
          coalesce(h.override_value, g.shift) AS shift, g.active
        FROM cntxt.academic_groups g
        LEFT JOIN cntxt.academic_overrides t ON t.entity_type = 'group' AND t.period_id = g.period_id AND t.entity_id = g.group_id AND t.field_name = 'teacher_id'
        LEFT JOIN cntxt.academic_overrides s ON s.entity_type = 'group' AND s.period_id = g.period_id AND s.entity_id = g.group_id AND s.field_name = 'schedule'
        LEFT JOIN cntxt.academic_overrides h ON h.entity_type = 'group' AND h.period_id = g.period_id AND h.entity_id = g.group_id AND h.field_name = 'shift'
        WHERE g.period_id = $1 AND (g.group_id ILIKE $2 ESCAPE '\\' OR g.course_code ILIKE $2 ESCAPE '\\')
        ORDER BY g.course_code, g.group_number LIMIT $3 OFFSET $4`,
        values: [period, criterion, pageSize, pageOffset]
      },
      enrollment: {
        sql: `SELECT count(*) OVER()::integer AS total, e.period_id AS period, e.group_id,
          e.student_id, coalesce(o.override_value, e.course_status) AS course_status,
          coalesce(o.override_value, nullif(e.course_status, ''),
            CASE WHEN e.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada' AS active
        FROM cntxt.enrollments e
        LEFT JOIN cntxt.academic_overrides o ON o.entity_type = 'enrollment' AND o.period_id = e.period_id
          AND o.entity_id = e.group_id AND o.related_id = e.student_id AND o.field_name = 'course_status'
        WHERE e.period_id = $1 AND (e.group_id ILIKE $2 ESCAPE '\\' OR e.student_id ILIKE $2 ESCAPE '\\')
        ORDER BY e.group_id, e.student_id LIMIT $3 OFFSET $4`,
        values: [period, criterion, pageSize, pageOffset]
      }
    };
    const result = await client.query(queries[entity].sql, queries[entity].values);
    return { total: result.rows[0]?.total ?? 0, records: result.rows };
  });

const requireKey = (key: AcademicEntityKey, name: string): string => {
  const value = text(key[name]);
  if (!value || value.length > 200)
    throw new HttpError(
      422,
      "INVALID_ENTITY_KEY",
      `La clave ${name} es obligatoria y no puede superar 200 caracteres.`
    );
  return value;
};

const validateFields = (entity: AcademicEntity, fields: AcademicFields): Array<[string, string]> => {
  const entries = Object.entries(fields);
  if (!entries.length) throw new HttpError(422, "EMPTY_UPDATE", "Indica al menos un campo que quieras cambiar.");
  const allowed = allowedFields[entity];
  if (
    entries.some(([fieldName, value]) => !allowed.has(fieldName) || typeof value !== "string" || value.length > 1000)
  ) {
    throw new HttpError(422, "INVALID_FIELDS", "Los campos o valores enviados no están permitidos.");
  }
  return entries.map(([fieldName, value]) => [fieldName, value.trim()]);
};

const validateFieldValue = async (
  client: Client,
  entity: AcademicEntity,
  fieldName: string,
  value: string
): Promise<void> => {
  if (
    entity === "teacher" &&
    fieldName === "institutional_email" &&
    value &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  ) {
    throw new HttpError(422, "INVALID_EMAIL", "El correo institucional no tiene un formato válido.");
  }
  if (entity === "teacher" && fieldName === "institutional_email" && value && value !== value.toLowerCase()) {
    throw new HttpError(422, "INVALID_EMAIL", "Guarda el correo institucional normalizado en minúsculas.");
  }
  if (entity === "group" && fieldName === "teacher_id" && value) {
    const teacher = await client.query("SELECT 1 FROM cntxt.teachers WHERE teacher_id = $1", [value]);
    if (!teacher.rowCount) throw new HttpError(422, "TEACHER_NOT_FOUND", "El docente seleccionado no existe.");
  }
  if (entity === "enrollment" && fieldName === "course_status" && value !== "matriculada" && value !== "cancelada") {
    throw new HttpError(422, "INVALID_ENROLLMENT_STATUS", "El estado debe ser matriculada o cancelada.");
  }
};

const sourceValue = async (
  client: Client,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fieldName: string
): Promise<string> => {
  const sourceColumn: Record<AcademicEntity, Record<string, string>> = {
    teacher: {
      first_name: "teacher_first_name",
      last_name: "teacher_last_name",
      institutional_email: "teacher_email_institutional"
    },
    student: {
      first_name: "student_first_name",
      last_name: "student_last_name",
      institutional_email: "student_email_institutional"
    },
    course: { course_name: "course_name", course_alias: "course_alias" },
    group: { teacher_id: "teacher_id", schedule: "schedule", shift: "shift" },
    enrollment: { course_status: "course_status" }
  };
  const column = sourceColumn[entity][fieldName];
  if (!column) throw new HttpError(422, "INVALID_FIELDS", "El campo no está permitido para esta entidad.");
  const table = {
    teacher: "teachers",
    student: "students",
    course: "courses",
    group: "academic_groups",
    enrollment: "enrollments"
  }[entity];
  const where = {
    teacher: "teacher_id = $1",
    student: "student_id = $1",
    course: "course_code = $1",
    group: "period_id = $1 AND group_id = $2",
    enrollment: "period_id = $1 AND group_id = $2 AND student_id = $3"
  }[entity];
  const params =
    entity === "group" || entity === "enrollment"
      ? [
          requireKey(key, "period_id"),
          requireKey(key, "group_id"),
          ...(entity === "enrollment" ? [requireKey(key, "student_id")] : [])
        ]
      : [requireKey(key, entity === "teacher" ? "teacher_id" : entity === "student" ? "student_id" : "course_code")];
  const result = await client.query<{ value: string | null }>(
    `SELECT ${column} AS value FROM cntxt.${table} WHERE ${where}`,
    params
  );
  if (!result.rowCount) throw new HttpError(404, "ENTITY_NOT_FOUND", "El registro académico no existe.");
  return result.rows[0]?.value ?? "";
};

const upsertOverride = async (
  client: Client,
  actor: string,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fieldName: string,
  value: string
): Promise<void> => {
  const periodId = entity === "group" || entity === "enrollment" ? requireKey(key, "period_id") : "";
  const entityId = requireKey(
    key,
    entity === "teacher"
      ? "teacher_id"
      : entity === "student"
        ? "student_id"
        : entity === "course"
          ? "course_code"
          : "group_id"
  );
  const relatedId = entity === "enrollment" ? requireKey(key, "student_id") : "";
  const oldValue = await sourceValue(client, entity, key, fieldName);
  const previous = await client.query<{ override_value: string }>(
    `
    SELECT override_value FROM cntxt.academic_overrides
    WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5
  `,
    [entity, periodId, entityId, relatedId, fieldName]
  );
  const previousValue = previous.rows[0]?.override_value ?? oldValue;
  if (previousValue === value) return;
  await client.query(
    `
    INSERT INTO cntxt.academic_overrides
      (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (entity_type, period_id, entity_id, related_id, field_name)
    DO UPDATE SET override_value = EXCLUDED.override_value, updated_by = EXCLUDED.updated_by, updated_at = now()
  `,
    [entity, periodId, entityId, relatedId, fieldName, value, actor]
  );
  await client.query(
    `
    INSERT INTO cntxt.academic_admin_audit
      (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
    VALUES ($1, 'override_set', $2, $3::jsonb, $4, $5, $6)
  `,
    [actor, entity, JSON.stringify(key), fieldName, previousValue, value]
  );
};

const createRecord = async (
  client: Client,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fields: AcademicFields
): Promise<void> => {
  switch (entity) {
    case "teacher": {
      const teacherId = requireKey(key, "teacher_id");
      const email = text(fields.institutional_email);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new HttpError(422, "INVALID_EMAIL", "El correo institucional no tiene un formato válido.");
      if (email && email !== email.toLowerCase())
        throw new HttpError(422, "INVALID_EMAIL", "Guarda el correo institucional normalizado en minúsculas.");
      await client.query(
        `INSERT INTO cntxt.teachers
        (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name)
        VALUES ($1, $2, $3, $4)`,
        [teacherId, email, text(fields.first_name), text(fields.last_name)]
      );
      break;
    }
    case "student": {
      const email = text(fields.institutional_email);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new HttpError(422, "INVALID_EMAIL", "El correo institucional no tiene un formato válido.");
      if (email && email !== email.toLowerCase())
        throw new HttpError(422, "INVALID_EMAIL", "Guarda el correo institucional normalizado en minúsculas.");
      await client.query(
        `INSERT INTO cntxt.students (student_id, student_first_name, student_last_name, student_email_institutional)
        VALUES ($1, $2, $3, $4)`,
        [requireKey(key, "student_id"), text(fields.first_name), text(fields.last_name), email]
      );
      break;
    }
    case "course":
      await client.query(
        `INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias)
        VALUES ($1, $2, $3, $4)`,
        [
          requireKey(key, "course_code"),
          text(fields.internal_code),
          text(fields.course_name),
          text(fields.course_alias)
        ]
      );
      break;
    case "group": {
      const period = requireKey(key, "period_id");
      await client.query("INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO NOTHING", [
        period
      ]);
      await client.query(
        `INSERT INTO cntxt.academic_groups
        (period_id, group_id, course_code, teacher_id, group_number, schedule, shift)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          period,
          requireKey(key, "group_id"),
          requireKey(fields, "course_code"),
          text(fields.teacher_id) || null,
          requireKey(fields, "group_number"),
          text(fields.schedule),
          text(fields.shift)
        ]
      );
      break;
    }
    case "enrollment": {
      const period = requireKey(key, "period_id");
      const status = text(fields.course_status);
      if (status !== "matriculada" && status !== "cancelada")
        throw new HttpError(422, "INVALID_ENROLLMENT_STATUS", "El estado debe ser matriculada o cancelada.");
      await client.query(
        `INSERT INTO cntxt.enrollments (period_id, group_id, student_id, course_status, active)
        VALUES ($1, $2, $3, $4, $5)`,
        [period, requireKey(key, "group_id"), requireKey(key, "student_id"), status, status === "matriculada"]
      );
      break;
    }
  }
};

const keyForAudit = (entity: AcademicEntity, key: AcademicEntityKey): AcademicEntityKey => {
  switch (entity) {
    case "teacher":
      return { teacher_id: requireKey(key, "teacher_id") };
    case "student":
      return { student_id: requireKey(key, "student_id") };
    case "course":
      return { course_code: requireKey(key, "course_code") };
    case "group":
      return { period_id: requireKey(key, "period_id"), group_id: requireKey(key, "group_id") };
    case "enrollment":
      return {
        period_id: requireKey(key, "period_id"),
        group_id: requireKey(key, "group_id"),
        student_id: requireKey(key, "student_id")
      };
  }
};

export const writeAcademicRecord = async (
  env: BackendEnv,
  actorUserId: string,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fields: AcademicFields,
  create: boolean
): Promise<void> => {
  await withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const auditKey = keyForAudit(entity, key);
      if (create) {
        await createRecord(client, entity, auditKey, fields);
        await client.query(
          `
          INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
          VALUES ($1, 'record_created', $2, $3::jsonb, $4)
        `,
          [actorUserId, entity, JSON.stringify(auditKey), JSON.stringify(fields)]
        );
      } else {
        const entries = validateFields(entity, fields);
        for (const [fieldName, value] of entries) {
          await validateFieldValue(client, entity, fieldName, value);
          await upsertOverride(client, actorUserId, entity, auditKey, fieldName, value);
        }
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof HttpError) throw error;
      const databaseError = error as { code?: string };
      if (databaseError.code === "23503" || databaseError.code === "23514") {
        throw new HttpError(
          422,
          "ACADEMIC_INTEGRITY_ERROR",
          "El registro no cumple las relaciones académicas vigentes."
        );
      }
      if (databaseError.code === "23505")
        throw new HttpError(409, "ACADEMIC_RECORD_EXISTS", "Ya existe un registro con esa clave.");
      throw error;
    }
  });
};

export const removeAcademicOverride = async (
  env: BackendEnv,
  actorUserId: string,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fieldName: string
): Promise<void> => {
  if (!allowedFields[entity].has(fieldName))
    throw new HttpError(422, "INVALID_FIELDS", "El campo no permite correcciones locales.");
  await withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const auditKey = keyForAudit(entity, key);
      const periodId = entity === "group" || entity === "enrollment" ? requireKey(auditKey, "period_id") : "";
      const entityId = requireKey(
        auditKey,
        entity === "teacher"
          ? "teacher_id"
          : entity === "student"
            ? "student_id"
            : entity === "course"
              ? "course_code"
              : "group_id"
      );
      const relatedId = entity === "enrollment" ? requireKey(auditKey, "student_id") : "";
      const existing = await client.query<{ override_value: string }>(
        `
        SELECT override_value FROM cntxt.academic_overrides
        WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5
        FOR UPDATE
      `,
        [entity, periodId, entityId, relatedId, fieldName]
      );
      const row = existing.rows[0];
      if (!row) throw new HttpError(404, "OVERRIDE_NOT_FOUND", "No existe una corrección local para ese campo.");
      await client.query(
        `DELETE FROM cntxt.academic_overrides
        WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5`,
        [entity, periodId, entityId, relatedId, fieldName]
      );
      await client.query(
        `INSERT INTO cntxt.academic_admin_audit
        (actor_user_id, action, entity_type, entity_key, field_name, old_value)
        VALUES ($1, 'override_removed', $2, $3::jsonb, $4, $5)`,
        [actorUserId, entity, JSON.stringify(auditKey), fieldName, row.override_value]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
};

export const adminAuditHistory = async (
  env: BackendEnv,
  limit = 50,
  offset = 0
): Promise<{ total: number; rows: Array<Record<string, unknown>> }> =>
  withClient(env, async (client) => {
    const result = await client.query(
      `
      SELECT count(*) OVER()::integer AS total, audit_id AS id, actor_user_id AS actor,
        action, entity_type AS entity, entity_key AS key, field_name AS field,
        old_value AS old, new_value AS new, created_at AS "createdAt"
      FROM cntxt.academic_admin_audit
      ORDER BY audit_id DESC
      LIMIT $1 OFFSET $2
    `,
      [Math.min(Math.max(limit, 1), 100), Math.max(offset, 0)]
    );
    return { total: result.rows[0]?.total ?? 0, rows: result.rows };
  });

export const academicIdentityOptions = async (
  env: BackendEnv
): Promise<{
  teachers: Array<Record<string, unknown>>;
  identities: Array<Record<string, unknown>>;
}> =>
  withClient(env, async (client) => {
    const [teachers, identities] = await Promise.all([
      client.query(`
      SELECT t.teacher_id AS id, t.teacher_first_name AS first_name, t.teacher_last_name AS last_name,
        t.teacher_email_institutional AS institutional_email, link.auth_user_id
      FROM cntxt.teachers t
      LEFT JOIN cntxt.teacher_auth_links link ON link.teacher_id = t.teacher_id
      WHERE t.active
      ORDER BY t.teacher_last_name, t.teacher_first_name, t.teacher_id
      LIMIT 1000
    `),
      client.query(`
      SELECT DISTINCT u.id, u.email, u.name
      FROM cntxt."user" u
      JOIN cntxt.account a ON a."userId" = u.id
      LEFT JOIN cntxt.teacher_auth_links link ON link.auth_user_id = u.id
      WHERE u."emailVerified" = true AND a."providerId" IN ('google', 'credential')
        AND link.auth_user_id IS NULL
      ORDER BY u.email
      LIMIT 1000
    `)
    ]);
    return { teachers: teachers.rows, identities: identities.rows };
  });

export const linkTeacherAuthIdentity = async (
  env: BackendEnv,
  actorUserId: string,
  teacherId: string,
  authUserId: string
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const teacher = await client.query("SELECT 1 FROM cntxt.teachers WHERE teacher_id = $1 AND active", [teacherId]);
      if (!teacher.rowCount) throw new HttpError(404, "TEACHER_NOT_FOUND", "El docente activo no existe.");
      const identity = await client.query<{ provider_id: string; provider_subject: string }>(
        `
      SELECT "providerId" AS provider_id, "accountId" AS provider_subject
      FROM cntxt.account
      WHERE "userId" = $1 AND "providerId" IN ('google', 'credential')
      ORDER BY CASE WHEN "providerId" = 'google' THEN 0 ELSE 1 END
      LIMIT 1
    `,
        [authUserId]
      );
      if (!identity.rowCount)
        throw new HttpError(
          422,
          "VERIFIED_IDENTITY_REQUIRED",
          "La cuenta debe tener una identidad institucional verificada."
        );
      const verified = await client.query<{ email: string }>(
        'SELECT email FROM cntxt."user" WHERE id = $1 AND "emailVerified" = true',
        [authUserId]
      );
      if (!verified.rowCount)
        throw new HttpError(422, "VERIFIED_IDENTITY_REQUIRED", "La cuenta no existe o su correo no está verificado.");

      const previous = await client.query<{ teacher_id: string; auth_user_id: string }>(
        `
      SELECT teacher_id, auth_user_id FROM cntxt.teacher_auth_links
      WHERE teacher_id = $1 OR auth_user_id = $2
      FOR UPDATE
    `,
        [teacherId, authUserId]
      );
      const existing = previous.rows[0];
      if (existing) {
        if (existing.teacher_id === teacherId && existing.auth_user_id === authUserId) {
          await client.query("COMMIT");
          return;
        }
        throw new HttpError(
          409,
          "TEACHER_IDENTITY_CONFLICT",
          "El docente o la cuenta ya tiene otra asociación verificada."
        );
      }

      const identityRow = identity.rows[0];
      const providerIssuer =
        identityRow?.provider_id === "google" ? "https://accounts.google.com" : "urn:cntxt:better-auth";
      const providerSubject = identityRow?.provider_id === "google" ? identityRow.provider_subject : authUserId;
      await client.query(
        `
      INSERT INTO cntxt.teacher_auth_links
        (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
      VALUES ($1, $2, $3, $4, $5)
    `,
        [teacherId, authUserId, providerIssuer, providerSubject, actorUserId]
      );
      await client.query(
        `
      INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
      VALUES ($1, 'teacher_identity_linked', 'teacher', $2::jsonb, $3)
    `,
        [actorUserId, JSON.stringify({ teacherId }), JSON.stringify({ authUserId, providerIssuer, providerSubject })]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof HttpError) throw error;
      const databaseError = error as { code?: string };
      if (databaseError.code === "23505")
        throw new HttpError(409, "TEACHER_IDENTITY_CONFLICT", "La identidad ya está vinculada a otro docente.");
      throw error;
    }
  });

export const unlinkTeacherAuthIdentity = async (
  env: BackendEnv,
  actorUserId: string,
  teacherId: string
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const result = await client.query<{ auth_user_id: string; provider_issuer: string; provider_subject: string }>(
        `
      DELETE FROM cntxt.teacher_auth_links WHERE teacher_id = $1
      RETURNING auth_user_id, provider_issuer, provider_subject
    `,
        [teacherId]
      );
      const link = result.rows[0];
      if (!link)
        throw new HttpError(404, "TEACHER_IDENTITY_LINK_NOT_FOUND", "El docente no tiene una identidad vinculada.");
      await client.query(
        `
      INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value)
      VALUES ($1, 'teacher_identity_unlinked', 'teacher', $2::jsonb, $3)
    `,
        [actorUserId, JSON.stringify({ teacherId }), JSON.stringify(link)]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
