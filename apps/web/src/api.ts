import type {
  Catalogos,
  ContextoResponse,
  Curriculo,
  CursoIntegracion,
  Estudiante,
  ProyectoAula,
  ProyectoBorrador,
  ProyectoBorradorResumen,
  ProyectoPayload,
  ProyectoResponse
} from "@cntxt/shared";

const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const isMultipart = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    credentials: "include",
    headers: { ...(isMultipart ? {} : { "content-type": "application/json" }), ...(init?.headers ?? {}) }
  });
  const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } & T;
  if (!response.ok)
    throw new ApiClientError(
      response.status,
      body?.error?.code ?? "HTTP_ERROR",
      body?.error?.message ?? "La solicitud no pudo completarse."
    );
  return body as T;
};

export const api = {
  authOptions: () => request<AuthOptions>("/api/auth/options"),
  siteBranding: () => request<{ logoUrl: string | null }>("/api/site/branding"),
  context: () => request<ContextoResponse>("/api/contexto"),
  catalogs: () => request<Catalogos>("/api/catalogos"),
  drafts: () => request<ProyectoBorradorResumen[]>("/api/proyectos/borradores"),
  students: (groupId: string) =>
    request<{ estudiantes: Estudiante[] }>(`/api/grupos/${encodeURIComponent(groupId)}/estudiantes`),
  curriculum: (code: string) => request<Curriculo>(`/api/curriculos/${encodeURIComponent(code)}`),
  project: (groupId: string) => request<ProyectoResponse>(`/api/grupos/${encodeURIComponent(groupId)}/proyecto`),
  searchCourses: (query: string) =>
    request<{ cursos: CursoIntegracion[] }>(`/api/cursos/integracion?q=${encodeURIComponent(query)}`),
  saveProject: (payload: ProyectoPayload) =>
    request<{ status: string; idProyectoAula: string; actualizado: boolean; version: number }>(
      `/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto`,
      { method: "PUT", body: JSON.stringify(payload) }
    ),
  saveDraft: (payload: ProyectoPayload, expectedDraftVersion?: number) =>
    request<ProyectoBorrador>(`/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto/borrador`, {
      method: "PUT",
      body: JSON.stringify({ payload, expectedDraftVersion })
    }),
  adminAccess: () => request<SiteAccess>("/api/admin/access"),
  siteRoleSettings: () => request<{ roles: SiteRoleSettings[] }>("/api/admin/roles"),
  updateSiteRolePermissions: (role: ConfigurableSiteRole, permissions: SitePermission[]) =>
    request<{ saved: boolean }>(`/api/admin/roles/${role}`, {
      method: "PUT",
      body: JSON.stringify({ permissions })
    }),
  siteAccessOptions: () => request<SiteAccessOptions>("/api/admin/access-options"),
  updateSiteUserRole: (userId: string, role: "administrator" | "administrative" | "guest", assign: boolean) =>
    request<{ updated: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(role)}`, {
      method: assign ? "PUT" : "DELETE"
    }),
  linkStudent: (studentId: string, authUserId: string) =>
    request<{ linked: boolean }>("/api/admin/student-links", {
      method: "POST",
      body: JSON.stringify({ studentId, authUserId })
    }),
  unlinkStudent: (studentId: string) =>
    request<{ unlinked: boolean }>(`/api/admin/student-links/${encodeURIComponent(studentId)}`, { method: "DELETE" }),
  updateGuestProjectAccess: (authUserId: string, projectId: string, assigned: boolean) =>
    request<{ updated: boolean }>("/api/admin/guest-access", {
      method: "PUT",
      body: JSON.stringify({ authUserId, projectId, assigned })
    }),
  updateLogo: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return request<{ logoUrl: string }>("/api/admin/branding/logo", { method: "PUT", body });
  },
  removeLogo: () => request<{ logoUrl: null }>("/api/admin/branding/logo", { method: "DELETE" }),
  adminAuthSettings: () => request<AdminAuthSettings>("/api/admin/server/authentication"),
  updateAdminAuthSettings: (settings: AuthSettingsUpdate) =>
    request<AdminAuthSettings>("/api/admin/server/authentication", {
      method: "PUT",
      body: JSON.stringify(settings)
    }),
  serverSettings: () => request<ServerSettings>("/api/admin/server/settings"),
  updateServerGeneral: (settings: ServerSettings["general"]) =>
    request<ServerSettings>("/api/admin/server/general", { method: "PUT", body: JSON.stringify(settings) }),
  updateServerSessions: (settings: ServerSettings["sessions"]) =>
    request<ServerSettings>("/api/admin/server/sessions", { method: "PUT", body: JSON.stringify(settings) }),
  updateServerMaintenance: (settings: ServerSettings["maintenance"]) =>
    request<ServerSettings>("/api/admin/server/maintenance", { method: "PUT", body: JSON.stringify(settings) }),
  serverDiagnostics: () => request<ServerDiagnostics>("/api/admin/server/diagnostics"),
  cleanupServer: () =>
    request<{ expiredSessions: number; temporaryUploads: number }>("/api/admin/server/cleanup", {
      method: "POST",
      body: JSON.stringify({ confirm: true })
    }),
  maintenanceStatus: () => request<ServerSettings["maintenance"]>("/api/site/maintenance"),
  adminImports: () => request<AdminImport[]>("/api/admin/imports"),
  adminImport: (id: string) => request<AdminImport>(`/api/admin/imports/${encodeURIComponent(id)}`),
  deleteAcademicImport: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/imports/${encodeURIComponent(id)}`, { method: "DELETE" }),
  uploadAcademicImport: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return request<{ importId: string; status: "parsing" }>("/api/admin/imports", { method: "POST", body });
  },
  adminImportRows: (id: string, kind: "errors" | "warnings" | "discrepancies", offset = 0) =>
    request<{ total: number; rows: Array<Record<string, unknown>> }>(
      `/api/admin/imports/${encodeURIComponent(id)}/rows?kind=${kind}&offset=${offset}`
    ),
  refreshAcademicPreview: (id: string) =>
    request<AdminImport>(`/api/admin/imports/${encodeURIComponent(id)}/preview`, { method: "POST" }),
  applyAcademicImport: (id: string) =>
    request<{ import: AdminImport; written: Record<string, number> }>(
      `/api/admin/imports/${encodeURIComponent(id)}/apply`,
      { method: "POST", body: JSON.stringify({ confirm: true }) }
    ),
  adminRecords: (entity: AdminEntity, query: string, period: string, offset = 0) =>
    request<{ total: number; records: Array<Record<string, unknown>> }>(
      `/api/admin/records?entity=${entity}&q=${encodeURIComponent(query)}${period ? `&period=${encodeURIComponent(period)}` : ""}&offset=${offset}`
    ),
  writeAdminRecord: (
    entity: AdminEntity,
    key: Record<string, string>,
    fields: Record<string, string>,
    create: boolean
  ) =>
    request<{ saved: boolean }>("/api/admin/records", {
      method: create ? "POST" : "PUT",
      body: JSON.stringify({ entity, key, fields })
    }),
  removeAdminOverride: (entity: AdminEntity, key: Record<string, string>, field: string) =>
    request<{ removed: boolean }>("/api/admin/overrides", {
      method: "DELETE",
      body: JSON.stringify({ entity, key, field })
    }),
  teacherLinks: () =>
    request<{ teachers: Array<Record<string, unknown>>; identities: Array<Record<string, unknown>> }>(
      "/api/admin/teacher-links"
    ),
  linkTeacher: (teacherId: string, authUserId: string) =>
    request<{ linked: boolean }>("/api/admin/teacher-links", {
      method: "POST",
      body: JSON.stringify({ teacherId, authUserId })
    }),
  unlinkTeacher: (teacherId: string) =>
    request<{ unlinked: boolean }>(`/api/admin/teacher-links/${encodeURIComponent(teacherId)}`, { method: "DELETE" }),
  adminAudit: (offset = 0) =>
    request<{ total: number; rows: Array<Record<string, unknown>> }>(`/api/admin/audit?offset=${offset}`),
  studentTeams: () => request<StudentTeamOption[]>("/api/student/teams"),
  selectStudentTeam: (projectId: string, teamNumber: number) =>
    request<{ selected: boolean }>("/api/student/teams", {
      method: "PUT",
      body: JSON.stringify({ projectId, teamNumber })
    }),
  studentSubmissions: () => request<StudentTeamSubmission[]>("/api/student/submissions"),
  saveStudentSubmission: (projectId: string, submission: TeamSubmission) =>
    request<{ version: number; updatedAt: string }>(`/api/student/submissions/${encodeURIComponent(projectId)}`, {
      method: "PUT",
      body: JSON.stringify(submission)
    }),
  teacherEvaluations: (groupId: string) =>
    request<{ teams: TeacherTeamSubmission[] }>(`/api/teacher/evaluations/${encodeURIComponent(groupId)}`),
  saveTeacherEvaluation: (groupId: string, teamNumber: number, projectId: string, evaluation: TeamEvaluation) =>
    request<{ total: number | null; publishedAt: string | null }>(
      `/api/teacher/evaluations/${encodeURIComponent(groupId)}/${teamNumber}`,
      { method: "PUT", body: JSON.stringify({ projectId, ...evaluation }) }
    ),
  guestProjects: () => request<GuestProjectSummary[]>("/api/guest/projects"),
  results: () => request<StudentTeamSubmission[]>("/api/results")
};

