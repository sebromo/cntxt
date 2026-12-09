import { ApplicationError } from "../errors";
import type { SiteBrandingTheme } from "@cntxt/shared";
import type {
  AdminPersonDirectoryFilters,
  PersonDirectoryAccountFilter,
  PersonDirectoryAcademicFilter
} from "@cntxt/shared";
import type { AccessControlRepository, AdministratorIdentity } from "../ports/access-control-repository";
import type { ProjectPermissionPort } from "../ports/project-repository";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import {
  hasSitePermission,
  isAssignableSiteRole,
  isConfigurableSiteRole,
  isSiteRole,
  isSitePermission,
  isValidRolePermissionAssignment,
  siteRoleSettings,
  type SitePermission
} from "../../domain/access-control/policy";

export class AccessControlService implements ProjectPermissionPort, SiteAuthorizationPort {
  constructor(private readonly repository: AccessControlRepository) {}

  siteAccessForUser(authUserId: string) {
    return this.repository.siteAccessForUser(authUserId);
  }

  async hasPermission(authUserId: string, permission: SitePermission): Promise<boolean> {
    return hasSitePermission(await this.repository.siteAccessForUser(authUserId), permission);
  }

  isAdministrator(authUserId: string): Promise<boolean> {
    return authUserId ? this.repository.isAdministrator(authUserId) : Promise.resolve(false);
  }

  async roleSettings(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    return siteRoleSettings(await this.repository.configuredRolePermissions());
  }

  async siteAccessOptions(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    return this.repository.siteAccessOptions();
  }

  async guestProjectOptions(actorUserId: string) {
    await this.requireAdministrator(actorUserId);
    return this.repository.guestProjectOptions();
  }

  async userDirectory(
    actorUserId: string,
    search: string,
    role: string,
    limit: number,
    offset: number,
    filters: AdminPersonDirectoryFilters = { periodId: "", account: "all", academic: "all" }
  ) {
    await this.requireAdministrator(actorUserId);
    if (typeof search !== "string" || search.length > 200) {
      throw new ApplicationError("INVALID_USER_SEARCH", "La búsqueda no puede superar 200 caracteres.");
    }
    if (role !== "all" && !isSiteRole(role)) {
      throw new ApplicationError("INVALID_USER_ROLE_FILTER", "El filtro de rol no es válido.");
    }
    if (
      typeof filters.periodId !== "string" ||
      filters.periodId.length > 100 ||
      !(["all", "present", "absent", "unverified"] as PersonDirectoryAccountFilter[]).includes(filters.account) ||
      !(["all", "active", "inactive", "none"] as PersonDirectoryAcademicFilter[]).includes(filters.academic)
    ) {
      throw new ApplicationError("INVALID_USER_DIRECTORY_FILTER", "Los filtros del directorio no son válidos.");
    }
    const pageLimit = Math.min(Math.max(Number.isInteger(limit) ? limit : 50, 1), 100);
    const pageOffset = Math.min(Math.max(Number.isInteger(offset) ? offset : 0, 0), 1_000_000);
    return this.repository.userDirectory(search.trim(), role, pageLimit, pageOffset, filters);
  }

  async updateRolePermissions(actorUserId: string, role: string, permissions: string[]): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (
      !isConfigurableSiteRole(role) ||
      permissions.some((permission) => !isSitePermission(permission)) ||
      !isValidRolePermissionAssignment(role, permissions)
    ) {
      throw new ApplicationError("INVALID_ROLE_PERMISSIONS", "El rol o sus permisos no son válidos.");
    }
    await this.repository.updateRolePermissions(actorUserId, role, [...new Set(permissions)].filter(isSitePermission));
  }

  async updateUserName(actorUserId: string, authUserId: string, name: string): Promise<void> {
    await this.requireAdministrator(actorUserId);
    const normalizedName = typeof name === "string" ? name.trim() : "";
    if (!authUserId || normalizedName.length < 1 || normalizedName.length > 200) {
      throw new ApplicationError("INVALID_USER_PROFILE", "El nombre debe contener entre 1 y 200 caracteres.");
    }
    await this.repository.updateUserName(actorUserId, authUserId, normalizedName);
  }

  async updateUserRole(actorUserId: string, authUserId: string, role: string, assign: boolean): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (role === "administrator") {
      throw new ApplicationError("PROTECTED_ROLE", "El rol de administrador requiere provisión controlada.");
    }
    if (!isAssignableSiteRole(role)) {
      throw new ApplicationError("INVALID_ROLE", "El rol no es asignable.");
    }
    await this.repository.updateUserRole(actorUserId, authUserId, role, assign);
  }

  async updateUserRoles(actorUserId: string, authUserId: string, roles: readonly string[]): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!authUserId || !Array.isArray(roles)) {
      throw new ApplicationError("INVALID_ROLE_LIST", "La lista de roles asignables no es válida.");
    }
    if (roles.includes("administrator")) {
      throw new ApplicationError("PROTECTED_ROLE", "El rol de administrador requiere provisión controlada.");
    }
    if (roles.length > 4 || roles.some((role) => !isAssignableSiteRole(role)) || new Set(roles).size !== roles.length) {
      throw new ApplicationError("INVALID_ROLE_LIST", "La lista de roles asignables no es válida.");
    }
    await this.repository.updateUserRoles(actorUserId, authUserId, [...roles]);
  }

  async updateAdministratorRole(actorUserId: string, authUserId: string, assign: boolean): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!authUserId) {
      throw new ApplicationError("INVALID_ADMINISTRATOR", "La cuenta de administrador no es válida.");
    }
    await this.repository.updateAdministratorRole(actorUserId, authUserId, assign);
  }

  async updateAdministratorIdentity(
    actorUserId: string,
    authUserId: string,
    previous: AdministratorIdentity,
    next: AdministratorIdentity
  ): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!authUserId || !(await this.repository.isAdministrator(authUserId))) {
      throw new ApplicationError("ADMIN_REQUIRED", "El usuario debe ser un administrador activo.");
    }
    await this.repository.updateAdministratorIdentity(actorUserId, authUserId, previous, next);
  }

  async updateGuestProjectAccess(
    actorUserId: string,
    authUserId: string,
    projectId: string,
    assign: boolean
  ): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!authUserId || !projectId) {
      throw new ApplicationError("INVALID_GUEST_ACCESS", "La asignación del invitado no es válida.");
    }
    await this.repository.updateGuestProjectAccess(actorUserId, authUserId, projectId, assign);
  }

  recordBrandingChange(
    actorUserId: string,
    action:
      | "site_logo_updated"
      | "site_logo_removed"
      | "site_banner_updated"
      | "site_banner_removed"
      | "site_branding_theme_updated",
    metadata: { mimeType: string } | { theme: SiteBrandingTheme } | null
  ): Promise<void> {
    return this.repository.recordBrandingChange(actorUserId, action, metadata);
  }

  private async requireAdministrator(actorUserId: string): Promise<void> {
    if (
      typeof actorUserId !== "string" ||
      actorUserId.trim().length === 0 ||
      actorUserId.length > 200 ||
      [...actorUserId].some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || code === 127;
      }) ||
      !(await this.repository.isAdministrator(actorUserId))
    ) {
      throw new ApplicationError("ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    }
  }
}
