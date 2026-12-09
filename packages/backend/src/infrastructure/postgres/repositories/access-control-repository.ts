import type { Client } from "pg";
import type { SiteBrandingTheme } from "@cntxt/shared";
import { ApplicationError } from "../../../application/errors";
import type {
  AccessControlRepository,
  AdministratorIdentity,
  SiteAccessOptions
} from "../../../application/ports/access-control-repository";
import type {
  AdminPersonDirectoryFilters,
  AccountSummary,
  AcademicIdentitySummary,
  AcademicParticipationSummary,
  AdminPersonDirectoryResponse
} from "@cntxt/shared";
import {
  resolveSiteAccess,
  type AssignableSiteRole,
  type ConfigurableSiteRole,
  type SiteAccess,
  type SitePermission,
  type SiteRole
} from "../../../domain/access-control/policy";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";

type TransactionClient = Pick<Client, "query">;

const inTransaction = async <T>(env: BackendEnv, operation: (client: TransactionClient) => Promise<T>): Promise<T> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

const errorCode = (error: unknown): string | undefined =>
  typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : undefined;

const loadGuestProjectOptions = async (client: TransactionClient): Promise<SiteAccessOptions["projects"]> => {
  const result = await client.query<{
    id: string;
    title: string;
    course: string;
    group: string;
    guest_user_ids: string[];
  }>(`
    SELECT project.project_id AS id, project.project_title AS title,
      coalesce(course.course_name, project.course_code) AS course,
      academic_group.group_number AS "group",
      coalesce(array_agg(DISTINCT access.auth_user_id)
        FILTER (WHERE access.auth_user_id IS NOT NULL), ARRAY[]::text[]) AS guest_user_ids
    FROM cntxt.classroom_projects project
    LEFT JOIN cntxt.courses course ON course.course_code = project.course_code
    LEFT JOIN cntxt.academic_groups academic_group
      ON academic_group.period_id = project.enrollment_period_id
      AND academic_group.group_id = project.group_id
    LEFT JOIN cntxt.guest_project_access access ON access.project_id = project.project_id
    GROUP BY project.project_id, project.project_title, course.course_name,
      project.course_code, academic_group.group_number
    ORDER BY project.updated_at DESC, project.project_id
    LIMIT 1000
  `);
  return result.rows.map((row) => ({
    id: row.id,
    title: row.title,
    course: row.course,
    group: row.group,
    guestUserIds: row.guest_user_ids
  }));
};

export class PostgresAccessControlRepository implements AccessControlRepository {
  constructor(private readonly env: BackendEnv) {}

