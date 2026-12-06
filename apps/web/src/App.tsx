import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction
} from "react";
import type {
  CatalogItem,
  Catalogos,
  ContextoResponse,
  Curriculo,
  CursoIntegracion,
  Estudiante,
  Grupo,
  Ira,
  ProyectoBorradorResumen,
  ProyectoEquipo,
  ProyectoPayload
} from "@cntxt/shared";
import { api, ApiClientError, type AuthOptions, type SiteAccess, type SitePermission } from "./api";
import { authClient } from "./auth";
import { FORM_HELP } from "./formHelp";
import { getMainNavigation, type PortalView } from "./navigation";

const AdminPanel = lazy(() => import("./AdminPanel").then((module) => ({ default: module.AdminPanel })));
const ServerAdminPanel = lazy(() =>
  import("./ServerAdminPanel").then((module) => ({ default: module.ServerAdminPanel }))
);
const GuestWorkspace = lazy(() => import("./PortalViews").then((module) => ({ default: module.GuestWorkspace })));
const ResultsWorkspace = lazy(() => import("./PortalViews").then((module) => ({ default: module.ResultsWorkspace })));
const StudentWorkspace = lazy(() => import("./PortalViews").then((module) => ({ default: module.StudentWorkspace })));
const TeacherEvaluationWorkspace = lazy(() =>
  import("./PortalViews").then((module) => ({ default: module.TeacherEvaluationWorkspace }))
);

const blankTeam = (number: number): ProyectoEquipo => ({
  numeroProyecto: number,
  titulo: "",
  contexto: [],
  esPia: false,
  integraciones: [],
  estudiantes: []
});

const DropdownContext = createContext<{
  openId: string | null;
  setOpenId: Dispatch<SetStateAction<string | null>>;
} | null>(null);

