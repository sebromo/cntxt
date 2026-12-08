import type { Client } from "pg";
import type { SiteBrandingTheme } from "@cntxt/shared";
import { ApplicationError } from "../../../application/errors";
import type {
  AccessControlRepository,
  AdministratorIdentity,
  SiteAccessOptions
} from "../../../application/ports/access-control-repository";
import type { AdminUserDirectoryResponse } from "@cntxt/shared";
import {
  resolveSiteAccess,
  type ConfigurableSiteRole,
  type SiteAccess,
  type SitePermission,
  type SiteRole
} from "../../../domain/access-control/policy";
import type { BackendEnv } from "../../../env";
import { withClient } from "../../../db/postgres";
import { reconcileAcademicIdentities } from "./academic-identity-reconciliation";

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

export class PostgresAccessControlRepository implements AccessControlRepository {
  constructor(private readonly env: BackendEnv) {}

  async siteAccessForUser(authUserId: string): Promise<SiteAccess> {
    return withClient(this.env, async (client) => {
      const admin = await client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
      if (admin.rowCount) return resolveSiteAccess(true, [], []);

      const roles = await client.query<{ role_code: SiteRole }>(
        `
          SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1
          UNION
          SELECT 'teacher'::text WHERE EXISTS (
            SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1
          )
          UNION
          SELECT 'student'::text WHERE EXISTS (
            SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1
          )
        `,
        [authUserId]
      );
      const permissions = await client.query<{ permission_code: SitePermission }>(
        `
          SELECT DISTINCT permission.permission_code
          FROM cntxt.site_role_permissions permission
          WHERE permission.role_code IN (
            SELECT role_code FROM cntxt.site_user_roles WHERE auth_user_id = $1
            UNION
            SELECT 'teacher' WHERE EXISTS (
              SELECT 1 FROM cntxt.teacher_auth_links WHERE auth_user_id = $1
            )
            UNION
            SELECT 'student' WHERE EXISTS (
              SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1
            )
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

  async reconcileAcademicIdentity(authUserId: string, allowedDomains: readonly string[]): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await reconcileAcademicIdentities(client, authUserId, allowedDomains, authUserId);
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
            UNION ALL SELECT auth_user_id, 'teacher' FROM cntxt.teacher_auth_links
            UNION ALL SELECT auth_user_id, 'student' FROM cntxt.student_auth_links
          )
          SELECT u.id, u.email, u.name,
            coalesce(array_agg(DISTINCT assigned_roles.role_code)
              FILTER (WHERE assigned_roles.role_code IS NOT NULL), ARRAY[]::text[]) AS roles
          FROM cntxt."user" u
          JOIN cntxt.account a ON a."userId" = u.id
          LEFT JOIN assigned_roles ON assigned_roles.auth_user_id = u.id
          WHERE u."emailVerified" = true AND a."providerId" IN ('google', 'credential')
          GROUP BY u.id, u.email, u.name
          ORDER BY u.email
          LIMIT 1000
        `
      );
      const students = await client.query<{
        id: string;
        first_name: string;
        last_name: string;
        institutional_email: string;
        auth_user_id: string | null;
      }>(`
          SELECT student.student_id AS id, student.student_first_name AS first_name,
            student.student_last_name AS last_name, student.student_email_institutional AS institutional_email,
            link.auth_user_id
          FROM cntxt.students student
          LEFT JOIN cntxt.student_auth_links link ON link.student_id = student.student_id
          ORDER BY student.student_last_name, student.student_first_name, student.student_id
          LIMIT 2000
        `);
      const projects = await client.query<{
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
      return {
        users: users.rows,
        students: students.rows.map((row) => ({
          id: row.id,
          firstName: row.first_name,
          lastName: row.last_name,
          institutionalEmail: row.institutional_email,
          authUserId: row.auth_user_id
        })),
        projects: projects.rows.map((row) => ({
          id: row.id,
          title: row.title,
          course: row.course,
          group: row.group,
          guestUserIds: row.guest_user_ids
        }))
      };
    });
  }

  async userDirectory(
    search: string,
    role: SiteRole | "all",
    limit: number,
    offset: number
  ): Promise<AdminUserDirectoryResponse> {
    const normalizedSearch = search.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
    const criterion = `%${normalizedSearch.replace(/[\\%_]/g, "\\$&")}%`;
    return withClient(this.env, async (client) => {
      const result = await client.query<{
        total: number;
        id: string;
        auth_user_id: string | null;
        name: string;
        email: string;
        roles: SiteRole[];
        assigned_roles: SiteRole[];
        source: "account" | "teacher" | "student";
        academic_entity: "teacher" | "student" | null;
        academic_id: string | null;
        email_verified: boolean | null;
      }>(
        `
          WITH assigned_roles AS (
            SELECT auth_user_id, role_code::text AS role_code FROM cntxt.site_user_roles
            UNION ALL SELECT auth_user_id, 'administrator' FROM cntxt.admin_users
            UNION ALL SELECT auth_user_id, 'teacher' FROM cntxt.teacher_auth_links
            UNION ALL SELECT auth_user_id, 'student' FROM cntxt.student_auth_links
          ),
          manual_roles AS (
            SELECT auth_user_id, array_agg(DISTINCT role_code::text) AS roles
            FROM cntxt.site_user_roles GROUP BY auth_user_id
          ),
          directory AS (
            SELECT 'account:' || u.id AS id, u.id AS auth_user_id, u.name, u.email,
              coalesce(array_agg(DISTINCT assigned_roles.role_code)
                FILTER (WHERE assigned_roles.role_code IS NOT NULL), ARRAY[]::text[]) AS roles,
              coalesce(manual_roles.roles, ARRAY[]::text[]) AS assigned_roles,
              'account'::text AS source,
              CASE
                WHEN EXISTS (SELECT 1 FROM cntxt.teacher_auth_links link WHERE link.auth_user_id = u.id)
                  THEN 'teacher'
                WHEN EXISTS (SELECT 1 FROM cntxt.student_auth_links link WHERE link.auth_user_id = u.id)
                  THEN 'student'
                ELSE NULL
              END::text AS academic_entity,
              coalesce(
                (SELECT link.teacher_id::text FROM cntxt.teacher_auth_links link WHERE link.auth_user_id = u.id),
                (SELECT link.student_id::text FROM cntxt.student_auth_links link WHERE link.auth_user_id = u.id)
              ) AS academic_id,
              u."emailVerified" AS email_verified
            FROM cntxt."user" u
            LEFT JOIN assigned_roles ON assigned_roles.auth_user_id = u.id
            LEFT JOIN manual_roles ON manual_roles.auth_user_id = u.id
            GROUP BY u.id, u.name, u.email, u."emailVerified", manual_roles.roles
            UNION ALL
            SELECT 'teacher:' || t.teacher_id, NULL::text,
              concat_ws(' ', coalesce(first_name.override_value, t.teacher_first_name),
                coalesce(last_name.override_value, t.teacher_last_name)),
              coalesce(email.override_value, t.teacher_email_institutional),
              ARRAY['teacher']::text[], ARRAY[]::text[], 'teacher'::text, 'teacher'::text, t.teacher_id, NULL::boolean
            FROM cntxt.teachers t
            LEFT JOIN cntxt.academic_overrides first_name
              ON first_name.entity_type = 'teacher' AND first_name.entity_id = t.teacher_id
              AND first_name.field_name = 'first_name'
            LEFT JOIN cntxt.academic_overrides last_name
              ON last_name.entity_type = 'teacher' AND last_name.entity_id = t.teacher_id
              AND last_name.field_name = 'last_name'
            LEFT JOIN cntxt.academic_overrides email
              ON email.entity_type = 'teacher' AND email.entity_id = t.teacher_id
              AND email.field_name = 'institutional_email'
            WHERE t.active AND NOT EXISTS (
              SELECT 1 FROM cntxt.teacher_auth_links link WHERE link.teacher_id = t.teacher_id
            )
            UNION ALL
            SELECT 'student:' || s.student_id, NULL::text,
              concat_ws(' ', coalesce(first_name.override_value, s.student_first_name),
                coalesce(last_name.override_value, s.student_last_name)),
              s.student_email_institutional, ARRAY['student']::text[], ARRAY[]::text[],
              'student'::text, 'student'::text, s.student_id, NULL::boolean
            FROM cntxt.students s
            LEFT JOIN cntxt.academic_overrides first_name
              ON first_name.entity_type = 'student' AND first_name.entity_id = s.student_id
              AND first_name.field_name = 'first_name'
            LEFT JOIN cntxt.academic_overrides last_name
              ON last_name.entity_type = 'student' AND last_name.entity_id = s.student_id
              AND last_name.field_name = 'last_name'
            WHERE NOT EXISTS (
              SELECT 1 FROM cntxt.student_auth_links link WHERE link.student_id = s.student_id
            )
          ),
          filtered AS (
            SELECT directory.* FROM directory
            WHERE ($1 = '' OR
              translate(lower(coalesce(name, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
              translate(lower(coalesce(email, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\' OR
              translate(lower(coalesce(academic_id, '')), 'áéíóúüñ', 'aeiouun') LIKE $2 ESCAPE '\\')
              AND ($3 = 'all' OR $3 = ANY(roles))
          )
          SELECT count(*) OVER()::integer AS total, id, auth_user_id, name, email, roles, assigned_roles,
            source, academic_entity, academic_id, email_verified
          FROM filtered
          ORDER BY lower(name), lower(email), id
          LIMIT $4 OFFSET $5
        `,
        [normalizedSearch, criterion, role, limit, offset]
      );
      return {
        total: result.rows[0]?.total ?? 0,
        limit,
        offset,
        users: result.rows.map((row) => ({
          id: row.id,
          authUserId: row.auth_user_id,
          name: row.name,
          email: row.email,
          roles: row.roles,
          assignedRoles: row.assigned_roles,
          source: row.source,
          academicEntity: row.academic_entity,
          academicId: row.academic_id,
          emailVerified: row.email_verified
        }))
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

  async updateUserRole(actorUserId: string, authUserId: string, role: SiteRole, assign: boolean): Promise<void> {
    await inTransaction(this.env, async (client) => {
      await this.requireVerifiedIdentity(client, authUserId);
      if (role === "administrator") {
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
      } else if (assign) {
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

  async linkStudentIdentity(actorUserId: string, studentId: string, authUserId: string): Promise<void> {
    try {
      await inTransaction(this.env, async (client) => {
        await this.requireVerifiedIdentity(client, authUserId);
        const student = await client.query("SELECT 1 FROM cntxt.students WHERE student_id = $1", [studentId]);
        if (!student.rowCount) throw new ApplicationError("STUDENT_NOT_FOUND", "El registro estudiantil no existe.");
        const existing = await client.query(
          "SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1 OR student_id = $2",
          [authUserId, studentId]
        );
        if (existing.rowCount) {
          throw new ApplicationError("STUDENT_IDENTITY_CONFLICT", "La cuenta o el registro ya tiene otro vínculo.");
        }
        await client.query(
          "INSERT INTO cntxt.student_auth_links (auth_user_id, student_id, linked_by) VALUES ($1, $2, $3)",
          [authUserId, studentId, actorUserId]
        );
        await client.query(
          `
          INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
          VALUES ($1, 'student_identity_linked', 'student', $2::jsonb, $3)
        `,
          [actorUserId, JSON.stringify({ studentId }), JSON.stringify({ authUserId })]
        );
      });
    } catch (error) {
      if (errorCode(error) === "23505") {
        throw new ApplicationError("STUDENT_IDENTITY_CONFLICT", "La cuenta o el registro ya tiene otro vínculo.");
      }
      throw error;
    }
  }

  async unlinkStudentIdentity(actorUserId: string, studentId: string): Promise<void> {
    await inTransaction(this.env, async (client) => {
      const result = await client.query<{ auth_user_id: string }>(
        "DELETE FROM cntxt.student_auth_links WHERE student_id = $1 RETURNING auth_user_id",
        [studentId]
      );
      if (!result.rowCount) throw new ApplicationError("STUDENT_LINK_NOT_FOUND", "No existe ese vínculo estudiantil.");
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value)
        VALUES ($1, 'student_identity_unlinked', 'student', $2::jsonb, $3)
      `,
        [actorUserId, JSON.stringify({ studentId }), JSON.stringify({ authUserId: result.rows[0]?.auth_user_id })]
      );
    });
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
    const identity = await client.query(
      `
      SELECT 1
      FROM cntxt."user" user_account
      JOIN cntxt.account account ON account."userId" = user_account.id
      WHERE user_account.id = $1 AND user_account."emailVerified" = true
        AND account."providerId" IN ('google', 'credential')
      LIMIT 1
    `,
      [authUserId]
    );
    if (!identity.rowCount) {
      throw new ApplicationError("VERIFIED_IDENTITY_REQUIRED", "La cuenta debe tener un correo verificado.");
    }
  }
}
