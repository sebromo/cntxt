import type { BackendEnv } from "./env";
import { HttpError } from "./errors";
import { withClient } from "./db/postgres";

export const SITE_PERMISSIONS = [
  "academic.import",
  "academic.manage",
  "project.register",
  "project.evaluate",
  "results.view_assigned",
  "results.view_own",
  "results.view_all",
  "team.submit",
  "team.choose",
  "guest.summary"
] as const;

export type SitePermission = (typeof SITE_PERMISSIONS)[number];
export type SiteRole = "administrator" | "teacher" | "student" | "administrative" | "guest";
export type ConfigurableSiteRole = Exclude<SiteRole, "administrator">;

const roleLabels: Record<SiteRole, string> = {
  administrator: "Administrador",
  teacher: "Docente",
  student: "Estudiante",
  administrative: "Administrativo",
  guest: "Invitado"
};

const rolePermissions: Record<ConfigurableSiteRole, SitePermission[]> = {
  teacher: ["project.register", "project.evaluate", "results.view_assigned"],
  student: ["team.submit", "team.choose", "results.view_own"],
  administrative: ["academic.import", "academic.manage", "results.view_all"],
  guest: ["guest.summary"]
};

export interface SiteAccess {
  isAdmin: boolean;
  roles: SiteRole[];
  permissions: SitePermission[];
}

export const siteAccessForUser = async (env: BackendEnv, authUserId: string): Promise<SiteAccess> =>
  withClient(env, async (client) => {
    const admin = await client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
    if (admin.rowCount) {
      return {
        isAdmin: true,
        roles: ["administrator"],
        permissions: [...SITE_PERMISSIONS]
      };
    }

    const [roles, permissions] = await Promise.all([
      client.query<{ role_code: SiteRole }>(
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
      ),
      client.query<{ permission_code: SitePermission }>(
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
      )
    ]);
    const roleSet = new Set(roles.rows.map((row) => row.role_code));
    const orderedRoles = (Object.keys(roleLabels) as SiteRole[]).filter(
      (role) => role !== "administrator" && roleSet.has(role)
    );
    return {
      isAdmin: false,
      roles: orderedRoles,
      permissions: permissions.rows.map((row) => row.permission_code)
    };
  });

export const hasSitePermission = async (
  env: BackendEnv,
  authUserId: string,
  permission: SitePermission
): Promise<boolean> => {
  const access = await siteAccessForUser(env, authUserId);
  return access.isAdmin || access.permissions.includes(permission);
};

export const isAcademicAdmin = async (env: BackendEnv, authUserId: string): Promise<boolean> => {
  if (!authUserId) return false;
  return withClient(env, async (client) => {
    const result = await client.query("SELECT 1 FROM cntxt.admin_users WHERE auth_user_id = $1", [authUserId]);
    return Boolean(result.rowCount);
  });
};

export const siteRoleSettings = async (
  env: BackendEnv
): Promise<
  Array<{ code: ConfigurableSiteRole; label: string; permissions: SitePermission[]; available: SitePermission[] }>
> =>
  withClient(env, async (client) => {
    const result = await client.query<{ role_code: ConfigurableSiteRole; permission_code: SitePermission }>(
      "SELECT role_code, permission_code FROM cntxt.site_role_permissions ORDER BY role_code, permission_code"
    );
    return (Object.keys(rolePermissions) as ConfigurableSiteRole[]).map((code) => ({
      code,
      label: roleLabels[code],
      permissions: result.rows.filter((row) => row.role_code === code).map((row) => row.permission_code),
      available: rolePermissions[code]
    }));
  });