export type { ProyectoAula };

export interface AuthOptions {
  passwordEnabled: boolean;
  googleEnabled: boolean;
  googleDomains: string[];
}

export type SitePermission =
  | "academic.import"
  | "academic.manage"
  | "project.register"
  | "project.evaluate"
  | "results.view_assigned"
  | "results.view_own"
  | "results.view_all"
  | "team.submit"
  | "team.choose"
  | "guest.summary";

export type SiteRole = "administrator" | "teacher" | "student" | "administrative" | "guest";
export type ConfigurableSiteRole = Exclude<SiteRole, "administrator">;

export interface SiteAccess {
  isAdmin: boolean;
  roles: SiteRole[];
  permissions: SitePermission[];
}

export interface SiteRoleSettings {
  code: ConfigurableSiteRole;
  label: string;
  permissions: SitePermission[];
  available: SitePermission[];
}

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

export interface TeamSubmission {
  title: string;
  summary: string;
  conclusions: string;
}

export interface TeamEvaluation {
  alignmentScore: number | null;
  contextScore: number | null;
  feasibilityScore: number | null;
  evidenceScore: number | null;
  observations: string;
  publish: boolean;
}

export interface StudentTeamOption {
  projectId: string;
  projectTitle: string;
  projectStatement: string;
  groupId: string;
  course: string;
  groupNumber: string;
  teamNumber: number;
  teamTitle: string;
  selectedTeamNumber: number | null;
  published: boolean;
}

