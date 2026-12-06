import type { ConfigurableSiteRole, SiteAccess, SitePermission, SiteRole } from "../../domain/access-control/policy";

export interface SiteAccessOptions {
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
}

export interface AccessControlRepository {
  siteAccessForUser(authUserId: string): Promise<SiteAccess>;
  isAdministrator(authUserId: string): Promise<boolean>;
  configuredRolePermissions(): Promise<Array<{ role: ConfigurableSiteRole; permission: SitePermission }>>;
  siteAccessOptions(): Promise<SiteAccessOptions>;
  updateRolePermissions(actorUserId: string, role: ConfigurableSiteRole, permissions: SitePermission[]): Promise<void>;
  updateUserRole(actorUserId: string, authUserId: string, role: SiteRole, assign: boolean): Promise<void>;
  linkStudentIdentity(actorUserId: string, studentId: string, authUserId: string): Promise<void>;
  unlinkStudentIdentity(actorUserId: string, studentId: string): Promise<void>;
  updateGuestProjectAccess(actorUserId: string, authUserId: string, projectId: string, assign: boolean): Promise<void>;
  recordBrandingChange(
    actorUserId: string,
    action: "site_logo_updated" | "site_logo_removed",
    metadata: { mimeType: string } | null
  ): Promise<void>;
}
