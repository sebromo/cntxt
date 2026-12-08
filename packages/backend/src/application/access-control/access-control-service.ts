import { ApplicationError } from "../errors";
import type { SiteBrandingTheme } from "@cntxt/shared";
import type { AccessControlRepository, AdministratorIdentity } from "../ports/access-control-repository";
import type { ProjectPermissionPort } from "../ports/project-repository";
import type { SiteAuthorizationPort } from "../ports/site-authorization";
import {
  hasSitePermission,
  isConfigurableSiteRole,
  isManuallyAssignableSiteRole,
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

  reconcileAcademicIdentity(authUserId: string, allowedDomains: readonly string[]): Promise<void> {
    return this.repository.reconcileAcademicIdentity(authUserId, allowedDomains);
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

  async updateUserRole(actorUserId: string, authUserId: string, role: string, assign: boolean): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!isManuallyAssignableSiteRole(role)) {
      throw new ApplicationError("INVALID_ROLE", "Este rol requiere un vínculo académico explícito.");
    }
    await this.repository.updateUserRole(actorUserId, authUserId, role, assign);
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

  async linkStudentIdentity(actorUserId: string, studentId: string, authUserId: string): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!studentId || !authUserId) {
      throw new ApplicationError("INVALID_STUDENT_LINK", "Indica el registro y la cuenta institucional.");
    }
    await this.repository.linkStudentIdentity(actorUserId, studentId, authUserId);
  }

  async unlinkStudentIdentity(actorUserId: string, studentId: string): Promise<void> {
    await this.requireAdministrator(actorUserId);
    if (!studentId) throw new ApplicationError("INVALID_STUDENT_LINK", "El registro estudiantil no es válido.");
    await this.repository.unlinkStudentIdentity(actorUserId, studentId);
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
