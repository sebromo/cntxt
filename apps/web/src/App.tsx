import { useEffect, useState, type ReactNode } from "react";
import { api, type SiteAccess, type SitePermission } from "./api";
import { authClient } from "./auth";
import { getMainNavigation, type PortalView } from "./navigation";
import { LoginFeature } from "./features/authentication/index";
import { useTeacherWorkspace } from "./features/academic-data/index";
import { PortalHeader } from "./app-shell/PortalHeader";
import { WorkspaceContent } from "./app-shell/WorkspaceContent";

export function App() {
  const { data: session, isPending: authPending } = authClient.useSession();
  const authenticated = Boolean(session?.user);
  const [authCheckTimedOut, setAuthCheckTimedOut] = useState(false);
  const [siteAccess, setSiteAccess] = useState<SiteAccess | null>(null);
  const [maintenance, setMaintenance] = useState<{ enabled: boolean; message: string } | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<PortalView>("home");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { context, catalogs } = useTeacherWorkspace({ authenticated, siteAccess, setBusy, setError });

  useEffect(() => {
    if (!authPending) {
      setAuthCheckTimedOut(false);
      return;
    }
    const timeout = window.setTimeout(() => setAuthCheckTimedOut(true), 10_000);
    return () => window.clearTimeout(timeout);
  }, [authPending]);

  useEffect(() => {
    if (!authenticated) return;
    setSiteAccess(null);
    void api
      .adminAccess()
      .then(setSiteAccess)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No fue posible consultar tus permisos.")
      );
    void api
      .siteBranding()
      .then(({ logoUrl: currentLogo }) => setLogoUrl(currentLogo))
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No fue posible cargar la identidad visual.")
      );
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) {
      setMaintenance(null);
      return;
    }
    let active = true;
    const refresh = () => {
      if (!active || document.visibilityState !== "visible") return;
      void api
        .maintenanceStatus()
        .then((status) => {
          if (active) setMaintenance(status);
        })
        .catch((reason: unknown) => {
          if (active) {
            setError(reason instanceof Error ? reason.message : "No fue posible consultar el estado del servidor.");
          }
        });
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authenticated]);

  if (authPending && !authCheckTimedOut)
    return (
      <Shell>
        <div className="loading">
          <span className="eyebrow">CNTXT</span>
          <h2>Verificando sesión...</h2>
        </div>
      </Shell>
    );
  if (authPending && authCheckTimedOut && !authenticated)
    return <LoginFeature error="No fue posible verificar la sesión. Puedes intentar iniciar sesión." />;
  if (!authenticated) return <LoginFeature error={error} />;
  if (maintenance?.enabled && siteAccess?.isAdmin !== true) {
    return (
      <Shell>
        <main className="maintenance-screen" role="status">
          <span className="eyebrow">CNTXT / MANTENIMIENTO</span>
          <h1>El sitio está temporalmente en mantenimiento</h1>
          <p>{maintenance.message || "Intenta de nuevo más tarde."}</p>
          <button className="button subtle" onClick={logout}>
            Cerrar sesión
          </button>
        </main>
      </Shell>
    );
  }
  if (!siteAccess)
    return (
      <Shell>
        <Loading text="Cargando permisos y perfil..." error={error} onLogout={logout} />
      </Shell>
    );

  const permissions: SitePermission[] = siteAccess.permissions;
  const canRegister = permissions.includes("project.register");
  const canEvaluate = permissions.includes("project.evaluate");
  const canSeeResults =
    permissions.includes("results.view_own") ||
    permissions.includes("results.view_assigned") ||
    permissions.includes("results.view_all");
  const navItems = getMainNavigation({
    isSiteAdmin: siteAccess.isAdmin,
    permissions,
    canRegister,
    canEvaluate,
    canSeeResults
  });
  return (
    <Shell>
      <PortalHeader
        logoUrl={logoUrl}
        accountName={session?.user.name || session?.user.email || ""}
        navItems={navItems}
        activeView={activeView}
        onNavigate={setActiveView}
        onLogout={logout}
      />
      <WorkspaceContent
        activeView={activeView}
        siteAccess={siteAccess}
        permissions={permissions}
        authenticated={authenticated}
        context={context}
        catalogs={catalogs}
        contextLoading={busy}
        contextError={error}
        navItems={navItems}
        userName={session?.user.name}
        onNavigate={setActiveView}
        onLogout={logout}
      />
    </Shell>
  );
}

const logout = () => {
  void authClient.signOut();
};

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <div className="page-frame">{children}</div>
    </div>
  );
}
function Loading({ text, error, onLogout }: { text: string; error: string; onLogout: () => void }) {
  return (
    <div className="loading">
      <span className="eyebrow">CNTXT</span>
      <h2>{text}</h2>
      {error && <div className="alert error">{error}</div>}
      <button className="button subtle" onClick={onLogout}>
        Volver al acceso
      </button>
    </div>
  );
}
