import type { AdminUserDirectoryResponse, SiteAccessOptions, SiteBrandingTheme } from "@cntxt/shared";
import type { ConfigurableSiteRole, SiteAccess, SitePermission, SiteRole } from "../../domain/access-control/policy";

export type { SiteAccessOptions } from "@cntxt/shared";

export interface AdministratorIdentity {
  email: string;
  name: string;
}

export interface AccessControlRepository {
  siteAccessForUser(authUserId: string): Promise<SiteAccess>;
  reconcileAcademicIdentity(authUserId: string, allowedDomains: readonly string[]): Promise<void>;
  isAdministrator(authUserId: string): Promise<boolean>;
  configuredRolePermissions(): Promise<Array<{ role: ConfigurableSiteRole; permission: SitePermission }>>;
  siteAccessOptions(): Promise<SiteAccessOptions>;
  userDirectory(
    search: string,
    role: SiteRole | "all",
    limit: number,
    offset: number
  ): Promise<AdminUserDirectoryResponse>;
  updateUserName(actorUserId: string, authUserId: string, name: string): Promise<void>;
  updateRolePermissions(actorUserId: string, role: ConfigurableSiteRole, permissions: SitePermission[]): Promise<void>;
  updateUserRole(actorUserId: string, authUserId: string, role: SiteRole, assign: boolean): Promise<void>;
  updateAdministratorIdentity(
    actorUserId: string,
    authUserId: string,
    previous: AdministratorIdentity,
    next: AdministratorIdentity
  ): Promise<void>;
  linkStudentIdentity(actorUserId: string, studentId: string, authUserId: string): Promise<void>;
  unlinkStudentIdentity(actorUserId: string, studentId: string): Promise<void>;
  updateGuestProjectAccess(actorUserId: string, authUserId: string, projectId: string, assign: boolean): Promise<void>;
  recordBrandingChange(
    actorUserId: string,
    action:
      | "site_logo_updated"
      | "site_logo_removed"
      | "site_banner_updated"
      | "site_banner_removed"
      | "site_branding_theme_updated",
    metadata: { mimeType: string } | { theme: SiteBrandingTheme } | null
  ): Promise<void>;
}
