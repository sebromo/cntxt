import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type SiteAccess, type SitePermission } from "./api";
import { authClient } from "./auth";
import {
  getMainNavigation,
  getPortalPath,
  getPortalViewFromPath,
  resolvePortalRoute,
  type PortalView
} from "./navigation";
import { LoginFeature } from "./features/authentication/index";
import { useTeacherWorkspace } from "./features/academic-data/index";
import { useStudentSubmissions } from "./features/student-submissions";
import { PortalHeader } from "./app-shell/PortalHeader";
import { WorkspaceContent } from "./app-shell/WorkspaceContent";
import { applySiteBrandingTheme } from "./site-branding";

export function App() {
  const { data: session, isPending: authPending } = authClient.useSession();
  const authenticated = Boolean(session?.user);
  const [authCheckTimedOut, setAuthCheckTimedOut] = useState(false);
  const [siteAccess, setSiteAccess] = useState<SiteAccess | null>(null);
  const [maintenance, setMaintenance] = useState<{ enabled: boolean; message: string } | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [brandingError, setBrandingError] = useState("");
  const [activeView, setActiveView] = useState<PortalView | null>(() =>
    getPortalViewFromPath(window.location.pathname)
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [hasUnsavedTeacherEvaluation, setHasUnsavedTeacherEvaluation] = useState(false);
  const [hasUnsavedAdminChanges, setHasUnsavedAdminChanges] = useState(false);
  const mainContentRef = useRef<HTMLElement>(null);
  const historyIndex = useRef(0);
  const { context, catalogs } = useTeacherWorkspace({ authenticated, siteAccess, setBusy, setError });
  const studentSubmissions = useStudentSubmissions(
    authenticated && siteAccess?.permissions.includes("team.submit") === true,
    session?.user.id
  );
  const hasUnsavedChanges =
    studentSubmissions.hasUnsavedChanges || hasUnsavedTeacherEvaluation || hasUnsavedAdminChanges;
  const unsavedChangesMessage = hasUnsavedAdminChanges
    ? studentSubmissions.hasUnsavedChanges || hasUnsavedTeacherEvaluation
      ? "Hay cambios en formularios académicos y administrativos sin guardar."
      : "Hay cambios administrativos sin guardar."
    : hasUnsavedTeacherEvaluation
      ? studentSubmissions.hasUnsavedChanges
        ? "Hay cambios de evaluación y de entrega sin guardar."
        : "Hay cambios de evaluación sin guardar."
      : "Hay cambios de entrega sin guardar.";

  useEffect(() => {
    if (!authPending) {
      setAuthCheckTimedOut(false);
      return;
    }
    const timeout = window.setTimeout(() => setAuthCheckTimedOut(true), 10_000);
    return () => window.clearTimeout(timeout);
  }, [authPending]);

  useEffect(() => {
    const controller = new AbortController();
    void api
      .siteBranding(controller.signal)
      .then((branding) => {
        if (controller.signal.aborted) return;
        setBannerUrl(branding.bannerUrl);
        applySiteBrandingTheme(branding.theme);
        setBrandingError("");
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setBrandingError(reason instanceof Error ? reason.message : "No fue posible cargar la marca del sitio.");
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSiteAccess(null);
    if (!authenticated) return () => controller.abort();
    void api
      .adminAccess(controller.signal)
      .then(setSiteAccess)
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "No fue posible consultar tus permisos.");
        }
      });
    return () => controller.abort();
  }, [authenticated, session?.user.id]);

  useEffect(() => {
    const controller = new AbortController();
    if (!authenticated) {
      setMaintenance(null);
      return () => controller.abort();
    }
    let active = true;
    let requestGeneration = 0;
    const refresh = () => {
      if (!active || document.visibilityState !== "visible") return;
      const currentGeneration = ++requestGeneration;
      void api
        .maintenanceStatus(controller.signal)
        .then((status) => {
          if (active && currentGeneration === requestGeneration) setMaintenance(status);
        })
        .catch((reason: unknown) => {
          if (active && !controller.signal.aborted && currentGeneration === requestGeneration) {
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
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [authenticated]);

  useEffect(() => {
    const storedIndex = readPortalHistoryIndex(window.history.state);
    if (storedIndex === null) {
      window.history.replaceState({ cntxtPortalIndex: 0 }, "", window.location.href);
    } else {
      historyIndex.current = storedIndex;
    }
  }, []);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const nextView = getPortalViewFromPath(window.location.pathname);
      if (
        hasUnsavedChanges &&
        nextView !== activeView &&
        !window.confirm(`${unsavedChangesMessage} ¿Quieres cambiar de sección?`)
      ) {
        const nextIndex = readPortalHistoryIndex(event.state);
        if (nextIndex !== null) {
          window.history.go(historyIndex.current - nextIndex);
        } else {
          window.history.replaceState(
            { cntxtPortalIndex: historyIndex.current },
            "",
            getPortalPath(activeView ?? "home")
          );
        }
        return;
      }
      const nextIndex = readPortalHistoryIndex(event.state);
      if (nextIndex !== null) historyIndex.current = nextIndex;
      setActiveView(nextView);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [activeView, hasUnsavedChanges, unsavedChangesMessage]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (authenticated && siteAccess) mainContentRef.current?.focus();
  }, [activeView, authenticated, siteAccess]);

  const navigate = (view: PortalView) => {
    if (view === activeView) return;
    if (hasUnsavedChanges && !window.confirm(`${unsavedChangesMessage} ¿Quieres cambiar de sección?`)) {
      return;
    }
    const nextHistoryIndex = historyIndex.current + 1;
    window.history.pushState({ cntxtPortalIndex: nextHistoryIndex }, "", getPortalPath(view));
    historyIndex.current = nextHistoryIndex;
    setActiveView(view);
  };

  const handleLogout = () => {
    if (
      hasUnsavedChanges &&
      !window.confirm(`${unsavedChangesMessage} Si cierras sesión, dejarán de estar disponibles.`)
    ) {
      return;
    }
    void authClient.signOut();
  };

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
    return (
      <LoginFeature error={brandingError || "No fue posible verificar la sesión. Puedes intentar iniciar sesión."} />
    );
  if (!authenticated) return <LoginFeature error={error || brandingError} />;
  if (maintenance?.enabled && siteAccess?.isAdmin !== true) {
    return (
      <Shell>
        <main className="maintenance-screen" role="status">
          <span className="eyebrow">CNTXT / MANTENIMIENTO</span>
          <h1>El sitio está temporalmente en mantenimiento</h1>
          <p>{maintenance.message || "Intenta de nuevo más tarde."}</p>
          <button className="button subtle" type="button" onClick={handleLogout}>
            Cerrar sesión
          </button>
        </main>
      </Shell>
    );
  }
  if (!siteAccess)
    return (
      <Shell>
        <Loading text="Cargando permisos y perfil..." error={error} onLogout={handleLogout} />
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
  const route = activeView
    ? resolvePortalRoute(getPortalPath(activeView), [
        ...navItems.map((item) => item.view),
        ...(siteAccess.isAdmin ? (["server-admin"] as const) : [])
      ])
    : { kind: "not-found" as const };
  return (
    <Shell>
      <a className="skip-link" href="#main-content">
        Saltar al contenido principal
      </a>
      <PortalHeader
        accountName={session?.user.name || session?.user.email || ""}
        navItems={navItems}
        activeView={activeView}
        onNavigate={navigate}
        onLogout={handleLogout}
      />
      <main id="main-content" ref={mainContentRef} tabIndex={-1}>
        {brandingError && (
          <div className="alert error" role="alert">
            {brandingError}
          </div>
        )}
        {route.kind === "view" ? (
          <WorkspaceContent
            activeView={route.view}
            siteAccess={siteAccess}
            permissions={permissions}
            authenticated={authenticated}
            context={context}
            catalogs={catalogs}
            contextLoading={busy}
            contextError={error}
            bannerUrl={bannerUrl}
            onBannerUrlChange={setBannerUrl}
            navItems={navItems}
            userName={session?.user.name}
            studentSubmissions={studentSubmissions}
            onTeacherEvaluationDirtyChange={setHasUnsavedTeacherEvaluation}
            onAdminDirtyChange={setHasUnsavedAdminChanges}
            onNavigate={navigate}
            onLogout={handleLogout}
          />
        ) : (
          <RouteMessage kind={route.kind} onNavigate={navigate} />
        )}
      </main>
    </Shell>
  );
}

function readPortalHistoryIndex(state: unknown): number | null {
  if (typeof state !== "object" || state === null || !("cntxtPortalIndex" in state)) return null;
  const index = state.cntxtPortalIndex;
  return typeof index === "number" && Number.isInteger(index) && index >= 0 ? index : null;
}

function RouteMessage({
  kind,
  onNavigate
}: {
  kind: "forbidden" | "not-found";
  onNavigate: (view: PortalView) => void;
}) {
  const notFound = kind === "not-found";
  return (
    <section className="portal-view route-message" aria-labelledby="route-message-title">
      <h1 id="route-message-title">{notFound ? "Página no encontrada" : "No tienes acceso a esta sección"}</h1>
      <p>
        {notFound
          ? "La dirección no corresponde a una sección disponible."
          : "Tu cuenta no tiene autorización para consultar esta sección."}
      </p>
      <button className="button subtle" type="button" onClick={() => onNavigate("home")}>
        Volver al inicio
      </button>
    </section>
  );
}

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
      <button className="button subtle" type="button" onClick={onLogout}>
        Volver al acceso
      </button>
    </div>
  );
}
