import type { Client } from "pg";
import { ApplicationError } from "../../../application/errors";
import type {
  AcademicAdminRepository,
  AcademicAdminTransaction,
  AcademicAuditEntry,
  AcademicAuditPage,
  AcademicIdentityOptions,
  AcademicRecordList
} from "../../../application/ports/academic-admin-repository";
import type { AcademicEntity, AcademicEntityKey, AcademicFields } from "../../../domain/academic-admin/policy";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";

const keyParts = (entity: AcademicEntity, key: AcademicEntityKey) => {
  const periodId = entity === "group" || entity === "enrollment" ? (key.period_id ?? "") : "";
  const entityId =
    entity === "teacher"
      ? key.teacher_id
      : entity === "student"
        ? key.student_id
        : entity === "course"
          ? key.course_code
          : key.group_id;
  const relatedId = entity === "enrollment" ? (key.student_id ?? "") : "";
  return { periodId, entityId, relatedId };
};

const sourceLocation = (entity: AcademicEntity, key: AcademicEntityKey, field: string) => {
  const columns: Record<AcademicEntity, Record<string, string>> = {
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
  const tables: Record<AcademicEntity, string> = {
    teacher: "teachers",
    student: "students",
    course: "courses",
    group: "academic_groups",
    enrollment: "enrollments"
  };
  const predicates: Record<AcademicEntity, string> = {
    teacher: "teacher_id = $1",
    student: "student_id = $1",
    course: "course_code = $1",
    group: "period_id = $1 AND group_id = $2",
    enrollment: "period_id = $1 AND group_id = $2 AND student_id = $3"
  };
  const column = columns[entity][field];
  if (!column) throw new ApplicationError("INVALID_FIELDS", "El campo no está permitido para esta entidad.");
  const values =
    entity === "group" || entity === "enrollment"
      ? [key.period_id, key.group_id, ...(entity === "enrollment" ? [key.student_id] : [])]
      : [key[entity === "teacher" ? "teacher_id" : entity === "student" ? "student_id" : "course_code"]];
  return { column, table: tables[entity], predicate: predicates[entity], values };
};

const recordCreation = async (
  client: Client,
  entity: AcademicEntity,
  key: AcademicEntityKey,
  fields: AcademicFields
): Promise<void> => {
  switch (entity) {
    case "teacher":
      await client.query(
        `INSERT INTO cntxt.teachers
          (teacher_id, teacher_email_institutional, teacher_first_name, teacher_last_name)
         VALUES ($1, $2, $3, $4)`,
        [key.teacher_id, fields.institutional_email ?? "", fields.first_name ?? "", fields.last_name ?? ""]
      );
      return;
    case "student":
      await client.query(
        `INSERT INTO cntxt.students
          (student_id, student_first_name, student_last_name, student_email_institutional)
         VALUES ($1, $2, $3, $4)`,
        [key.student_id, fields.first_name ?? "", fields.last_name ?? "", fields.institutional_email ?? ""]
      );
      return;
    case "course":
      await client.query(
        `INSERT INTO cntxt.courses (course_code, internal_code, course_name, course_alias)
         VALUES ($1, $2, $3, $4)`,
        [key.course_code, fields.internal_code ?? "", fields.course_name ?? "", fields.course_alias ?? ""]
      );
      return;
    case "group":
      await client.query("INSERT INTO cntxt.periods (period_id) VALUES ($1) ON CONFLICT (period_id) DO NOTHING", [
        key.period_id
      ]);
      await client.query(
        `INSERT INTO cntxt.academic_groups
          (period_id, group_id, course_code, teacher_id, group_number, schedule, shift)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          key.period_id,
          key.group_id,
          fields.course_code,
          fields.teacher_id || null,
          fields.group_number,
          fields.schedule ?? "",
          fields.shift ?? ""
        ]
      );
      return;
    case "enrollment":
      await client.query(
        `INSERT INTO cntxt.enrollments (period_id, group_id, student_id, course_status, active)
         VALUES ($1, $2, $3, $4, $5)`,
        [key.period_id, key.group_id, key.student_id, fields.course_status, fields.course_status === "matriculada"]
      );
  }
};

const audit = async (client: Client, entry: AcademicAuditEntry): Promise<void> => {
  const auditValue = (value: unknown): unknown => (typeof value === "string" ? value : JSON.stringify(value));
  await client.query(
    `INSERT INTO cntxt.academic_admin_audit
      (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
    [
      entry.actorId,
      entry.action,
      entry.entity,
      JSON.stringify(entry.key),
      entry.field ?? null,
      entry.oldValue === undefined ? null : auditValue(entry.oldValue),
      entry.newValue === undefined ? null : auditValue(entry.newValue)
    ]
  );
};

const transactionAdapter = (client: Client): AcademicAdminTransaction => ({
  createRecord: (entity, key, fields) => recordCreation(client, entity, key, fields),
  async teacherExists(teacherId) {
    const result = await client.query("SELECT 1 FROM cntxt.teachers WHERE teacher_id = $1", [teacherId]);
    return Boolean(result.rowCount);
  },
  async sourceValue(entity, key, field) {
    const source = sourceLocation(entity, key, field);
    const result = await client.query<{ value: string | null }>(
      `SELECT ${source.column} AS value FROM cntxt.${source.table} WHERE ${source.predicate}`,
      source.values
    );
    if (!result.rowCount) throw new ApplicationError("ENTITY_NOT_FOUND", "El registro académico no existe.");
    return result.rows[0]?.value ?? "";
  },
  async overrideValue(entity, key, field) {
    const { periodId, entityId, relatedId } = keyParts(entity, key);
    const result = await client.query<{ override_value: string }>(
      `SELECT override_value FROM cntxt.academic_overrides
       WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5`,
      [entity, periodId, entityId, relatedId, field]
    );
    return result.rows[0]?.override_value ?? null;
  },
  async setOverride(actorId, entity, key, field, value) {
    const { periodId, entityId, relatedId } = keyParts(entity, key);
    await client.query(
      `INSERT INTO cntxt.academic_overrides
        (entity_type, period_id, entity_id, related_id, field_name, override_value, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (entity_type, period_id, entity_id, related_id, field_name)
       DO UPDATE SET override_value = EXCLUDED.override_value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [entity, periodId, entityId, relatedId, field, value, actorId]
    );
  },
  async removeOverride(entity, key, field) {
    const { periodId, entityId, relatedId } = keyParts(entity, key);
    const existing = await client.query<{ override_value: string }>(
      `SELECT override_value FROM cntxt.academic_overrides
       WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5
       FOR UPDATE`,
      [entity, periodId, entityId, relatedId, field]
    );
    const oldValue = existing.rows[0]?.override_value;
    if (oldValue === undefined) return null;
    await client.query(
      `DELETE FROM cntxt.academic_overrides
       WHERE entity_type = $1 AND period_id = $2 AND entity_id = $3 AND related_id = $4 AND field_name = $5`,
      [entity, periodId, entityId, relatedId, field]
    );
    return oldValue;
  },
  recordAudit: (entry) => audit(client, entry),
  async activeTeacherExists(teacherId) {
    const result = await client.query("SELECT 1 FROM cntxt.teachers WHERE teacher_id = $1 AND active", [teacherId]);
    return Boolean(result.rowCount);
  },
  async identityProvider(authUserId) {
    const result = await client.query<{ provider_id: string; provider_subject: string }>(
      `SELECT "providerId" AS provider_id, "accountId" AS provider_subject
       FROM cntxt.account
       WHERE "userId" = $1 AND "providerId" IN ('google', 'credential')
       ORDER BY CASE WHEN "providerId" = 'google' THEN 0 ELSE 1 END
       LIMIT 1`,
      [authUserId]
    );
    const identity = result.rows[0];
    return identity ? { providerId: identity.provider_id, providerSubject: identity.provider_subject } : null;
  },
  async isVerifiedUser(authUserId) {
    const result = await client.query('SELECT 1 FROM cntxt."user" WHERE id = $1 AND "emailVerified" = true', [
      authUserId
    ]);
    return Boolean(result.rowCount);
  },
  async lockTeacherIdentityClaims(teacherId, authUserId) {
    const result = await client.query<{ teacher_id: string; auth_user_id: string }>(
      `SELECT teacher_id, auth_user_id FROM cntxt.teacher_auth_links
       WHERE teacher_id = $1 OR auth_user_id = $2
       FOR UPDATE`,
      [teacherId, authUserId]
    );
    return result.rows.map((row) => ({ teacherId: row.teacher_id, authUserId: row.auth_user_id }));
  },
  async createTeacherIdentityLink(teacherId, authUserId, providerIssuer, providerSubject, actorId) {
    try {
      await client.query(
        `INSERT INTO cntxt.teacher_auth_links
          (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [teacherId, authUserId, providerIssuer, providerSubject, actorId]
      );
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new ApplicationError("TEACHER_IDENTITY_CONFLICT", "La identidad ya está vinculada a otro docente.");
      }
      throw error;
    }
  },
  async deleteTeacherIdentityLink(teacherId) {
    const result = await client.query<{
      auth_user_id: string;
      provider_issuer: string;
      provider_subject: string;
    }>(
      `DELETE FROM cntxt.teacher_auth_links WHERE teacher_id = $1
       RETURNING auth_user_id, provider_issuer, provider_subject`,
      [teacherId]
    );
    return result.rows[0] ?? null;
  }
});

export class PostgresAcademicAdminRepository implements AcademicAdminRepository {
  constructor(private readonly env: BackendEnv) {}

  async listRecords(
    entity: AcademicEntity,
    search: string,
    period: string,
    limit: number,
    offset: number
  ): Promise<AcademicRecordList> {
    const criterion = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const queries: Record<AcademicEntity, { sql: string; values: unknown[] }> = {
      teacher: {
        sql: `SELECT count(*) OVER()::integer AS total, t.teacher_id AS id,
          coalesce(f.override_value, t.teacher_first_name) AS first_name,
          coalesce(l.override_value, t.teacher_last_name) AS last_name,
          coalesce(e.override_value, t.teacher_email_institutional) AS institutional_email, t.active
        FROM cntxt.teachers t
        LEFT JOIN cntxt.academic_overrides f ON f.entity_type = 'teacher' AND f.entity_id = t.teacher_id AND f.field_name = 'first_name'
        LEFT JOIN cntxt.academic_overrides l ON l.entity_type = 'teacher' AND l.entity_id = t.teacher_id AND l.field_name = 'last_name'
        LEFT JOIN cntxt.academic_overrides e ON e.entity_type = 'teacher' AND e.entity_id = t.teacher_id AND e.field_name = 'institutional_email'
        WHERE t.teacher_id ILIKE $1 ESCAPE '\\' OR coalesce(f.override_value, t.teacher_first_name) ILIKE $1 ESCAPE '\\'
          OR coalesce(l.override_value, t.teacher_last_name) ILIKE $1 ESCAPE '\\'
          OR coalesce(e.override_value, t.teacher_email_institutional) ILIKE $1 ESCAPE '\\'
        ORDER BY t.teacher_id LIMIT $2 OFFSET $3`,
        values: [criterion, limit, offset]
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
        values: [criterion, limit, offset]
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
        values: [criterion, limit, offset]
      },
      group: {
        sql: `SELECT count(*) OVER()::integer AS total, g.period_id AS period, g.group_id AS id,
          g.course_code, g.group_number, coalesce(t.override_value, g.teacher_id, '') AS teacher_id,
          coalesce(s.override_value, g.schedule) AS schedule, coalesce(h.override_value, g.shift) AS shift, g.active
        FROM cntxt.academic_groups g
        LEFT JOIN cntxt.academic_overrides t ON t.entity_type = 'group' AND t.period_id = g.period_id AND t.entity_id = g.group_id AND t.field_name = 'teacher_id'
        LEFT JOIN cntxt.academic_overrides s ON s.entity_type = 'group' AND s.period_id = g.period_id AND s.entity_id = g.group_id AND s.field_name = 'schedule'
        LEFT JOIN cntxt.academic_overrides h ON h.entity_type = 'group' AND h.period_id = g.period_id AND h.entity_id = g.group_id AND h.field_name = 'shift'
        WHERE g.period_id = $1 AND (g.group_id ILIKE $2 ESCAPE '\\' OR g.course_code ILIKE $2 ESCAPE '\\')
        ORDER BY g.course_code, g.group_number LIMIT $3 OFFSET $4`,
        values: [period, criterion, limit, offset]
      },
      enrollment: {
        sql: `SELECT count(*) OVER()::integer AS total, e.period_id AS period, e.group_id, e.student_id,
          coalesce(o.override_value, e.course_status) AS course_status,
          coalesce(o.override_value, nullif(e.course_status, ''),
            CASE WHEN e.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada' AS active
        FROM cntxt.enrollments e
        LEFT JOIN cntxt.academic_overrides o ON o.entity_type = 'enrollment' AND o.period_id = e.period_id
          AND o.entity_id = e.group_id AND o.related_id = e.student_id AND o.field_name = 'course_status'
        WHERE e.period_id = $1 AND (e.group_id ILIKE $2 ESCAPE '\\' OR e.student_id ILIKE $2 ESCAPE '\\')
        ORDER BY e.group_id, e.student_id LIMIT $3 OFFSET $4`,
        values: [period, criterion, limit, offset]
      }
    };
    return withClient(this.env, async (client) => {
      const result = await client.query(queries[entity].sql, queries[entity].values);
      return { total: result.rows[0]?.total ?? 0, records: result.rows };
    });
  }

  async auditHistory(limit: number, offset: number): Promise<AcademicAuditPage> {
    return withClient(this.env, async (client) => {
      const result = await client.query(
        `SELECT count(*) OVER()::integer AS total, audit_id AS id, actor_user_id AS actor,
          action, entity_type AS entity, entity_key AS key, field_name AS field,
          old_value AS old, new_value AS new, created_at AS "createdAt"
         FROM cntxt.academic_admin_audit
         ORDER BY audit_id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      return { total: result.rows[0]?.total ?? 0, rows: result.rows };
    });
  }

  async identityOptions(): Promise<AcademicIdentityOptions> {
    return withClient(this.env, async (client) => {
      const [teachers, identities] = await Promise.all([
        client.query(
          `SELECT t.teacher_id AS id, t.teacher_first_name AS first_name, t.teacher_last_name AS last_name,
            t.teacher_email_institutional AS institutional_email, link.auth_user_id
           FROM cntxt.teachers t
           LEFT JOIN cntxt.teacher_auth_links link ON link.teacher_id = t.teacher_id
           WHERE t.active
           ORDER BY t.teacher_last_name, t.teacher_first_name, t.teacher_id
           LIMIT 1000`
        ),
        client.query(
          `SELECT DISTINCT u.id, u.email, u.name
           FROM cntxt."user" u
           JOIN cntxt.account a ON a."userId" = u.id
           LEFT JOIN cntxt.teacher_auth_links link ON link.auth_user_id = u.id
           WHERE u."emailVerified" = true AND a."providerId" IN ('google', 'credential')
             AND link.auth_user_id IS NULL
           ORDER BY u.email
           LIMIT 1000`
        )
      ]);
      return { teachers: teachers.rows, identities: identities.rows };
    });
  }

  async transaction<T>(operation: (transaction: AcademicAdminTransaction) => Promise<T>): Promise<T> {
    return withClient(this.env, async (client) => {
      await client.query("BEGIN");
      try {
        const result = await operation(transactionAdapter(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
        if (code === "23503" || code === "23514") {
          throw new ApplicationError(
            "ACADEMIC_INTEGRITY_ERROR",
            "El registro no cumple las relaciones académicas vigentes."
          );
        }
        if (code === "23505") {
          throw new ApplicationError("ACADEMIC_RECORD_EXISTS", "Ya existe un registro con esa clave.");
        }
        throw error;
      }
    });
  }
}
