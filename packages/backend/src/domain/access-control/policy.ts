import { SITE_PERMISSIONS } from "@cntxt/shared";
import type {
  AssignableSiteRole,
  ConfigurableSiteRole,
  SiteAccess,
  SitePermission,
  SiteRole,
  SiteRoleSettings
} from "@cntxt/shared";
export { SITE_PERMISSIONS };
export type {
  AssignableSiteRole,
  ConfigurableSiteRole,
  SiteAccess,
  SitePermission,
  SiteRole,
  SiteRoleSettings
} from "@cntxt/shared";

const roleLabels: Record<SiteRole, string> = {
  administrator: "Administrador",
  teacher: "Docente",
  student: "Estudiante",
  administrative: "Gestor",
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

export const isSiteRole = (role: string): role is SiteRole => Object.hasOwn(roleLabels, role);

export const isConfigurableSiteRole = (role: string): role is ConfigurableSiteRole =>
  Object.hasOwn(rolePermissions, role);

export const isAssignableSiteRole = (role: string): role is AssignableSiteRole => isConfigurableSiteRole(role);

export const availablePermissionsForRole = (role: ConfigurableSiteRole): readonly SitePermission[] =>
  rolePermissions[role];

export const hasSitePermission = (access: SiteAccess, permission: SitePermission): boolean =>
  access.isAdmin || access.permissions.includes(permission);

export const resolveSiteAccess = (
  isAdmin: boolean,
  roles: readonly SiteRole[],
  permissions: readonly SitePermission[]
): SiteAccess => {
  const assignedRoles = new Set(roles);
  const ordinaryRoles = (Object.keys(roleLabels) as SiteRole[]).filter(
    (role) => role !== "administrator" && assignedRoles.has(role)
  );
  if (isAdmin) {
    return { isAdmin: true, roles: ["administrator", ...ordinaryRoles], permissions: [...SITE_PERMISSIONS] };
  }
  return {
    isAdmin: false,
    roles: ordinaryRoles,
    permissions: [...permissions]
  };
};

export const siteRoleSettings = (
  configuredPermissions: ReadonlyArray<{ role: ConfigurableSiteRole; permission: SitePermission }>
): SiteRoleSettings[] =>
  configurableSiteRoles.map((code) => ({
    code,
    label: roleLabels[code],
    permissions: configuredPermissions.filter((entry) => entry.role === code).map((entry) => entry.permission),
    available: [...rolePermissions[code]]
  }));

export const isValidRolePermissionAssignment = (role: ConfigurableSiteRole, permissions: readonly string[]): boolean =>
  permissions.every((permission) => isSitePermission(permission) && rolePermissions[role].includes(permission));
