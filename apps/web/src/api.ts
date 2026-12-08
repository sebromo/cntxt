import type {
  AdminUserDirectoryResponse,
  AdminAuditResponse,
  AdminAuthSettings,
  AdminEntity,
  AdminImport,
  AdminImportUploadResponse,
  AdminRecordsResponse,
  ApplyAcademicImportResponse,
  AuthOptions,
  AuthSettingsUpdate,
  Catalogos,
  CleanupServerResponse,
  ConfigurableSiteRole,
  ContextoResponse,
  CourseSearchResponse,
  Curriculo,
  DeleteResponse,
  GuestProjectAccessRequest,
  GuestProjectSummary,
  ImportRowsResponse,
  LinkResponse,
  PublishedTeamResult,
  RemoveResponse,
  SaveDraftRequest,
  SaveProjectResponse,
  SaveResponse,
  SaveStudentSubmissionResponse,
  SaveTeacherEvaluationRequest,
  SaveTeacherEvaluationResponse,
  SelectResponse,
  SelectStudentTeamRequest,
  ServerDiagnostics,
  ServerSettings,
  SiteAccess,
  SiteAccessOptions,
  SiteBrandingResponse,
  SiteBrandingTheme,
  SitePermission,
  SiteRoleSettingsResponse,
  StudentIdentityLinkRequest,
  StudentListResponse,
  StudentTeamOption,
  StudentTeamSubmission,
  TeamEvaluation,
  TeamSubmission,
  TeacherEvaluationsResponse,
  TeacherIdentityLinkRequest,
  TeacherLinksResponse,
  UnlinkResponse,
  UpdateResponse,
  UpdateAdminUserRequest,
  UpdateRolePermissionsRequest,
  UpdateUserRoleRequest,
  WriteAdminRecordRequest,
  ProyectoBorrador,
  ProyectoBorradorResumen,
  ProyectoPayload,
  ProyectoResponse
} from "@cntxt/shared";
import type { ApiErrorBody } from "@cntxt/shared";

const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export type {
  AdminUserDirectoryEntry,
  AdminUserDirectoryResponse,
  AdminAuthSettings,
  AdminEntity,
  AdminImport,
  AuthOptions,
  AuthSettingsUpdate,
  ConfigurableSiteRole,
  GuestProjectSummary,
  ProyectoAula,
  ServerDiagnostics,
  ServerSettings,
  SiteAccess,
  SiteAccessOptions,
  SiteBrandingResponse,
  SiteBrandingTheme,
  SitePermission,
  SiteRole,
  SiteRoleSettings,
  StudentTeamOption,
  StudentTeamSubmission,
  TeamEvaluation,
  TeamSubmission,
  TeacherTeamSubmission
} from "@cntxt/shared";

export class ApiClientError extends Error {
  readonly category: "authentication" | "authorization" | "validation" | "server" | "network" | "request";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    category: ApiClientError["category"] = categoryForStatus(status)
  ) {
    super(message);
    this.name = "ApiClientError";
    this.category = category;
  }
}

const categoryForStatus = (status: number): ApiClientError["category"] => {
  if (status === 401) return "authentication";
  if (status === 403) return "authorization";
  if ([400, 409, 422].includes(status)) return "validation";
  if (status >= 500) return "server";
  return "request";
};

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const isMultipart = typeof FormData !== "undefined" && init?.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...init,
      credentials: "include",
      headers: { ...(isMultipart ? {} : { "content-type": "application/json" }), ...(init?.headers ?? {}) }
    });
  } catch (reason) {
    if (reason instanceof Error && reason.name === "AbortError") throw reason;
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "No fue posible conectar con el servidor. Verifica tu conexión e inténtalo de nuevo.",
      "network"
    );
  }
  const body: unknown = await response.json().catch(() => {
    if (response.ok) {
      throw new ApiClientError(response.status, "INVALID_RESPONSE", "El servidor devolvió una respuesta no válida.");
    }
    return null;
  });
  if (!response.ok) {
    const apiError = readApiError(body);
    throw new ApiClientError(
      response.status,
      apiError?.code ?? "HTTP_ERROR",
      apiError?.message ?? "La solicitud no pudo completarse."
    );
  }
  return body as T;
};

const readApiError = (body: unknown): ApiErrorBody["error"] | null => {
  if (typeof body !== "object" || body === null || !("error" in body)) return null;
  const error = body.error;
  if (
    typeof error !== "object" ||
    error === null ||
    !("code" in error) ||
    typeof error.code !== "string" ||
    !("message" in error) ||
    typeof error.message !== "string"
  ) {
    return null;
  }
  return { code: error.code, message: error.message, ...("details" in error ? { details: error.details } : {}) };
};