export function App() {
  const { data: session, isPending: authPending } = authClient.useSession();
  const authenticated = Boolean(session?.user);
  const [context, setContext] = useState<ContextoResponse | null>(null);
  const [catalogs, setCatalogs] = useState<Catalogos | null>(null);
  const [group, setGroup] = useState<Grupo | null>(null);
  const [students, setStudents] = useState<Estudiante[]>([]);
  const [curriculum, setCurriculum] = useState<Curriculo | null>(null);
  const [project, setProject] = useState<ProyectoPayload>(() => emptyPayload(""));
  const [existingProject, setExistingProject] = useState(false);
  const [draftVersion, setDraftVersion] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<ProyectoBorradorResumen[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [siteAccess, setSiteAccess] = useState<SiteAccess | null>(null);
  const [maintenance, setMaintenance] = useState<{ enabled: boolean; message: string } | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<PortalView>("home");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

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

  useEffect(() => {
    if (!authenticated || !siteAccess) return;
    const needsTeacherContext =
      siteAccess.permissions.includes("project.register") || siteAccess.permissions.includes("project.evaluate");
    if (!needsTeacherContext) {
      setContext(null);
      setCatalogs(null);
      return;
    }
    setBusy(true);
    Promise.all([
      api.context(),
      siteAccess.permissions.includes("project.register") ? api.catalogs() : Promise.resolve(null)
    ])
      .then(([loadedContext, loadedCatalogs]) => {
        setContext(loadedContext);
        setCatalogs(loadedCatalogs);
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No fue posible cargar el contexto.")
      )
      .finally(() => setBusy(false));
  }, [authenticated, siteAccess]);

  useEffect(() => {
    if (!authenticated || !siteAccess?.permissions.includes("project.register")) return;
    setDraftsLoading(true);
    api
      .drafts()
      .then(setDrafts)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "No fue posible cargar los borradores.")
      )
      .finally(() => setDraftsLoading(false));
  }, [authenticated, siteAccess]);

  const chooseGroup = async (selected: Grupo) => {
    if (!authenticated || !catalogs) return;
    setGroup(selected);
    setStudents([]);
    setCurriculum(null);
    setDraftVersion(null);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const [studentsResult, curriculumResult, projectResult] = await Promise.allSettled([
        api.students(selected.idGrupo),
        api.curriculum(selected.codigoCurso),
        api.project(selected.idGrupo)
      ]);
      if (studentsResult.status === "fulfilled") setStudents(studentsResult.value.estudiantes);
      if (curriculumResult.status === "fulfilled") setCurriculum(curriculumResult.value);
      if (projectResult.status === "fulfilled") {
        const savedProject = projectResult.value.proyecto;
        const draft = projectResult.value.borrador;
        const payload = draft?.payload ?? (savedProject ? toPayload(savedProject) : emptyPayload(selected.idGrupo));
        setExistingProject(savedProject !== null);
        setDraftVersion(draft?.version ?? null);
        setProject(savedProject ? { ...payload, expectedVersion: savedProject.version } : payload);
      } else {
        setExistingProject(false);
        setDraftVersion(null);
        setProject(emptyPayload(selected.idGrupo));
      }
      const missingCurriculum =
        curriculumResult.status === "rejected" &&
        curriculumResult.reason instanceof ApiClientError &&
        curriculumResult.reason.code === "CURRICULUM_NOT_FOUND";
      const failures = [studentsResult, projectResult].filter(
        (result): result is PromiseRejectedResult => result.status === "rejected"
      );
      const curriculumFailure =
        curriculumResult.status === "rejected" && !missingCurriculum ? curriculumResult : undefined;
      const reason = failures[0]?.reason ?? curriculumFailure?.reason;
      if (reason) {
        setError(reason instanceof Error ? reason.message : "No fue posible cargar todos los datos del grupo.");
      }
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!authenticated) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.saveProject(project);
      setProject((current) => ({ ...current, expectedVersion: saved.version }));
      setExistingProject(true);
      setDraftVersion(null);
      setDrafts((current) => current.filter((draft) => draft.idGrupo !== project.idGrupo));
      setMessage(`Proyecto ${saved.idProyectoAula} ${saved.actualizado ? "actualizado" : "creado"}.`);
    } catch (reason) {
      if (reason instanceof ApiClientError && reason.status === 422) setError(reason.message);
      else setError(reason instanceof Error ? reason.message : "No fue posible guardar el proyecto.");
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!authenticated || !group) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.saveDraft(project, draftVersion ?? undefined);
      const payload = {
        ...saved.payload,
        ...(project.expectedVersion === undefined ? {} : { expectedVersion: project.expectedVersion })
      };
      setProject(payload);
      setDraftVersion(saved.version);
      setDrafts((current) => [
        { idGrupo: group.idGrupo, titulo: saved.payload.titulo, fechaActualizacion: saved.fechaActualizacion },
        ...current.filter((draft) => draft.idGrupo !== group.idGrupo)
      ]);
      setMessage("Borrador guardado. Puedes retomarlo desde esta página.");
      setGroup(null);
      setStudents([]);
      setCurriculum(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible guardar el borrador.");
    } finally {
      setBusy(false);
    }
  };

  if (authPending)
    return (
      <Shell>
        <div className="loading">
          <span className="eyebrow">CNTXT</span>
          <h2>Verificando sesión...</h2>
        </div>
      </Shell>
    );
  if (!authenticated) return <Login error={error} />;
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
  const adminView = activeView === "site-admin" || activeView === "academic-admin";

  return (
    <Shell>
      <header className="portal-header">
        <button className="portal-brand" onClick={() => setActiveView("home")} aria-label="CNTXT, ir al inicio">
          {logoUrl ? <img src={logoUrl} alt="" /> : <strong>CNTXT</strong>}
          <span>Proyectos de aula</span>
        </button>
        <nav className="portal-nav" aria-label="Navegación principal">
          {navItems.map((item) => (
            <button
              key={item.view}
              className={activeView === item.view ? "active" : ""}
              aria-current={activeView === item.view ? "page" : undefined}
              onClick={() => setActiveView(item.view)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="portal-account">
          <span>{session?.user.name || session?.user.email}</span>
          <button className="button subtle" onClick={logout}>
            Cerrar sesión
          </button>
        </div>
      </header>
      {adminView && (
        <Suspense
          fallback={
            <div className="loading" role="status">
              Cargando administración...
            </div>
          }
        >
          <AdminPanel
            isSiteAdmin={siteAccess.isAdmin}
            permissions={permissions}
            onClose={() => setActiveView("home")}
          />
        </Suspense>
      )}
      {activeView === "server-admin" && siteAccess.isAdmin && (
        <Suspense
          fallback={
            <div className="loading" role="status">
              Cargando configuración del servidor...
            </div>
          }
        >
          <ServerAdminPanel onClose={() => setActiveView("home")} />
        </Suspense>
      )}
      {activeView === "register" &&
        (context && catalogs ? (
          <>
            <section className="identity">
              <div>
                <span className="label">Nombre</span>
                <strong>
                  {`${context.docente.nombreDocente} ${context.docente.apellidoDocente}`.trim() ||
                    "Usuario institucional"}
                </strong>
              </div>
              <div>
                <span className="label">Cuenta</span>
                <strong>{context.docente.emailDocenteInstitucional}</strong>
              </div>
            </section>
            <main className="workspace">
              <aside className="group-list">
                <div className="section-heading">
                  <span className="eyebrow">MIS GRUPOS</span>
                  <span className="count">{context.grupos.length}</span>
                </div>
                {context.grupos.map((item) => (
                  <button
                    key={item.idGrupo}
                    className={`group-card ${group?.idGrupo === item.idGrupo ? "selected" : ""}`}
                    onClick={() => void chooseGroup(item)}
                  >
                    <span>{item.codigoCurso}</span>
                    <strong>{item.nombreCurso || "Curso sin nombre"}</strong>
                    <small>Grupo {item.numeroGrupo}</small>
                    {drafts.some((draft) => draft.idGrupo === item.idGrupo) && (
                      <small className="draft-badge">Borrador guardado</small>
                    )}
                  </button>
                ))}
              </aside>
              <section className="editor">
                {!group ? (
                  <EmptyState
                    drafts={drafts}
                    groups={context.grupos}
                    loading={draftsLoading}
                    message={message}
                    error={error}
                    onOpenDraft={(selected) => void chooseGroup(selected)}
                  />
                ) : (
                  <ProjectEditorWithFeatures
                    project={project}
                    setProject={setProject}
                    group={group}
                    students={students}
                    catalogs={catalogs}
                    curriculum={curriculum}
                    existing={existingProject}
                    isDraft={draftVersion !== null}
                    busy={busy}
                    message={message}
                    error={error}
                    onSave={() => void save()}
                    onSaveDraft={() => void saveDraft()}
                  />
                )}
              </section>
            </main>
          </>
        ) : (
          <Loading text="Cargando los grupos asignados..." error={error} onLogout={logout} />
        ))}
      {activeView === "evaluate" &&
        (context ? (
          <Suspense
            fallback={
              <div className="loading" role="status">
                Cargando espacio de evaluación...
              </div>
            }
          >
            <TeacherEvaluationWorkspace groups={context.grupos} />
          </Suspense>
        ) : (
          <Loading text="Cargando grupos..." error={error} onLogout={logout} />
        ))}
      {activeView === "student-work" && (
        <Suspense
          fallback={
            <div className="loading" role="status">
              Cargando espacio estudiantil...
            </div>
          }
        >
          <StudentWorkspace
            canChoose={permissions.includes("team.choose")}
            canSubmit={permissions.includes("team.submit")}
          />
        </Suspense>
      )}
      {activeView === "results" && (
        <Suspense
          fallback={
            <div className="loading" role="status">
              Cargando resultados...
            </div>
          }
        >
          <ResultsWorkspace />
        </Suspense>
      )}
      {activeView === "guest" && (
        <Suspense
          fallback={
            <div className="loading" role="status">
              Cargando proyectos...
            </div>
          }
        >
          <GuestWorkspace />
        </Suspense>
      )}
      {activeView === "home" && (
        <section className="portal-home" aria-labelledby="portal-home-title">
          <span className="eyebrow">CNTXT · ESPACIO DE TRABAJO</span>
          <h1 id="portal-home-title">Bienvenido{session?.user.name ? `, ${session.user.name}` : ""}</h1>
          <p>
            Accede a las herramientas disponibles para tus roles: {siteAccess.roles.join(", ") || "sin rol asignado"}.
          </p>
          <img
            className="institution-banner"
            src="https://lh3.googleusercontent.com/d/1hUwddEefG1UiQgir6NPqTWfjC77BH8-H"
            alt="Banner institucional de la Institución Universitaria Pascual Bravo"
          />
          {navItems.length === 1 ? (
            <div className="alert">
              Tu cuenta aún no tiene permisos de trabajo asignados. Contacta al administrador del sitio.
            </div>
          ) : (
            <div className="portal-shortcuts">
              {navItems
                .filter((item) => item.view !== "home")
                .map((item) => (
                  <button className="portal-shortcut" key={item.view} onClick={() => setActiveView(item.view)}>
                    <strong>{item.label}</strong>
                    <span>Ir al espacio</span>
                  </button>
                ))}
            </div>
          )}
        </section>
      )}
    </Shell>
  );
}

const emptyPayload = (idGrupo: string): ProyectoPayload => ({
  idGrupo,
  autorizacionDatos: false,
  titulo: "",
  enunciado: "",
  listaIras: [],
  listaEvidenciasProducto: [],
  listaEvidenciasDesempeno: [],
  ModalidadMuestra: "",
  detalleModalidadMuestra: "",
  listaLineasInvest: [],
  listaAgendaCteiEx: [],
  listaProyectos: [blankTeam(1)]
});
const toPayload = (project: {
  idProyectoAula: string;
  version: number;
  idGrupo: string;
  titulo: string;
  enunciado: string;
  autorizacionDatos: boolean;
  listaIras: string[];
  listaEvidenciasProducto: string[];
  listaEvidenciasDesempeno: string[];
  ModalidadMuestra: string;
  detalleModalidadMuestra: string;
  listaLineasInvest: string[];
  listaAgendaCteiEx: string[];
  listaProyectos: ProyectoEquipo[];
}): ProyectoPayload => ({ ...project, expectedVersion: project.version });
const logout = () => {
  void authClient.signOut();
};

function Login({ error }: { error: string }) {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [googleDomain, setGoogleDomain] = useState("");
  const [authOptions, setAuthOptions] = useState<AuthOptions | null>(null);
  const [siteLogoUrl, setSiteLogoUrl] = useState<string | null>(null);
  useEffect(() => {
    void api
      .authOptions()
      .then(setAuthOptions)
      .catch((reason: unknown) => {
        setLocalError(reason instanceof Error ? reason.message : "No fue posible cargar los métodos de acceso.");
      });
    void api
      .siteBranding()
      .then(({ logoUrl }) => setSiteLogoUrl(logoUrl))
      .catch((reason: unknown) =>
        setLocalError(reason instanceof Error ? reason.message : "No fue posible cargar el logo del sitio.")
      );
  }, []);
  const passwordLoginEnabled = authOptions?.passwordEnabled === true;
  const googleDomains = authOptions?.googleEnabled ? authOptions.googleDomains : [];
  const googleLoginEnabled = googleDomains.length > 0;
  const selectedGoogleDomain = googleDomains.includes(googleDomain) ? googleDomain : (googleDomains[0] ?? "");
  return (
    <main className="login">
      <aside className="login-visual" aria-label="CNTXT, proyectos de aula">
        <div className="login-visual-brand">
          {siteLogoUrl ? <img src={siteLogoUrl} alt="CNTXT" /> : <strong>CNTXT</strong>}
          <span>PROYECTOS DE AULA</span>
        </div>
        <div className="login-visual-copy">
          <span>APRENDIZAJE CON CONTEXTO</span>
          <h2>Conecta el currículo con cada proyecto.</h2>
          <p>Un espacio para integrar matrícula, currículo y experiencias de aula.</p>
        </div>
        <small>Institución Universitaria Pascual Bravo</small>
      </aside>
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-brand-mark" aria-label="CNTXT">
          {siteLogoUrl ? <img src={siteLogoUrl} alt="" /> : "CNTXT"}
        </div>
        <span className="login-kicker">ACCESO A CNTXT</span>
        <h1 id="login-title">Le damos la bienvenida!</h1>
        <p className="login-intro">Ingresa para continuar con tus proyectos de aula.</p>
        <div className="login-access-note">
          <strong>Acceso restringido</strong>
          <span>Solo pueden ingresar cuentas con dominios autorizados para esta instalación.</span>
        </div>
        <div className="login-actions">
          {passwordLoginEnabled && (
            <>
              <h2 className="login-method-heading">Cuenta local</h2>
              <form
                className="login-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setBusy(true);
                  setLocalError("");
                  void authClient.signIn
                    .email({ email, password, callbackURL: window.location.origin })
                    .then(({ error: signInError }) => {
                      if (signInError) setLocalError(signInError.message ?? "No fue posible iniciar sesión.");
                    })
                    .catch((reason: unknown) =>
                      setLocalError(reason instanceof Error ? reason.message : "No fue posible iniciar sesión.")
                    )
                    .finally(() => setBusy(false));
                }}
              >
                <label className="field-label">
                  Correo institucional
                  <input
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="nombre@institucion.edu"
                  />
                </label>
                <label className="field-label">
                  Contraseña
                  <input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <button className="button primary" type="submit" disabled={busy}>
                  {busy ? "Ingresando..." : "Ingresar con correo y contraseña"}
                </button>
              </form>
            </>
          )}
          {passwordLoginEnabled && googleLoginEnabled && <div className="login-divider">o</div>}
          {googleLoginEnabled && (
            <>
              <label className="field-label login-domain-select">
                Dominio autorizado
                <select value={selectedGoogleDomain} onChange={(event) => setGoogleDomain(event.target.value)}>
                  {googleDomains.map((domain) => (
                    <option key={domain} value={domain}>
                      @{domain}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button login-google"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setLocalError("");
                  const isConsumerGoogleDomain = ["gmail.com", "googlemail.com"].includes(selectedGoogleDomain);
                  void authClient.signIn
                    .social({
                      provider: "google",
                      callbackURL: window.location.origin,
                      ...(!isConsumerGoogleDomain ? { additionalParams: { hd: selectedGoogleDomain } } : {})
                    })
                    .then(({ error: signInError }) => {
                      if (signInError) setLocalError(signInError.message ?? "No fue posible iniciar sesión.");
                    })
                    .catch((reason: unknown) =>
                      setLocalError(reason instanceof Error ? reason.message : "No fue posible iniciar sesión.")
                    )
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Abriendo Google..." : `Continuar con Google · @${selectedGoogleDomain}`}
              </button>
              <small>La selección orienta el acceso; el servidor valida el dominio del correo verificado.</small>
            </>
          )}
          {!authOptions && !localError && <small role="status">Cargando métodos de acceso…</small>}
          {(error || localError) && (
            <div className="alert error" role="alert">
              {error || localError}
            </div>
          )}
        </div>
      </section>
    </main>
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
      <button className="button subtle" onClick={onLogout}>
        Volver al acceso
      </button>
    </div>
  );
}
function EmptyState({
  drafts,
  groups,
  loading,
  message,
  error,
  onOpenDraft
}: {
  drafts: ProyectoBorradorResumen[];
  groups: Grupo[];
  loading: boolean;
  message: string;
  error: string;
  onOpenDraft: (group: Grupo) => void;
}) {
  return (
    <div className="empty">
      <span className="eyebrow">INICIO</span>
      {groups.length === 0 ? (
        <>
          <h2>No se identificaron cursos para esta cuenta.</h2>
          <p>
            Si debería aparecer un curso para tu nombre y correo institucional, contacta al administrador académico.
          </p>
        </>
      ) : (
        <>
          <h2>Elige un grupo para abrir su proyecto de aula.</h2>
          <p>La matrícula, el currículo y los catálogos se cargarán al seleccionar un grupo.</p>
        </>
      )}
      {message && (
        <div className="alert success" role="status">
          {message}
        </div>
      )}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {loading && <p>Buscando borradores...</p>}
      {!loading && drafts.length > 0 && (
        <section className="draft-list" aria-labelledby="draft-list-title">
          <h3 id="draft-list-title">Borradores para continuar</h3>
          {drafts.map((draft) => {
            const group = groups.find((item) => item.idGrupo === draft.idGrupo);
            if (!group) return null;
            return (
              <button className="draft-card" key={draft.idGrupo} onClick={() => onOpenDraft(group)}>
                <span className="draft-badge">Borrador</span>
                <strong>{draft.titulo.trim() || "Proyecto sin título"}</strong>
                <small>
                  {group.codigoCurso} · {group.nombreCurso} · Grupo {group.numeroGrupo}
                </small>
                <small>Guardado: {new Date(draft.fechaActualizacion).toLocaleString()}</small>
                <span className="draft-resume">Continuar proyecto →</span>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}

function ProjectEditorV2({
  project,
  setProject,
  group,
  students,
  catalogs,
  curriculum,
  existing,
  isDraft,
  busy,
  message,
  error,
  onSave,
  onSaveDraft
}: {
  project: ProyectoPayload;
  setProject: Dispatch<SetStateAction<ProyectoPayload>>;
  group: Grupo;
  students: Estudiante[];
  catalogs: Catalogos;
  curriculum: Curriculo | null;
  existing: boolean;
  isDraft: boolean;
  busy: boolean;
  message: string;
  error: string;
  onSave: () => void;
  onSaveDraft: () => void;
}) {
  const update = <K extends keyof ProyectoPayload>(key: K, value: ProyectoPayload[K]) =>
    setProject((current) => ({ ...current, [key]: value }));
  const updateTeam = (index: number, patch: Partial<ProyectoEquipo>) =>
    setProject((current) => ({
      ...current,
      listaProyectos: current.listaProyectos.map((team, teamIndex) =>
        teamIndex === index ? { ...team, ...patch } : team
      )
    }));
  const options = students
    .map((student) => ({
      id: student.identificacion,
      label: `${student.nombres} ${student.apellidos}`.trim() || student.identificacion
    }))
    .filter((student) => student.id);
  const [policyOpen, setPolicyOpen] = useState(false);
  return (
    <div className="form-panel">
      <div className="editor-heading">
        <div>
          <h2>
            {isDraft ? "Continúa tu borrador" : existing ? "Actualiza el proyecto" : "Registro de proyecto de aula"}
          </h2>
          <p>
            {group.codigoCurso} / Grupo {group.numeroGrupo} - {group.nombreCurso || "Curso sin nombre"} ·{" "}
            {students.length} estudiantes matriculados
          </p>
        </div>
        <span className="status">
          {busy ? "Guardando" : isDraft ? "Borrador guardado" : existing ? "Enviado" : "Sin guardar"}
        </span>
      </div>
      <section className="legacy-card">
        <h3 className="legacy-card-header">Experiencia de aprendizaje planteada</h3>
        <div className="legacy-card-body">
          <Field label="Título de la experiencia de aprendizaje" helpId="nombreExperiencia">
            <input
              value={project.titulo}
              onChange={(event) => update("titulo", event.target.value)}
              placeholder="Ejemplo: Diseño de una máquina sostenible"
            />
          </Field>
          <Field label="Descripción de la experiencia de aprendizaje" helpId="descripcionExperiencia">
            <textarea
              value={project.enunciado}
              onChange={(event) => update("enunciado", event.target.value)}
              placeholder="Describa la experiencia, sus objetivos, actividades y resultados esperados."
              rows={5}
            />
          </Field>
          <div className="selector-row">
            <IraSelector
              curriculum={curriculum}
              values={project.listaIras}
              onChange={(value) => update("listaIras", value)}
            />
            <CatalogChecks
              label="Líneas de investigación"
              helpId="lineasInvestigacion"
              values={project.listaLineasInvest}
              options={catalogs.LineasInvestigacion}
              onChange={(value) => update("listaLineasInvest", value)}
            />
          </div>
          <div className="selector-row">
            <CatalogChecks
              label="Evidencias de producto"
              helpId="evidenciasProducto"
              values={project.listaEvidenciasProducto}
              options={catalogs.EvidenciasProducto}
              onChange={(value) => update("listaEvidenciasProducto", value)}
            />
            <CatalogChecks
              label="Evidencias de desempeño"
              helpId="evidenciasDesempeno"
              values={project.listaEvidenciasDesempeno}
              options={catalogs.EvidenciasDesempeno}
              onChange={(value) => update("listaEvidenciasDesempeno", value)}
            />
          </div>
          <div className="selector-row">
            <CatalogSelect
              label="Espacio de presentación o entrega"
              helpId="modalidadMuestra"
              placeholder="Seleccionar espacio de presentación o entrega"
              value={project.ModalidadMuestra}
              options={catalogs.ModalidadesMuestra}
              onChange={(value) => update("ModalidadMuestra", value)}
            />
            <CatalogChecks
              label="Agenda CTeI+Ex"
              helpId="agendaCteiEx"
              values={project.listaAgendaCteiEx}
              options={catalogs.AgendaCTEIEx}
              onChange={(value) => update("listaAgendaCteiEx", value)}
            />
          </div>
          {project.ModalidadMuestra && (
            <Field label="Información adicional de la presentación o entrega" helpId="informacionModalidad">
              <textarea
                value={project.detalleModalidadMuestra}
                onChange={(event) => update("detalleModalidadMuestra", event.target.value)}
                rows={4}
                maxLength={2000}
                placeholder="Si tiene requerimientos específicos de montaje y logística que requiere para su curso indíquelos aquí, de lo contrario escriba N/A. Si su entrega es en aula abierta, cerrada o externa, indique fecha, hora y lugar."
              />
            </Field>
          )}
        </div>
      </section>
      <section className="legacy-card">
        <h3 className="legacy-card-header">Asignación de equipos de estudiantes</h3>
        <div className="legacy-card-body">
          <p className="helper-copy">
            Registre los integrantes de cada equipo de estudiantes según como usted haya establecido la división de su
            curso. Deberá registrar un equipo por cada grupo de estudiantes, independientemente de que todos hagan el
            mismo proyecto o no.
          </p>
          {project.listaProyectos.map((team, index) => (
            <div className="team" key={team.numeroProyecto}>
              <div className="team-title">
                <span>
                  Integrantes del equipo {team.numeroProyecto}{" "}
                  <HelpButton
                    helpId="integrantesEquipo"
                    text="Seleccione los estudiantes que realmente conforman este equipo de trabajo."
                  />
                </span>
                <button
                  type="button"
                  className="button danger"
                  onClick={() =>
                    update(
                      "listaProyectos",
                      project.listaProyectos.filter((_, teamIndex) => teamIndex !== index)
                    )
                  }
                >
                  Eliminar proyecto
                </button>
              </div>
              <StudentSelector
                options={options}
                teams={project.listaProyectos}
                teamIndex={index}
                onChange={(value) => updateTeam(index, { estudiantes: value })}
              />
              <Field label="Título del proyecto del equipo" helpId="tituloProyectoEquipo">
                <input
                  value={team.titulo}
                  onChange={(event) => updateTeam(index, { titulo: event.target.value })}
                  placeholder="Ej: Diseño de una máquina trituradora"
                />
              </Field>
              <CatalogChecks
                label="Ámbito de contextualización / articulación"
                helpId="contextoProyecto"
                values={team.contexto}
                options={catalogs.ContextoProyectos}
                onChange={(value) => updateTeam(index, { contexto: value })}
              />
              <Field label="¿Es un Proyecto de Aula (PA) o un Proyecto Integrador de Aula (PIA)?" helpId="tipoProyecto">
                <select
                  value={team.esPia ? "PIA" : "PA"}
                  onChange={(event) =>
                    updateTeam(index, {
                      esPia: event.target.value === "PIA",
                      integraciones: event.target.value === "PIA" ? team.integraciones : []
                    })
                  }
                >
                  <option value="">Seleccionar tipo de proyecto</option>
                  <option value="PA">PA</option>
                  <option value="PIA">PIA</option>
                </select>
              </Field>
              {team.esPia && (
                <PiaSelector
                  selected={team.integraciones}
                  onChange={(value) => updateTeam(index, { integraciones: value })}
                />
              )}
            </div>
          ))}
          <button
            type="button"
            className="button success-button"
            onClick={() =>
              update("listaProyectos", [...project.listaProyectos, blankTeam(project.listaProyectos.length + 1)])
            }
          >
            + Agregar equipo de estudiantes
          </button>
        </div>
      </section>
      <div className="consent-area">
        <label className="consent">
          <input
            type="checkbox"
            checked={project.autorizacionDatos}
            onChange={(event) => update("autorizacionDatos", event.target.checked)}
          />{" "}
          He leído y autorizo el tratamiento de los datos personales necesarios para registrar, organizar y divulgar la
          información de este Proyecto de Aula, de acuerdo con la{" "}
          <button type="button" className="policy-link" onClick={() => setPolicyOpen(true)}>
            política de tratamiento de datos
          </button>
          .
        </label>
        {!project.autorizacionDatos && (
          <p className="helper-copy">
            Puedes guardar el borrador sin esta autorización. Para proteger los datos, no se guardarán estudiantes ni
            sus asignaciones hasta que autorices su tratamiento.
          </p>
        )}
        {message && (
          <div className="alert success" role="status">
            {message}
          </div>
        )}
        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        <div className="save-actions">
          <button className="button subtle save" disabled={busy} onClick={onSaveDraft}>
            {busy ? "Guardando..." : "Guardar borrador"}
          </button>
          <button className="button primary save" disabled={busy} onClick={onSave}>
            {busy
              ? "Guardando..."
              : isDraft
                ? "Finalizar proyecto"
                : existing
                  ? "Actualizar proyecto"
                  : "Guardar Registro"}
          </button>
        </div>
      </div>
      {policyOpen && (
        <div className="help-backdrop" role="presentation" onClick={() => setPolicyOpen(false)}>
          <div
            className="help-modal policy-modal"
            role="dialog"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="help-modal-header">
              <strong>Tratamiento de datos personales</strong>
              <button type="button" onClick={() => setPolicyOpen(false)} aria-label="Cerrar">
                ×
              </button>
            </div>
            <p>
              La Institución Universitaria Pascual Bravo tratará los datos personales suministrados en este formulario
              para registrar, organizar, gestionar y divulgar la información de los Proyectos de Aula, así como para
              elaborar las constancias relacionadas con estas actividades.
            </p>
            <p>
              El tratamiento se realizará conforme a la normativa colombiana sobre protección de datos personales y a la
              política institucional vigente. El titular podrá ejercer sus derechos de conocer, actualizar, rectificar,
              solicitar la supresión de sus datos o retirar la autorización, cuando sea procedente, a través de los
              canales institucionales definidos.
            </p>
            <p className="legacy-muted">
              La información detallada, los canales de atención y los demás derechos aplicables se encuentran en la
              política institucional de tratamiento de datos personales.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function StudentSelector({
  options,
  teams,
  teamIndex,
  onChange
}: {
  options: Array<{ id: string; label: string }>;
  teams: ProyectoEquipo[];
  teamIndex: number;
  onChange: (value: ProyectoEquipo["estudiantes"]) => void;
}) {
  const selected = new Set(teams[teamIndex]?.estudiantes.map((student) => student.identificacion) ?? []);
  const assignedElsewhere = new Set(
    teams.flatMap((team, index) =>
      index === teamIndex ? [] : team.estudiantes.map((student) => student.identificacion)
    )
  );
  return (
    <MultiSelectDropdown
      label="Integrantes del equipo"
      options={options}
      values={[...selected]}
      disabledValues={[...assignedElsewhere]}
      onChange={(value) => {
        const next = new Set(value);
        onChange(
          [...next].map((identificacion) => ({
            identificacion,
            equipoNumero: teams[teamIndex]?.numeroProyecto ?? teamIndex + 1
          }))
        );
      }}
      emptyText="No hay estudiantes disponibles."
    />
  );
}

function ProjectEditorWithFeatures({
  project,
  setProject,
  group,
  students,
  catalogs,
  curriculum,
  existing,
  isDraft,
  busy,
  message,
  error,
  onSave,
  onSaveDraft
}: {
  project: ProyectoPayload;
  setProject: Dispatch<SetStateAction<ProyectoPayload>>;
  group: Grupo;
  students: Estudiante[];
  catalogs: Catalogos;
  curriculum: Curriculo | null;
  existing: boolean;
  isDraft: boolean;
  busy: boolean;
  message: string;
  error: string;
  onSave: () => void;
  onSaveDraft: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <DropdownContext.Provider value={{ openId, setOpenId }}>
      <ProjectEditorV2
        project={project}
        setProject={setProject}
        group={group}
        students={students}
        catalogs={catalogs}
        curriculum={curriculum}
        existing={existing}
        isDraft={isDraft}
        busy={busy}
        message={message}
        error={error}
        onSave={onSave}
        onSaveDraft={onSaveDraft}
      />
    </DropdownContext.Provider>
  );
}

function IraSelector({
  curriculum,
  values,
  onChange
}: {
  curriculum: Curriculo | null;
  values: string[];
  onChange: (value: string[]) => void;
}) {
  const [manual, setManual] = useState("");
  const keyFor = (ira: Ira, index: number) => String(ira.id ?? ira.indicador ?? ira.nombre ?? index);
  const labelFor = (ira: Ira) => {
    const hierarchy = [ira.uraNombre, ira.eraNombre, ira.codigo].filter(Boolean).join(" · ");
    const indicator = ira.indicador ?? ira.nombre ?? ira.descripcion ?? "";
    return [hierarchy, indicator].filter(Boolean).join(" — ") || String(ira.id ?? "IRA");
  };
  const addManual = () => {
    const value = manual.trim();
    if (value && !values.some((item) => item.toLowerCase() === value.toLowerCase())) onChange([...values, value]);
    setManual("");
  };
  const options = (curriculum?.iras ?? []).map((ira, index) => ({ id: keyFor(ira, index), label: labelFor(ira) }));
  const manualValues = values.filter((value) => !options.some((option) => option.id === value));
  return (
    <fieldset className="checks ira-section">
      <legend>
        Indicadores de Resultado de Aprendizaje (IRA){" "}
        <HelpButton
          helpId="resultadosAprendizaje"
          text="Seleccione los indicadores asociados al proyecto. Si el currículo no tiene IRA disponibles, puede registrarlos manualmente."
        />
      </legend>
      {options.length ? (
        <MultiSelectDropdown
          label="Seleccionar resultados de aprendizaje"
          options={options}
          values={values.filter((value) => options.some((option) => option.id === value))}
          onChange={(next) => onChange([...next, ...manualValues])}
        />
      ) : (
        <div className="ira-empty-alert">
          <strong>⚠️ No hay resultados de aprendizaje disponibles para este curso.</strong>
          <small>Puede registrar manualmente los resultados de aprendizaje asociados al proyecto.</small>
        </div>
      )}
      {!options.length && (
        <div className="manual-ira">
          <input
            value={manual}
            onChange={(event) => setManual(event.target.value)}
            placeholder="Escriba el resultado de aprendizaje"
          />
          <button type="button" className="button subtle" onClick={addManual}>
            + Agregar
          </button>
        </div>
      )}
      {manualValues.map((value) => (
        <span className="manual-chip" key={value}>
          {value}
          <button
            type="button"
            onClick={() => onChange(values.filter((item) => item !== value))}
            aria-label={`Eliminar IRA ${value}`}
          >
            ×
          </button>
        </span>
      ))}
    </fieldset>
  );
}

function PiaSelector({
  selected,
  onChange
}: {
  selected: ProyectoEquipo["integraciones"];
  onChange: (value: ProyectoEquipo["integraciones"]) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CursoIntegracion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const search = async () => {
    if (query.trim().length < 2) return;
    setBusy(true);
    setError("");
    try {
      setResults((await api.searchCourses(query)).cursos);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible buscar cursos.");
    } finally {
      setBusy(false);
    }
  };
  const toggle = (course: CursoIntegracion, checked: boolean) => {
    const integration = {
      idGrupo: course.idGrupo,
      nombreCurso: course.nombreCurso,
      nombreDocente: course.nombreDocente,
      apellidoDocente: course.apellidoDocente
    };
    onChange(checked ? [...selected, integration] : selected.filter((item) => item.idGrupo !== course.idGrupo));
  };
  return (
    <fieldset className="checks">
      <legend>
        Integración PIA{" "}
        <HelpButton
          helpId="integracionProyecto"
          text="Busque y seleccione el curso o estrategia institucional con el que el proyecto se articula."
        />
      </legend>
      <div className="field-grid">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Código o curso" />
        <button type="button" className="button subtle" disabled={busy} onClick={() => void search()}>
          {busy ? "Buscando..." : "Buscar curso"}
        </button>
      </div>
      {error && <small className="alert error">{error}</small>}
      {results.map((course) => (
        <label key={course.idGrupo}>
          <input
            type="checkbox"
            checked={selected.some((item) => item.idGrupo === course.idGrupo)}
            onChange={(event) => toggle(course, event.target.checked)}
          />{" "}
          {course.codigoCursoFuncional} · {course.nombreCurso} · Grupo {course.numeroGrupo} · {course.nombreDocente}{" "}
          {course.apellidoDocente}
        </label>
      ))}
      {selected.map((course) => (
        <small key={course.idGrupo}>
          Seleccionado: {course.nombreCurso} ({course.idGrupo})
        </small>
      ))}
    </fieldset>
  );
}

function MultiSelectDropdown({
  label,
  options,
  values,
  onChange,
  disabledValues = [],
  emptyText = "No hay opciones disponibles."
}: {
  label: string;
  options: Array<{ id: string; label: string }>;
  values: string[];
  onChange: (value: string[]) => void;
  disabledValues?: string[];
  emptyText?: string;
}) {
  const dropdown = useContext(DropdownContext);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const open = dropdown?.openId === menuId;
  const selected = new Set(values);
  const disabled = new Set(disabledValues);
  const setOpen = (next: boolean) => {
    if (!dropdown) throw new Error("MultiSelectDropdown must be rendered inside ProjectEditorWithFeatures.");
    dropdown.setOpenId(next ? menuId : null);
  };
  useEffect(() => {
    if (!open) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);
  if (!dropdown) throw new Error("MultiSelectDropdown must be rendered inside ProjectEditorWithFeatures.");
  return (
    <div className={`multi-select ${open ? "open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="multi-select-trigger"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${label}${values.length ? `: ${values.length} seleccionadas` : ""}`}
      >
        <span>{values.length ? `${values.length} opciones seleccionadas` : label}</span>
        <span className="multi-select-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className="multi-select-menu" id={menuId} role="group" aria-label={label}>
          {options.length ? (
            options.map((option) => (
              <label key={option.id} className={disabled.has(option.id) ? "disabled" : ""}>
                <input
                  type="checkbox"
                  checked={selected.has(option.id)}
                  disabled={disabled.has(option.id)}
                  onChange={(event) =>
                    onChange(
                      event.target.checked ? [...values, option.id] : values.filter((value) => value !== option.id)
                    )
                  }
                />
                {option.label}
              </label>
            ))
          ) : (
            <small>{emptyText}</small>
          )}
        </div>
      )}
    </div>
  );
}

function HelpButton({ text, helpId }: { text: string; helpId?: string }) {
  const [open, setOpen] = useState(false);
  const help = helpId ? FORM_HELP[helpId] : undefined;
  return (
    <>
      <button
        type="button"
        className="help-button"
        onClick={() => setOpen(true)}
        aria-label={`Abrir ayuda${help?.titulo ? `: ${help.titulo}` : ""}`}
      >
        i
      </button>
      {open && (
        <div className="help-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <div className="help-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <div className="help-modal-header">
              <strong>{help?.titulo ?? "Ayuda del formulario"}</strong>
              <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar ayuda">
                ×
              </button>
            </div>
            {help ? (
              <div className="help-content" dangerouslySetInnerHTML={{ __html: help.contenido }} />
            ) : (
              <p>{text}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Field({ label, children, helpId }: { label: string; children: ReactNode; helpId?: string }) {
  return (
    <label className="field-label">
      <span>
        {label}{" "}
        <HelpButton
          helpId={helpId}
          text={`Complete el campo ${label.toLowerCase()} con la información correspondiente al proyecto.`}
        />
      </span>
      {children}
    </label>
  );
}
function CatalogSelect({
  label,
  value,
  options,
  onChange,
  helpId,
  placeholder = "Selecciona..."
}: {
  label: string;
  value: string;
  options: CatalogItem[];
  onChange: (value: string) => void;
  helpId?: string;
  placeholder?: string;
}) {
  return (
    <Field label={label} helpId={helpId}>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.nombre}
          </option>
        ))}
      </select>
    </Field>
  );
}
function CatalogChecks({
  label,
  values,
  options,
  onChange,
  helpId
}: {
  label: string;
  values: string[];
  options: CatalogItem[];
  onChange: (value: string[]) => void;
  helpId?: string;
}) {
  return (
    <fieldset className="checks">
      <legend>
        {label} <HelpButton helpId={helpId} text={`Seleccione una o varias opciones para ${label.toLowerCase()}.`} />
      </legend>
      <MultiSelectDropdown
        label={`Seleccionar ${label.toLowerCase()}`}
        options={options.map((option) => ({ id: option.id, label: option.nombre }))}
        values={values}
        onChange={onChange}
      />
    </fieldset>
  );
}
