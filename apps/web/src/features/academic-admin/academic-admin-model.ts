import type { SitePermission } from "../../api";

export type AcademicAdminTab = "imports" | "records";

export const getAcademicAdminTabs = (isSiteAdmin: boolean, permissions: SitePermission[]): AcademicAdminTab[] => [
  ...(isSiteAdmin || permissions.includes("academic.import") ? (["imports"] as const) : []),
  ...(isSiteAdmin || permissions.includes("academic.manage") ? (["records"] as const) : [])
];

export const getInitialAcademicAdminTab = (isSiteAdmin: boolean, permissions: SitePermission[]): AcademicAdminTab =>
  isSiteAdmin || permissions.includes("academic.import")
    ? "imports"
    : permissions.includes("academic.manage")
      ? "records"
      : "imports";
