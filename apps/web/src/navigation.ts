import type { SitePermission } from "./api";

export type PortalView =
  | "home"
  | "site-admin"
  | "academic-admin"
  | "server-admin"
  | "register"
  | "evaluate"
  | "student-work"
  | "results"
  | "guest";

export interface MainNavigationOptions {
  isSiteAdmin: boolean;
  permissions: SitePermission[];
  canRegister: boolean;
  canEvaluate: boolean;
  canSeeResults: boolean;
}

export const getMainNavigation = ({
  isSiteAdmin,
  permissions,
  canRegister,
  canEvaluate,
  canSeeResults
}: MainNavigationOptions): Array<{ view: PortalView; label: string }> => {
  const canManageAcademicData = permissions.includes("academic.import") || permissions.includes("academic.manage");
  return [
    { view: "home", label: "Inicio" },
    ...(isSiteAdmin
      ? [
          { view: "site-admin" as const, label: "Administración del sitio" },
          { view: "server-admin" as const, label: "Servidor" }
        ]
      : canManageAcademicData
        ? [{ view: "academic-admin" as const, label: "Administración académica" }]
        : []),
    ...(canRegister ? [{ view: "register" as const, label: "Registrar proyecto" }] : []),
    ...(canEvaluate ? [{ view: "evaluate" as const, label: "Evaluar proyectos" }] : []),
    ...(!isSiteAdmin && (permissions.includes("team.choose") || permissions.includes("team.submit"))
      ? [{ view: "student-work" as const, label: "Equipos y entrega" }]
      : []),
    ...(canSeeResults ? [{ view: "results" as const, label: "Consultar resultados" }] : []),
    ...(!isSiteAdmin && permissions.includes("guest.summary")
      ? [{ view: "guest" as const, label: "Resúmenes asignados" }]
      : [])
  ];
};
