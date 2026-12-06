import { ApplicationError } from "../errors";
import type { AccessControlRepository } from "../ports/access-control-repository";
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

  async hasPermission(authUserId: string, permission: SitePermission): Promise<boolean> {
    return hasSitePermission(await this.repository.siteAccessForUser(authUserId), permission);
  }

  isAdministrator(authUserId: string): Promise<boolean> {
    return authUserId ? this.repository.isAdministrator(authUserId) : Promise.resolve(false);
  }

  async roleSettings() {
    return siteRoleSettings(await this.repository.configuredRolePermissions());
  }

  siteAccessOptions() {
    return this.repository.siteAccessOptions();
  }

  async updateRolePermissions(actorUserId: string, role: string, permissions: string[]): Promise<void> {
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
    if (!isManuallyAssignableSiteRole(role)) {
      throw new ApplicationError("INVALID_ROLE", "Este rol requiere un vínculo académico explícito.");
    }
    await this.repository.updateUserRole(actorUserId, authUserId, role, assign);
  }

  linkStudentIdentity(actorUserId: string, studentId: string, authUserId: string): Promise<void> {
    if (!studentId || !authUserId) {
      throw new ApplicationError("INVALID_STUDENT_LINK", "Indica el registro y la cuenta institucional.");
    }
    return this.repository.linkStudentIdentity(actorUserId, studentId, authUserId);
  }

  unlinkStudentIdentity(actorUserId: string, studentId: string): Promise<void> {
    if (!studentId) throw new ApplicationError("INVALID_STUDENT_LINK", "El registro estudiantil no es válido.");
    return this.repository.unlinkStudentIdentity(actorUserId, studentId);
  }

  updateGuestProjectAccess(actorUserId: string, authUserId: string, projectId: string, assign: boolean): Promise<void> {
    if (!authUserId || !projectId) {
      throw new ApplicationError("INVALID_GUEST_ACCESS", "La asignación del invitado no es válida.");
    }
    return this.repository.updateGuestProjectAccess(actorUserId, authUserId, projectId, assign);
  }

  recordBrandingChange(
    actorUserId: string,
    action: "site_logo_updated" | "site_logo_removed",
    metadata: { mimeType: string } | null
  ): Promise<void> {
    return this.repository.recordBrandingChange(actorUserId, action, metadata);
  }
}
