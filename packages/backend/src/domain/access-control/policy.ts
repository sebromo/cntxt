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
export type ManuallyAssignableSiteRole = "administrator" | "administrative" | "guest";

export interface SiteAccess {
  isAdmin: boolean;
  roles: SiteRole[];
  permissions: SitePermission[];
}

const roleLabels: Record<SiteRole, string> = {
  administrator: "Administrador",
  teacher: "Docente",
  student: "Estudiante",
  administrative: "Administrativo",
  guest: "Invitado"
};

const rolePermissions: Record<ConfigurableSiteRole, readonly SitePermission[]> = {
  teacher: ["project.register", "project.evaluate", "results.view_assigned"],
  student: ["team.submit", "team.choose", "results.view_own"],
  administrative: ["academic.import", "academic.manage", "results.view_all"],
  guest: ["guest.summary"]
};

export const configurableSiteRoles = Object.keys(rolePermissions) as ConfigurableSiteRole[];

export const isSitePermission = (permission: string): permission is SitePermission =>
  SITE_PERMISSIONS.some((available) => available === permission);

export const isConfigurableSiteRole = (role: string): role is ConfigurableSiteRole =>
  Object.hasOwn(rolePermissions, role);

export const isManuallyAssignableSiteRole = (role: string): role is ManuallyAssignableSiteRole =>
  role === "administrator" || role === "administrative" || role === "guest";

export const availablePermissionsForRole = (role: ConfigurableSiteRole): readonly SitePermission[] =>
  rolePermissions[role];

export const hasSitePermission = (access: SiteAccess, permission: SitePermission): boolean =>
  access.isAdmin || access.permissions.includes(permission);

export const resolveSiteAccess = (
  isAdmin: boolean,
  roles: readonly SiteRole[],
  permissions: readonly SitePermission[]
): SiteAccess => {
  if (isAdmin) {
    return { isAdmin: true, roles: ["administrator"], permissions: [...SITE_PERMISSIONS] };
  }
  const assignedRoles = new Set(roles);
  return {
    isAdmin: false,
    roles: (Object.keys(roleLabels) as SiteRole[]).filter(
      (role) => role !== "administrator" && assignedRoles.has(role)
    ),
    permissions: [...permissions]
  };
};

export const siteRoleSettings = (
  configuredPermissions: ReadonlyArray<{ role: ConfigurableSiteRole; permission: SitePermission }>
): Array<{ code: ConfigurableSiteRole; label: string; permissions: SitePermission[]; available: SitePermission[] }> =>
  configurableSiteRoles.map((code) => ({
    code,
    label: roleLabels[code],
    permissions: configuredPermissions.filter((entry) => entry.role === code).map((entry) => entry.permission),
    available: [...rolePermissions[code]]
  }));

export const isValidRolePermissionAssignment = (role: ConfigurableSiteRole, permissions: readonly string[]): boolean =>
  permissions.every((permission) => isSitePermission(permission) && rolePermissions[role].includes(permission));