export const updateSiteRolePermissions = async (
  env: BackendEnv,
  actorUserId: string,
  role: ConfigurableSiteRole,
  permissions: string[]
): Promise<void> => {
  if (!Object.hasOwn(rolePermissions, role) || !Array.isArray(permissions)) {
    throw new HttpError(422, "INVALID_ROLE_PERMISSIONS", "El rol o sus permisos no son válidos.");
  }
  const available = rolePermissions[role];
  if (permissions.some((permission) => !available.includes(permission as SitePermission))) {
    throw new HttpError(422, "INVALID_ROLE_PERMISSIONS", "El rol incluye permisos que no puede administrar.");
  }
  await withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      await client.query("DELETE FROM cntxt.site_role_permissions WHERE role_code = $1", [role]);
      for (const permission of new Set(permissions)) {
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
        [actorUserId, JSON.stringify({ role }), JSON.stringify([...new Set(permissions)])]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
};

export const siteAccessOptions = async (
  env: BackendEnv
): Promise<{
  users: Array<{ id: string; email: string; name: string; roles: SiteRole[] }>;
  students: Array<{
    id: string;
    firstName: string;
    lastName: string;
    institutionalEmail: string;
    authUserId: string | null;
  }>;
  projects: Array<{
    id: string;
    title: string;
    course: string;
    group: string;
    guestUserIds: string[];
  }>;
}> =>
  withClient(env, async (client) => {
    const [users, students, projects] = await Promise.all([
      client.query<{ id: string; email: string; name: string; roles: SiteRole[] }>(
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
      ),
      client.query<{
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
      `),
      client.query<{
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
      `)
    ]);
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

const requireVerifiedIdentity = async (client: import("pg").Client, authUserId: string): Promise<void> => {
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
    throw new HttpError(422, "VERIFIED_IDENTITY_REQUIRED", "La cuenta debe tener un correo verificado.");
  }
};

export const updateSiteUserRole = async (
  env: BackendEnv,
  actorUserId: string,
  authUserId: string,
  role: string,
  assign: boolean
): Promise<void> => {
  if (!["administrator", "administrative", "guest"].includes(role)) {
    throw new HttpError(422, "INVALID_ROLE", "Este rol requiere un vínculo académico explícito.");
  }
  await withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      await requireVerifiedIdentity(client, authUserId);
      if (role === "administrator") {
        if (assign) {
          await client.query(
            "INSERT INTO cntxt.admin_users (auth_user_id, granted_by) VALUES ($1, $2) ON CONFLICT DO NOTHING",
            [authUserId, actorUserId]
          );
        } else {
          await client.query("SELECT pg_advisory_xact_lock(hashtext('cntxt-admin-role-update'))");
          const admins = await client.query("SELECT auth_user_id FROM cntxt.admin_users FOR UPDATE");
          const targetIsAdmin = admins.rows.some((admin) => admin.auth_user_id === authUserId);
          if (targetIsAdmin && admins.rowCount !== null && admins.rowCount <= 1) {
            throw new HttpError(409, "LAST_ADMIN_REQUIRED", "No se puede retirar el único rol de administrador.");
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
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });
};

export const linkStudentAuthIdentity = async (
  env: BackendEnv,
  actorUserId: string,
  studentId: string,
  authUserId: string
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      await requireVerifiedIdentity(client, authUserId);
      const student = await client.query("SELECT 1 FROM cntxt.students WHERE student_id = $1", [studentId]);
      if (!student.rowCount) throw new HttpError(404, "STUDENT_NOT_FOUND", "El registro estudiantil no existe.");
      const existing = await client.query(
        "SELECT 1 FROM cntxt.student_auth_links WHERE auth_user_id = $1 OR student_id = $2",
        [authUserId, studentId]
      );
      if (existing.rowCount) {
        throw new HttpError(409, "STUDENT_IDENTITY_CONFLICT", "La cuenta o el registro ya tiene otro vínculo.");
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
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      const databaseError = error as { code?: string };
      if (databaseError.code === "23505") {
        throw new HttpError(409, "STUDENT_IDENTITY_CONFLICT", "La cuenta o el registro ya tiene otro vínculo.");
      }
      throw error;
    }
  });

export const unlinkStudentAuthIdentity = async (
  env: BackendEnv,
  actorUserId: string,
  studentId: string
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      const result = await client.query<{ auth_user_id: string }>(
        "DELETE FROM cntxt.student_auth_links WHERE student_id = $1 RETURNING auth_user_id",
        [studentId]
      );
      if (!result.rowCount) throw new HttpError(404, "STUDENT_LINK_NOT_FOUND", "No existe ese vínculo estudiantil.");
      await client.query(
        `
        INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value)
        VALUES ($1, 'student_identity_unlinked', 'student', $2::jsonb, $3)
      `,
        [actorUserId, JSON.stringify({ studentId }), JSON.stringify({ authUserId: result.rows[0]?.auth_user_id })]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const updateGuestProjectAccess = async (
  env: BackendEnv,
  actorUserId: string,
  authUserId: string,
  projectId: string,
  assign: boolean
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query("BEGIN");
    try {
      if (assign) {
        const guest = await client.query(
          "SELECT 1 FROM cntxt.site_user_roles WHERE auth_user_id = $1 AND role_code = 'guest'",
          [authUserId]
        );
        if (!guest.rowCount) throw new HttpError(409, "GUEST_ROLE_REQUIRED", "Asigna primero el rol de invitado.");
        const project = await client.query("SELECT 1 FROM cntxt.classroom_projects WHERE project_id = $1", [projectId]);
        if (!project.rowCount) throw new HttpError(404, "PROJECT_NOT_FOUND", "El proyecto asignado no existe.");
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
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  });

export const recordSiteBrandingChange = async (
  env: BackendEnv,
  actorUserId: string,
  action: "site_logo_updated" | "site_logo_removed",
  metadata: { mimeType: string } | null
): Promise<void> =>
  withClient(env, async (client) => {
    await client.query(
      `
      INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
      VALUES ($1, $2, 'branding', $3::jsonb, $4)
    `,
      [actorUserId, action, JSON.stringify({ asset: "site_logo" }), metadata ? JSON.stringify(metadata) : null]
    );
  });
