import type { SitePermission } from "../../domain/access-control/policy";

export type { SitePermission } from "../../domain/access-control/policy";

export interface SiteAuthorizationPort {
  hasPermission(authUserId: string, permission: SitePermission): Promise<boolean>;
  isAdministrator(authUserId: string): Promise<boolean>;
}