const requestBranding = async (path: string, init?: RequestInit): Promise<SiteBrandingResponse> => {
  const branding = await request<SiteBrandingResponse>(path, init);
  const resolveAssetUrl = (assetUrl: string | null): string | null => {
    if (!assetUrl || !assetUrl.startsWith("/") || !baseUrl) return assetUrl;
    return `${baseUrl}${assetUrl}`;
  };
  return {
    ...branding,
    logoUrl: resolveAssetUrl(branding.logoUrl),
    bannerUrl: resolveAssetUrl(branding.bannerUrl)
  };
};

export const api = {
  authOptions: () => request<AuthOptions>("/api/auth/options"),
  siteBranding: (signal?: AbortSignal) => requestBranding("/api/site/branding", { signal }),
  context: (signal?: AbortSignal) => request<ContextoResponse>("/api/contexto", { signal }),
  catalogs: (signal?: AbortSignal) => request<Catalogos>("/api/catalogos", { signal }),
  drafts: () => request<ProyectoBorradorResumen[]>("/api/proyectos/borradores"),
  students: (groupId: string) => request<StudentListResponse>(`/api/grupos/${encodeURIComponent(groupId)}/estudiantes`),
  curriculum: (code: string) => request<Curriculo>(`/api/curriculos/${encodeURIComponent(code)}`),
  project: (groupId: string) => request<ProyectoResponse>(`/api/grupos/${encodeURIComponent(groupId)}/proyecto`),
  searchCourses: (query: string) =>
    request<CourseSearchResponse>(`/api/cursos/integracion?q=${encodeURIComponent(query)}`),
  saveProject: (payload: ProyectoPayload) =>
    request<SaveProjectResponse>(`/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto`, {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
  saveDraft: (payload: ProyectoPayload, expectedDraftVersion?: number) =>
    request<ProyectoBorrador>(`/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto/borrador`, {
      method: "PUT",
      body: JSON.stringify({ payload, expectedDraftVersion } satisfies SaveDraftRequest)
    }),
  adminAccess: (signal?: AbortSignal) => request<SiteAccess>("/api/admin/access", { signal }),
  siteRoleSettings: () => request<SiteRoleSettingsResponse>("/api/admin/roles"),
  updateSiteRolePermissions: (role: ConfigurableSiteRole, permissions: SitePermission[]) =>
    request<SaveResponse>(`/api/admin/roles/${role}`, {
      method: "PUT",
      body: JSON.stringify({ permissions } satisfies UpdateRolePermissionsRequest)
    }),
  siteAccessOptions: () => request<SiteAccessOptions>("/api/admin/access-options"),
  adminUserDirectory: (query: string, role: string, limit = 50, offset = 0) =>
    request<AdminUserDirectoryResponse>(
      `/api/admin/users?q=${encodeURIComponent(query)}&role=${encodeURIComponent(role)}&limit=${limit}&offset=${offset}`
    ),
  updateSiteUserRole: (userId: string, role: UpdateUserRoleRequest["role"], assign: boolean) =>
    request<UpdateResponse>(`/api/admin/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(role)}`, {
      method: assign ? "PUT" : "DELETE"
    }),
  updateAdminUserName: (userId: string, name: string) =>
    request<UpdateResponse>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: JSON.stringify({ name } satisfies UpdateAdminUserRequest)
    }),
  linkStudent: (studentId: string, authUserId: string) =>
    request<LinkResponse>("/api/admin/student-links", {
      method: "POST",
      body: JSON.stringify({ studentId, authUserId } satisfies StudentIdentityLinkRequest)
    }),
  unlinkStudent: (studentId: string) =>
    request<UnlinkResponse>(`/api/admin/student-links/${encodeURIComponent(studentId)}`, { method: "DELETE" }),
  updateGuestProjectAccess: (authUserId: string, projectId: string, assigned: boolean) =>
    request<UpdateResponse>("/api/admin/guest-access", {
      method: "PUT",
      body: JSON.stringify({ authUserId, projectId, assigned } satisfies GuestProjectAccessRequest)
    }),
  updateLogo: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return requestBranding("/api/admin/branding/logo", { method: "PUT", body });
  },
  removeLogo: () => requestBranding("/api/admin/branding/logo", { method: "DELETE" }),
  updateBanner: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return requestBranding("/api/admin/branding/banner", { method: "PUT", body });
  },
  removeBanner: () => requestBranding("/api/admin/branding/banner", { method: "DELETE" }),
  updateBrandingTheme: (theme: SiteBrandingTheme) =>
    requestBranding("/api/admin/branding/theme", {
      method: "PUT",
      body: JSON.stringify(theme)
    }),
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
    request<CleanupServerResponse>("/api/admin/server/cleanup", {
      method: "POST",
      body: JSON.stringify({ confirm: true })
    }),
  maintenanceStatus: (signal?: AbortSignal) =>
    request<ServerSettings["maintenance"]>("/api/site/maintenance", { signal }),
  adminImports: () => request<AdminImport[]>("/api/admin/imports"),
  adminImport: (id: string) => request<AdminImport>(`/api/admin/imports/${encodeURIComponent(id)}`),
  deleteAcademicImport: (id: string) =>
    request<DeleteResponse>(`/api/admin/imports/${encodeURIComponent(id)}`, { method: "DELETE" }),
  uploadAcademicImport: (file: File) => {
    const body = new FormData();
    body.set("file", file);
    return request<AdminImportUploadResponse>("/api/admin/imports", { method: "POST", body });
  },
  adminImportRows: (id: string, kind: "errors" | "warnings" | "discrepancies", offset = 0) =>
    request<ImportRowsResponse>(`/api/admin/imports/${encodeURIComponent(id)}/rows?kind=${kind}&offset=${offset}`),
  refreshAcademicPreview: (id: string) =>
    request<AdminImport>(`/api/admin/imports/${encodeURIComponent(id)}/preview`, { method: "POST" }),
  applyAcademicImport: (id: string) =>
    request<ApplyAcademicImportResponse>(`/api/admin/imports/${encodeURIComponent(id)}/apply`, {
      method: "POST",
      body: JSON.stringify({ confirm: true })
    }),
  adminRecords: (entity: AdminEntity, query: string, period: string, offset = 0) =>
    request<AdminRecordsResponse>(
      `/api/admin/records?entity=${entity}&q=${encodeURIComponent(query)}${period ? `&period=${encodeURIComponent(period)}` : ""}&offset=${offset}`
    ),
  writeAdminRecord: (
    entity: AdminEntity,
    key: Record<string, string>,
    fields: Record<string, string>,
    create: boolean
  ) =>
    request<SaveResponse>("/api/admin/records", {
      method: create ? "POST" : "PUT",
      body: JSON.stringify({ entity, key, fields } satisfies WriteAdminRecordRequest)
    }),
  removeAdminOverride: (entity: AdminEntity, key: Record<string, string>, field: string) =>
    request<RemoveResponse>("/api/admin/overrides", {
      method: "DELETE",
      body: JSON.stringify({ entity, key, field })
    }),
  teacherLinks: () => request<TeacherLinksResponse>("/api/admin/teacher-links"),
  linkTeacher: (teacherId: string, authUserId: string) =>
    request<LinkResponse>("/api/admin/teacher-links", {
      method: "POST",
      body: JSON.stringify({ teacherId, authUserId } satisfies TeacherIdentityLinkRequest)
    }),
  unlinkTeacher: (teacherId: string) =>
    request<UnlinkResponse>(`/api/admin/teacher-links/${encodeURIComponent(teacherId)}`, { method: "DELETE" }),
  adminAudit: (offset = 0) => request<AdminAuditResponse>(`/api/admin/audit?offset=${offset}`),
  studentTeams: (signal?: AbortSignal) => request<StudentTeamOption[]>("/api/student/teams", { signal }),
  selectStudentTeam: (projectId: string, teamNumber: number) =>
    request<SelectResponse>("/api/student/teams", {
      method: "PUT",
      body: JSON.stringify({ projectId, teamNumber } satisfies SelectStudentTeamRequest)
    }),
  studentSubmissions: (signal?: AbortSignal) =>
    request<StudentTeamSubmission[]>("/api/student/submissions", { signal }),
  saveStudentSubmission: (projectId: string, submission: TeamSubmission) =>
    request<SaveStudentSubmissionResponse>(`/api/student/submissions/${encodeURIComponent(projectId)}`, {
      method: "PUT",
      body: JSON.stringify(submission)
    }),
  teacherEvaluations: (groupId: string, signal?: AbortSignal) =>
    request<TeacherEvaluationsResponse>(`/api/teacher/evaluations/${encodeURIComponent(groupId)}`, { signal }),
  saveTeacherEvaluation: (groupId: string, teamNumber: number, projectId: string, evaluation: TeamEvaluation) =>
    request<SaveTeacherEvaluationResponse>(`/api/teacher/evaluations/${encodeURIComponent(groupId)}/${teamNumber}`, {
      method: "PUT",
      body: JSON.stringify({ projectId, ...evaluation } satisfies SaveTeacherEvaluationRequest)
    }),
  guestProjects: () => request<GuestProjectSummary[]>("/api/guest/projects"),
  results: (signal?: AbortSignal) => request<PublishedTeamResult[]>("/api/results", { signal })
};