  async siteAccessForUser(authUserId: string): Promise<SiteAccess> {
    return withClient(this.env, async (client) => {
      const [admin, roles] = await Promise.all([
        client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]),
        client.query<{ role_code: SiteRole }>("SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1", [
          authUserId
        ])
      ]);
      if (admin.rowCount) {
        return resolveSiteAccess(
          true,
          roles.rows.map((row) => row.role_code),
          []
        );
      }
      const permissions = await client.query<{ permission_code: SitePermission }>(
        `
          SELECT DISTINCT permission.permission_code
          FROM cntxt.site_role_permissions permission
          WHERE permission.role_code IN (
            SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1
          )
        `,
        [authUserId]
      );
      return resolveSiteAccess(
        false,
        roles.rows.map((row) => row.role_code),
        permissions.rows.map((row) => row.permission_code)
      );
    });
  }

  async isAdministrator(authUserId: string): Promise<boolean> {
    if (!authUserId) return false;
    return withClient(this.env, async (client) => {
      const result = await client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
      return Boolean(result.rowCount);
    });
  }

  async configuredRolePermissions(): Promise<Array<{ role: ConfigurableSiteRole; permission: SitePermission }>> {
    return withClient(this.env, async (client) => {
      const result = await client.query<{ role_code: ConfigurableSiteRole; permission_code: SitePermission }>(
        "SELECT role_code, permission_code FROM cntxt.site_role_permissions ORDER BY role_code, permission_code"
      );
      return result.rows.map((row) => ({ role: row.role_code, permission: row.permission_code }));
    });
  }

  async siteAccessOptions(): Promise<SiteAccessOptions> {
    return withClient(this.env, async (client) => {
      const users = await client.query<{ id: string; email: string; name: string; roles: SiteRole[] }>(
        `
          WITH assigned_roles AS (
            SELECT auth_user_id, role_code::text AS role_code FROM cntxt.site_user_roles
            UNION ALL SELECT auth_user_id, 'administrator' FROM cntxt.admin_users
          )
          SELECT user_record.id, user_record.email, user_record.name,
            coalesce(array_agg(DISTINCT assigned_roles.role_code)
              FILTER (WHERE assigned_roles.role_code IS NOT NULL), ARRAY[]::text[]) AS roles
          FROM cntxt."user" user_record
          JOIN cntxt.account account ON account."userId" = user_record.id
          LEFT JOIN assigned_roles ON assigned_roles.auth_user_id = user_record.id
          WHERE user_record."emailVerified" = true AND account."providerId" IN ('google', 'credential')
          GROUP BY user_record.id, user_record.email, user_record.name
          ORDER BY user_record.email
          LIMIT 1000
        `
      );
      const projects = await loadGuestProjectOptions(client);
      return {
        users: users.rows,
        projects
      };
    });
  }

  async guestProjectOptions(): Promise<SiteAccessOptions["projects"]> {
    return withClient(this.env, loadGuestProjectOptions);
  }

  async userDirectory(
    search: string,
    role: SiteRole | "all",
    limit: number,
    offset: number,
    filters: AdminPersonDirectoryFilters
  ): Promise<AdminPersonDirectoryResponse> {
    const normalizedSearch = search.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
    const criterion = `%${normalizedSearch.replace(/[\\%_]/g, "\\$&")}%`;
    return withClient(this.env, async (client) => {
      const result = await client.query<{
        total: number;
        period_ids: string[];
        id: string | null;
        name: string;
        institutional_identifiers: string[];
        institutional_email: string | null;
        account: AccountSummary | null;
        academic_identities: AcademicIdentitySummary[];
        participations: AcademicParticipationSummary[];
        assigned_roles: AssignableSiteRole[];
        is_administrator: boolean;
      }>(
        `
          WITH raw_identities AS (
            SELECT 'teacher'::text AS identity_type, teacher.teacher_id AS academic_id,
              nullif(btrim(coalesce(email.override_value, teacher.teacher_email_institutional)), '') AS source_email,
              lower(btrim(coalesce(email.override_value, teacher.teacher_email_institutional))) AS normalized_email,
              concat_ws(' ', coalesce(first_name.override_value, teacher.teacher_first_name),
                coalesce(last_name.override_value, teacher.teacher_last_name)) AS name,
              teacher.active AS active
            FROM cntxt.teachers teacher
            LEFT JOIN cntxt.academic_overrides first_name
              ON first_name.entity_type = 'teacher' AND first_name.entity_id = teacher.teacher_id
              AND first_name.field_name = 'first_name'
            LEFT JOIN cntxt.academic_overrides last_name
              ON last_name.entity_type = 'teacher' AND last_name.entity_id = teacher.teacher_id
              AND last_name.field_name = 'last_name'
            LEFT JOIN cntxt.academic_overrides email
              ON email.entity_type = 'teacher' AND email.entity_id = teacher.teacher_id
              AND email.field_name = 'institutional_email'
            UNION ALL
            SELECT 'student', student.student_id,
              nullif(btrim(coalesce(email.override_value, student.student_email_institutional)), ''),
              lower(btrim(coalesce(email.override_value, student.student_email_institutional))),
              concat_ws(' ', coalesce(first_name.override_value, student.student_first_name),
                coalesce(last_name.override_value, student.student_last_name)),
              EXISTS (
                SELECT 1 FROM cntxt.enrollments enrollment
                JOIN cntxt.academic_groups academic_group
                  ON academic_group.period_id = enrollment.period_id
                  AND academic_group.group_id = enrollment.group_id
                JOIN cntxt.periods period ON period.period_id = enrollment.period_id
                WHERE enrollment.student_id = student.student_id
                  AND enrollment.active AND academic_group.active AND period.active
              )
            FROM cntxt.students student
            LEFT JOIN cntxt.academic_overrides first_name
              ON first_name.entity_type = 'student' AND first_name.entity_id = student.student_id
              AND first_name.field_name = 'first_name'
            LEFT JOIN cntxt.academic_overrides last_name
              ON last_name.entity_type = 'student' AND last_name.entity_id = student.student_id
              AND last_name.field_name = 'last_name'
            LEFT JOIN cntxt.academic_overrides email
              ON email.entity_type = 'student' AND email.entity_id = student.student_id
              AND email.field_name = 'institutional_email'
          ),
          identity_rows AS (
            SELECT CASE
                WHEN account.id IS NOT NULL THEN 'account:' || account.id
                WHEN raw.normalized_email <> '' THEN 'email:' || raw.normalized_email
                ELSE raw.identity_type || ':' || raw.academic_id
              END AS person_id,
              raw.identity_type, raw.academic_id, raw.source_email, raw.normalized_email, raw.name, raw.active,
              account.id AS auth_user_id
            FROM raw_identities raw
            LEFT JOIN cntxt."user" account
              ON raw.normalized_email <> '' AND lower(btrim(account.email)) = raw.normalized_email
          ),
          participation_rows AS (
            SELECT academic_identity.person_id, group_record.period_id, group_record.course_code,
              coalesce(course_name_override.override_value, course.course_name) AS course_name,
              group_record.group_id, group_record.group_number, 'teacher'::text AS role,
              (teacher.active AND group_record.active AND period.active) AS active
            FROM identity_rows academic_identity
            JOIN cntxt.teachers teacher
              ON academic_identity.identity_type = 'teacher'
              AND teacher.teacher_id = academic_identity.academic_id
            JOIN cntxt.academic_groups group_record
              ON coalesce((
                SELECT override.override_value FROM cntxt.academic_overrides override
                WHERE override.entity_type = 'group' AND override.period_id = group_record.period_id
                  AND override.entity_id = group_record.group_id AND override.field_name = 'teacher_id'
              ), group_record.teacher_id) = teacher.teacher_id
            JOIN cntxt.periods period ON period.period_id = group_record.period_id
            JOIN cntxt.courses course ON course.course_code = group_record.course_code
            LEFT JOIN cntxt.academic_overrides course_name_override
              ON course_name_override.entity_type = 'course' AND course_name_override.entity_id = course.course_code
                AND course_name_override.field_name = 'course_name'
            UNION ALL
            SELECT academic_identity.person_id, enrollment.period_id, group_record.course_code,
              coalesce(course_name_override.override_value, course.course_name),
              group_record.group_id, group_record.group_number, 'student',
              (coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, ''),
                CASE WHEN enrollment.active THEN 'matriculada' ELSE 'cancelada' END) = 'matriculada'
                AND group_record.active AND period.active)
            FROM identity_rows academic_identity
            JOIN cntxt.enrollments enrollment
              ON academic_identity.identity_type = 'student'
              AND enrollment.student_id = academic_identity.academic_id
            JOIN cntxt.academic_groups group_record
              ON group_record.period_id = enrollment.period_id AND group_record.group_id = enrollment.group_id
            JOIN cntxt.periods period ON period.period_id = enrollment.period_id
            JOIN cntxt.courses course ON course.course_code = group_record.course_code
            LEFT JOIN cntxt.academic_overrides status_override ON status_override.entity_type = 'enrollment'
              AND status_override.period_id = enrollment.period_id
              AND status_override.entity_id = enrollment.group_id
              AND status_override.related_id = enrollment.student_id
              AND status_override.field_name = 'course_status'
            LEFT JOIN cntxt.academic_overrides course_name_override
              ON course_name_override.entity_type = 'course' AND course_name_override.entity_id = course.course_code
                AND course_name_override.field_name = 'course_name'
          ),
          directory AS (
            SELECT 'account:' || user_record.id AS id, user_record.id AS auth_user_id,
              user_record.name,
              user_record.email AS account_email,
              user_record.name AS account_name,
              user_record."emailVerified" AS account_email_verified,
              true AS has_account,
              NULL::text AS institutional_email
            FROM cntxt."user" user_record
            UNION ALL
            SELECT academic_directory.person_id, NULL::text, academic_directory.name,
              NULL::text, NULL::text, NULL::boolean, false, academic_directory.source_email
            FROM (
              SELECT DISTINCT ON (academic_identity.person_id) academic_identity.person_id,
                academic_identity.name, academic_identity.source_email
              FROM identity_rows academic_identity
              WHERE academic_identity.auth_user_id IS NULL
              ORDER BY academic_identity.person_id,
                CASE academic_identity.identity_type WHEN 'teacher' THEN 0 ELSE 1 END,
                academic_identity.academic_id
            ) academic_directory
          ),
          filtered AS (
            SELECT directory.*
            FROM directory
            WHERE ($1 = '' OR
              translate(lower(coalesce(directory.name, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
              translate(lower(coalesce(directory.account_email, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
              translate(lower(coalesce(directory.institutional_email, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
              directory.id ILIKE $2 ESCAPE '\\' OR EXISTS (
                SELECT 1 FROM identity_rows academic_identity
                WHERE academic_identity.person_id = directory.id AND (
                  translate(lower(coalesce(academic_identity.name, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
                  translate(lower(academic_identity.academic_id), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\'
                )
              ))
              AND ($3 = 'all'
                OR ($3 <> 'administrator' AND EXISTS (
                  SELECT 1 FROM cntxt.site_user_roles assigned
                  WHERE assigned.auth_user_id = directory.auth_user_id AND assigned.role_code = $3
                ))
                OR ($3 = 'administrator' AND EXISTS (
                  SELECT 1 FROM cntxt.admin_users admin WHERE admin.auth_user_id = directory.auth_user_id
                )))
              AND ($6 = '' OR EXISTS (
                SELECT 1 FROM participation_rows participation
                WHERE participation.person_id = directory.id AND participation.period_id = $6
              ))
              AND ($7 = 'all'
                OR ($7 = 'present' AND directory.has_account)
                OR ($7 = 'absent' AND NOT directory.has_account)
                OR ($7 = 'unverified' AND directory.has_account AND NOT directory.account_email_verified))
              AND ($8 = 'all'
                OR ($8 = 'none' AND NOT EXISTS (
                  SELECT 1 FROM identity_rows academic_identity
                  WHERE academic_identity.person_id = directory.id
                ))
                OR ($8 = 'active' AND EXISTS (
                  SELECT 1 FROM participation_rows participation
                  WHERE participation.person_id = directory.id AND participation.active
                ))
                OR ($8 = 'inactive'
                  AND EXISTS (
                    SELECT 1 FROM identity_rows academic_identity
                    WHERE academic_identity.person_id = directory.id
                  )
                  AND NOT EXISTS (
                    SELECT 1 FROM participation_rows participation
                    WHERE participation.person_id = directory.id AND participation.active
                  )))
          ),
          page AS (
            SELECT * FROM filtered
            ORDER BY lower(name), lower(account_email), id
            LIMIT $4 OFFSET $5
          ),
          period_options AS (
            SELECT coalesce(array_agg(period_id ORDER BY period_id DESC), ARRAY[]::text[]) AS period_ids
            FROM cntxt.periods
          )
          SELECT (SELECT count(*)::integer FROM filtered) AS total, period_options.period_ids, page.id, page.name,
            page.institutional_email,
            CASE WHEN page.has_account THEN jsonb_build_object(
              'id', page.auth_user_id,
              'displayName', page.account_name,
              'email', page.account_email,
              'emailVerified', page.account_email_verified
            ) ELSE NULL END AS account,
            coalesce(identities.identities, '[]'::jsonb) AS academic_identities,
            CASE WHEN page.has_account THEN ARRAY[]::text[]
              ELSE coalesce(identities.identifiers, ARRAY[]::text[]) END AS institutional_identifiers,
            coalesce(participations.items, '[]'::jsonb) AS participations,
            coalesce(assigned.roles, ARRAY[]::text[]) AS assigned_roles,
            EXISTS (
              SELECT 1 FROM cntxt.admin_users admin WHERE admin.auth_user_id = page.auth_user_id
            ) AS is_administrator
          FROM (SELECT 1) seed
          LEFT JOIN page ON true
          CROSS JOIN period_options
          LEFT JOIN LATERAL (
            SELECT
              jsonb_agg(jsonb_build_object(
                'type', academic_identity.identity_type,
                'academicId', academic_identity.academic_id,
                'active', academic_identity.active
              ) ORDER BY academic_identity.identity_type, academic_identity.academic_id) AS identities,
              array_agg(DISTINCT academic_identity.academic_id ORDER BY academic_identity.academic_id)
                AS identifiers,
              array_agg(DISTINCT academic_identity.identity_type ORDER BY academic_identity.identity_type) AS roles
            FROM identity_rows academic_identity
            WHERE academic_identity.person_id = page.id
          ) identities ON true
          LEFT JOIN LATERAL (
            SELECT jsonb_agg(jsonb_build_object(
              'periodId', participant.period_id,
              'courseCode', participant.course_code,
              'courseName', participant.course_name,
              'groupId', participant.group_id,
              'groupNumber', participant.group_number,
              'role', participant.role,
              'active', participant.active
            ) ORDER BY participant.period_id DESC, participant.role, participant.course_name, participant.group_number)
              AS items
            FROM participation_rows participant
            WHERE participant.person_id = page.id
          ) participations ON true
          LEFT JOIN LATERAL (
            SELECT array_agg(role_code::text ORDER BY role_code) AS roles
            FROM cntxt.site_user_roles assigned
            WHERE assigned.auth_user_id = page.auth_user_id
          ) assigned ON true
        `,
        [normalizedSearch, criterion, role, limit, offset, filters.periodId, filters.account, filters.academic]
      );
      return {
        total: result.rows[0]?.total ?? 0,
        limit,
        offset,
        periods: result.rows[0]?.period_ids ?? [],
        people: result.rows.flatMap((row) =>
          row.id === null
            ? []
            : [
                {
                  id: row.id,
                  name: row.name,
                  institutionalIdentifiers: row.institutional_identifiers,
                  institutionalEmail: row.institutional_email,
                  account: row.account,
                  academicIdentities: row.academic_identities,
                  participations: row.participations,
                  assignedRoles: row.assigned_roles,
                  isAdministrator: row.is_administrator
                }
              ]
        )
      };
    });
  }

  async updateRolePermissions(
    actorUserId: string,
    role: ConfigurableSiteRole,
    permissions: SitePermission[]
  ): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await client.query("DELETE FROM cntxt.site_role_permissions WHERE role_code = $1", [role]);
      for (const permission of permissions) {
        await client.query("INSERT INTO cntxt.site_role_permissions (role_code, permission_code) VALUES ($1, $2)", [
          role,
          permission
        ]);
      }
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
        VALUES ($1, 'role_permissions_updated', 'role', $2::jsonb, $3)
      `,
        [actorUserId, JSON.stringify({ role }), JSON.stringify(permissions)]
      );
    });
  }

  async updateUserName(actorUserId: string, authUserId: string, name: string): Promise<void> {
    await inTransaction(this.env, async (client) => {
      const current = await client.query<{ name: string }>(`SELECT name FROM cntxt."user" WHERE id = $1 FOR UPDATE`, [
        authUserId
      ]);
      const previousName = current.rows[0]?.name;
      if (previousName === undefined) {
        throw new ApplicationError("USER_NOT_FOUND", "No se encontró el usuario seleccionado.");
      }
      if (previousName === name) return;
      await client.query(`UPDATE cntxt."user" SET name = $2, "updatedAt" = now() WHERE id = $1`, [authUserId, name]);
      await client.query(
        `INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value, new_value)
         VALUES ($1, 'user_name_updated', 'user', $2::jsonb, $3, $4)`,
        [actorUserId, JSON.stringify({ authUserId }), previousName, name]
      );
    });
  }

  async updateUserRoles(actorUserId: string, authUserId: string, roles: AssignableSiteRole[]): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await this.requireVerifiedIdentity(client, authUserId);
      const current = await client.query<{ role_code: AssignableSiteRole }>(
        "SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1 FOR UPDATE",
        [authUserId]
      );
      const previousRoles = current.rows.map((row) => row.role_code).sort();
      const nextRoles = [...roles].sort();
      if (
        previousRoles.length === nextRoles.length &&
        previousRoles.every((item, index) => item === nextRoles[index])
      ) {
        return;
      }

      await client.query(
        "DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND NOT (role_code = ANY($2::text[]))",
        [authUserId, nextRoles]
      );
      if (!nextRoles.includes("guest")) {
        await client.query("DELETE FROM cntxt.guest_project_access WHERE auth_user_id = $1", [authUserId]);
      }
      await client.query(
        `
        INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by)
        SELECT $1, role_code, $3
        FROM unnest($2::text[]) AS assigned(role_code)
        ON CONFLICT (auth_user_id, role_code) DO NOTHING
      `,
        [authUserId, nextRoles, actorUserId]
      );
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value, new_value)
        VALUES ($1, 'site_roles_updated', 'user', $2::jsonb, $3, $4)
      `,
        [actorUserId, JSON.stringify({ authUserId }), JSON.stringify(previousRoles), JSON.stringify(nextRoles)]
      );
    });
  }

  async updateUserRole(
    actorUserId: string,
    authUserId: string,
    role: AssignableSiteRole,
    assign: boolean
  ): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await this.requireVerifiedIdentity(client, authUserId);
      if (assign) {
        await client.query(
          "INSERT INTO cntxt.site_user_roles (auth_user_id, role_code, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
          [authUserId, role, actorUserId]
        );
      } else {
        await client.query("DELETE FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = $2", [
          authUserId,
          role
        ]);
        if (role === "guest") {
          await client.query("DELETE FROM cntxt.guest_project_access WHERE auth_user_id = $1", [authUserId]);
        }
      }
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
        VALUES ($1, $2, 'user', $3::jsonb, $4)
      `,
        [
          actorUserId,
          assign ? "site_role_assigned" : "site_role_removed",
          JSON.stringify({ authUserId, role }),
          assign ? role : null
        ]
      );
    });
  }

  async updateAdministratorRole(actorUserId: string, authUserId: string, assign: boolean): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await this.requireVerifiedIdentity(client, authUserId);
      if (assign) {
        await client.query(
          "INSERT INTO cntxt.admin_users (auth_user_id, granted_by) VALUES ($1, $2) ON CONFLICT DO NOTHING",
          [authUserId, actorUserId]
        );
      } else {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('cntxt-admin-role-update'))");
        const admins = await client.query<{ auth_user_id: string }>(
          "SELECT auth_user_id FROM cntxt.admin_users FOR UPDATE"
        );
        const targetIsAdmin = admins.rows.some((admin) => admin.auth_user_id === authUserId);
        if (targetIsAdmin && admins.rowCount !== null && admins.rowCount <= 1) {
          throw new ApplicationError("LAST_ADMIN_REQUIRED", "No se puede retirar el único rol de administrador.");
        }
        await client.query("DELETE FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
      }
      await client.query(
        `INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
         VALUES ($1, $2, 'user', $3::jsonb, $4)`,
        [
          actorUserId,
          assign ? "administrator_access_granted" : "administrator_access_revoked",
          JSON.stringify({ authUserId }),
          assign ? "administrator" : null
        ]
      );
    });
  }

  async updateAdministratorIdentity(
    actorUserId: string,
    authUserId: string,
    previous: AdministratorIdentity,
    next: AdministratorIdentity
  ): Promise<void> {
    try {
      await inTransaction(this.env, async (client) => {
        const activeAdmins = await client.query<{ auth_user_id: string }>(
          "SELECT auth_user_id FROM cntxt.admin_users WHERE auth_user_id = ANY($1::text[]) ORDER BY auth_user_id FOR SHARE",
          [[...new Set([actorUserId, authUserId])]]
        );
        const activeIds = new Set(activeAdmins.rows.map((row) => row.auth_user_id));
        if (!activeIds.has(actorUserId) || !activeIds.has(authUserId)) {
          throw new ApplicationError("ADMIN_REQUIRED", "Se requiere un administrador activo para esta operación.");
        }

        const updated = await client.query(
          `
          UPDATE cntxt."user"
          SET email = $2, name = $3, "emailVerified" = true, "updatedAt" = now()
          WHERE id = $1 AND email = $4 AND name = $5
          RETURNING id
        `,
          [authUserId, next.email, next.name, previous.email, previous.name]
        );
        if (!updated.rowCount) {
          throw new ApplicationError(
            "ADMIN_IDENTITY_STALE",
            "La identidad cambió desde que se cargó. Vuelve a listar administradores e inténtalo de nuevo."
          );
        }

        await client.query(
          `
          INSERT INTO cntxt.academic_admin_audit
            (actor_user_id, action, entity_type, entity_key, field_name, old_value, new_value)
          VALUES ($1, 'administrator_identity_updated', 'user', jsonb_build_object('authUserId', $2::text),
            'identity', $3, $4)
        `,
          [actorUserId, authUserId, JSON.stringify(previous), JSON.stringify(next)]
        );
      });
    } catch (error) {
      if (errorCode(error) === "23505") {
        throw new ApplicationError("ADMIN_IDENTITY_CONFLICT", "El correo ya está asociado a otra cuenta.");
      }
      throw error;
    }
  }

  async updateGuestProjectAccess(
    actorUserId: string,
    authUserId: string,
    projectId: string,
    assign: boolean
  ): Promise<void> {
    await inTransaction(this.env, async (client) => {
      if (assign) {
        const guest = await client.query(
          "SELECT 1 FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = 'guest'",
          [authUserId]
        );
        if (!guest.rowCount) throw new ApplicationError("GUEST_ROLE_REQUIRED", "Asigna primero el rol de invitado.");
        const project = await client.query("SELECT 1 FROM cntxt.classroom_projects WHERE project_id = $1", [projectId]);
        if (!project.rowCount) throw new ApplicationError("PROJECT_NOT_FOUND", "El proyecto asignado no existe.");
        await client.query(
          "INSERT INTO cntxt.guest_project_access (auth_user_id, project_id, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
          [authUserId, projectId, actorUserId]
        );
      } else {
        await client.query("DELETE FROM cntxt.guest_project_access WHERE auth_user_id = $1 AND project_id = $2", [
          authUserId,
          projectId
        ]);
      }
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
        VALUES ($1, $2, 'guest_project', $3::jsonb, $4)
      `,
        [
          actorUserId,
          assign ? "guest_project_assigned" : "guest_project_removed",
          JSON.stringify({ authUserId, projectId }),
          assign ? "assigned" : null
        ]
      );
    });
  }

  async recordBrandingChange(
    actorUserId: string,
    action:
      | "site_logo_updated"
      | "site_logo_removed"
      | "site_banner_updated"
      | "site_banner_removed"
      | "site_branding_theme_updated",
    metadata: { mimeType: string } | { theme: SiteBrandingTheme } | null
  ): Promise<void> {
    const asset = action.startsWith("site_banner_")
      ? "site_banner"
      : action === "site_branding_theme_updated"
        ? "site_branding_theme"
        : "site_logo";
    await withClient(this.env, async (client) => {
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
        VALUES ($1, $2, 'branding', $3::jsonb, $4)
      `,
        [actorUserId, action, JSON.stringify({ asset }), metadata ? JSON.stringify(metadata) : null]
      );
    });
  }

  private async requireVerifiedIdentity(client: TransactionClient, authUserId: string): Promise<void> {
    const identity = await client.query<{ email_verified: boolean }>(
      `
      SELECT user_account."emailVerified" AS email_verified
      FROM cntxt."user" user_account
      JOIN cntxt.account account ON account."userId" = user_account.id
      WHERE user_account.id = $1
        AND account."providerId" IN ('google', 'credential')
      LIMIT 1
    `,
      [authUserId]
    );
    if (!identity.rowCount) {
      throw new ApplicationError("USER_NOT_FOUND", "No se encontró la cuenta seleccionada.");
    }
    if (!identity.rows[0]?.email_verified) {
      throw new ApplicationError("VERIFIED_IDENTITY_REQUIRED", "La cuenta debe tener un correo verificado.");
    }
  }
}
