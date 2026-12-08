import type {
  AdminPersonDirectoryFilters,
  AdminPersonDirectoryResponse,
  SiteAccessOptions,
  SiteBrandingTheme
} from "@cntxt/shared";
import type {
  AssignableSiteRole,
  ConfigurableSiteRole,
  SiteAccess,
  SitePermission,
  SiteRole
} from "../../domain/access-control/policy";

export type { SiteAccessOptions } from "@cntxt/shared";

export interface AdministratorIdentity {
  email: string;
  name: string;
}

export interface AccessControlRepository {
  siteAccessForUser(authUserId: string): Promise<SiteAccess>;
  reconcileAcademicIdentity(authUserId: string, allowedDomains: readonly string[]): Promise<void>;
  reconcileAcademicIdentities(actorUserId: string, allowedDomains: readonly string[]): Promise<void>;
  isAdministrator(authUserId: string): Promise<boolean>;
  configuredRolePermissions(): Promise<Array<{ role: ConfigurableSiteRole; permission: SitePermission }>>;
  siteAccessOptions(): Promise<SiteAccessOptions>;
  guestProjectOptions(): Promise<SiteAccessOptions["projects"]>;
  userDirectory(
    search: string,
    role: SiteRole | "all",
    limit: number,
    offset: number,
    filters: AdminPersonDirectoryFilters
  ): Promise<AdminPersonDirectoryResponse>;
  updateUserName(actorUserId: string, authUserId: string, name: string): Promise<void>;
  updateRolePermissions(actorUserId: string, role: ConfigurableSiteRole, permissions: SitePermission[]): Promise<void>;
  updateUserRole(actorUserId: string, authUserId: string, role: AssignableSiteRole, assign: boolean): Promise<void>;
  updateAdministratorRole(actorUserId: string, authUserId: string, assign: boolean): Promise<void>;
  updateAdministratorIdentity(
    actorUserId: string,
    authUserId: string,
    previous: AdministratorIdentity,
    next: AdministratorIdentity
  ): Promise<void>;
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