export interface StudentTeamSubmission {
  projectId: string;
  projectTitle: string;
  groupId: string;
  course: string;
  groupNumber: string;
  teamNumber: number;
  teamTitle: string;
  submission: TeamSubmission | null;
  evaluation: (Omit<TeamEvaluation, "publish"> & { total: number; publishedAt: string }) | null;
}

export interface TeacherTeamSubmission {
  projectId: string;
  projectTitle: string;
  teamNumber: number;
  teamTitle: string;
  memberCount: number;
  submission: TeamSubmission | null;
  evaluation: (TeamEvaluation & { total: number | null; publishedAt: string | null }) | null;
}

export interface GuestProjectSummary {
  projectId: string;
  title: string;
  summary: string;
  teams: string[];
}

export interface AdminAuthSettings {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
  googleConfigured: boolean;
  redirectUri: string;
  settingsVersion: number;
  updatedAt: string;
}

export interface AuthSettingsUpdate {
  authBaseURL: string;
  allowedOrigins: string[];
  allowedDomains: string[];
  passwordEnabled: boolean;
  googleClientId: string;
  googleClientSecret?: string;
  clearGoogleClient?: boolean;
}

export interface ServerSettings {
  general: {
    supportContact: string;
    supportEmail: string;
    institutionalContact: string;
  };
  sessions: {
    lifetimeMinutes: number;
    refreshMinutes: number;
  };
  maintenance: {
    enabled: boolean;
    message: string;
  };
  settingsVersion: number;
  updatedAt: string;
}

export interface ServerDiagnostics {
  applicationVersion: string;
  nodeVersion: string;
  environment: string;
  uptimeSeconds: number;
  database: {
    available: boolean;
    migrationVersion: number | null;
    migrationCount: number;
    pool: { total: number; idle: number; waiting: number };
  };
  storage: { temporary: boolean; branding: boolean };
  trustProxy: string;
  paths: { application: string; temporary: string; branding: string };
}

export type AdminEntity = "teacher" | "student" | "course" | "group" | "enrollment";
export interface AdminImport {
  importId: string;
  period: string | null;
  status: "parsing" | "ready" | "invalid" | "applied" | "failed" | "legacy";
  uploadedAt: string;
  appliedAt: string | null;
  sourceRows: number;
  errorRows: number;
  progressRows: number;
  progressPhase: string | null;
  summary: Record<string, unknown>;
  failureReason: string | null;
}
