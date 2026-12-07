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

const portalPaths: Record<PortalView, string> = {
  home: "/",
  "site-admin": "/admin/site",
  "academic-admin": "/admin/academic",
  "server-admin": "/admin/server",
  register: "/projects/register",
  evaluate: "/projects/evaluate",
  "student-work": "/student/work",
  results: "/results",
  guest: "/guest"
};

const viewsByPath = new Map<string, PortalView>([
  [portalPaths.home, "home"],
  [portalPaths["site-admin"], "site-admin"],
  [portalPaths["academic-admin"], "academic-admin"],
  [portalPaths["server-admin"], "server-admin"],
  [portalPaths.register, "register"],
  [portalPaths.evaluate, "evaluate"],
  [portalPaths["student-work"], "student-work"],
  [portalPaths.results, "results"],
  [portalPaths.guest, "guest"]
]);

export const getPortalPath = (view: PortalView): string => portalPaths[view];

export const getPortalViewFromPath = (pathname: string): PortalView | null => viewsByPath.get(pathname) ?? null;

export const resolvePortalRoute = (
  pathname: string,
  authorizedViews: PortalView[]
): { kind: "view"; view: PortalView } | { kind: "forbidden"; view: PortalView } | { kind: "not-found" } => {
  const view = getPortalViewFromPath(pathname);
  if (!view) return { kind: "not-found" };
  return authorizedViews.includes(view) ? { kind: "view", view } : { kind: "forbidden", view };
};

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
