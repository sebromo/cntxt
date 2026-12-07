import { lazy, Suspense } from "react";
import type { Catalogos, ContextoResponse } from "@cntxt/shared";
import type { SiteAccess, SitePermission } from "../api";
import type { PortalView } from "../navigation";
import type { StudentSubmissionsState } from "../features/student-submissions";
import { PortalHome } from "./PortalHome";

const AdminPanel = lazy(() =>
  import("../features/access-control/index").then((module) => ({ default: module.AdminPanel }))
);
const AcademicAdminFeature = lazy(() =>
  import("../features/academic-admin/index").then((module) => ({ default: module.AcademicAdminFeature }))
);
const GuestWorkspace = lazy(() =>
  import("../features/guest-access/index").then((module) => ({ default: module.GuestWorkspace }))
);
const ResultsWorkspace = lazy(() =>
  import("../features/results/index").then((module) => ({ default: module.ResultsWorkspace }))
);
const StudentWorkspace = lazy(() =>
  import("../features/student-teams/index").then((module) => ({ default: module.StudentTeamWorkspace }))
);
const TeacherEvaluationWorkspace = lazy(() =>
  import("../features/teacher-evaluations/index").then((module) => ({ default: module.TeacherEvaluationWorkspace }))
);
const ProjectRegistrationFeature = lazy(() =>
  import("../features/projects/index").then((module) => ({ default: module.ProjectRegistrationFeature }))
);

interface WorkspaceContentProps {
  activeView: PortalView;
  siteAccess: SiteAccess;
  permissions: SitePermission[];
  authenticated: boolean;
  context: ContextoResponse | null;
  catalogs: Catalogos | null;
  contextLoading: boolean;
  contextError: string;
  bannerUrl: string | null;
  onBannerUrlChange: (bannerUrl: string | null) => void;
  navItems: Array<{ view: PortalView; label: string }>;
  userName?: string;
  studentSubmissions: StudentSubmissionsState;
  onTeacherEvaluationDirtyChange: (dirty: boolean) => void;
  onAdminDirtyChange: (dirty: boolean) => void;
  onNavigate: (view: PortalView) => void;
  onLogout: () => void;
}

export function WorkspaceContent({
  activeView,
  siteAccess,
  permissions,
  authenticated,
  context,
  catalogs,
  contextLoading,
  contextError,
  bannerUrl,
  onBannerUrlChange,
  navItems,
  userName,
  studentSubmissions,
  onTeacherEvaluationDirtyChange,
  onAdminDirtyChange,
  onNavigate,
  onLogout
}: WorkspaceContentProps) {
  if (activeView === "home") {
    return (
      <PortalHome
        bannerUrl={bannerUrl}
        userName={userName}
        roles={siteAccess.roles}
        navItems={navItems}
        onNavigate={onNavigate}
      />
    );
  }
  if ((activeView === "site-admin" || activeView === "server-admin") && siteAccess.isAdmin) {
    return (
      <WorkspaceLoad fallback="Cargando administración...">
        <AdminPanel
          isSiteAdmin={siteAccess.isAdmin}
          permissions={permissions}
          initialTab={activeView === "server-admin" ? "server" : undefined}
          key={activeView}
          onClose={() => onNavigate("home")}
          onBannerUrlChange={onBannerUrlChange}
          onDirtyChange={onAdminDirtyChange}
        />
      </WorkspaceLoad>
    );
  }
  if (activeView === "academic-admin") {
    return (
      <WorkspaceLoad fallback="Cargando administración académica...">
        <AcademicAdminFeature
          permissions={permissions}
          onClose={() => onNavigate("home")}
          onDirtyChange={onAdminDirtyChange}
        />
      </WorkspaceLoad>
    );
  }
  if (activeView === "register") {
    return (
      <WorkspaceLoad fallback="Cargando registro de proyectos...">
        <ProjectRegistrationFeature
          authenticated={authenticated}
          siteAccess={siteAccess}
          context={context}
          catalogs={catalogs}
          contextLoading={contextLoading}
          contextError={contextError}
          onLogout={onLogout}
        />
      </WorkspaceLoad>
    );
  }
  if (activeView === "evaluate") {
    return context ? (
      <WorkspaceLoad fallback="Cargando espacio de evaluación...">
        <TeacherEvaluationWorkspace groups={context.grupos} onDirtyChange={onTeacherEvaluationDirtyChange} />
      </WorkspaceLoad>
    ) : (
      <Loading text="Cargando grupos..." error={contextError} onLogout={onLogout} />
    );
  }
  if (activeView === "student-work") {
    return (
      <WorkspaceLoad fallback="Cargando espacio estudiantil...">
        <StudentWorkspace
          canChoose={permissions.includes("team.choose")}
          canSubmit={permissions.includes("team.submit")}
          submissions={studentSubmissions}
        />
      </WorkspaceLoad>
    );
  }
  if (activeView === "results") {
    return (
      <WorkspaceLoad fallback="Cargando resultados...">
        <ResultsWorkspace />
      </WorkspaceLoad>
    );
  }
  if (activeView === "guest") {
    return (
      <WorkspaceLoad fallback="Cargando proyectos...">
        <GuestWorkspace />
      </WorkspaceLoad>
    );
  }
  return null;
}

function WorkspaceLoad({ children, fallback }: { children: React.ReactNode; fallback: string }) {
  return (
    <Suspense
      fallback={
        <div className="loading" role="status">
          {fallback}
        </div>
      }
    >
      {children}
    </Suspense>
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
