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
  adminAccess: () => request<{ isAdmin: boolean }>("/api/admin/access"),
  adminAuthSettings: () => request<AdminAuthSettings>("/api/admin/auth-settings"),
  updateAdminAuthSettings: (settings: AuthSettingsUpdate) =>
    request<AdminAuthSettings>("/api/admin/auth-settings", { method: "PUT", body: JSON.stringify(settings) }),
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
      { method: "POST" }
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
    request<{ total: number; rows: Array<Record<string, unknown>> }>(`/api/admin/audit?offset=${offset}`)
};

export type { ProyectoAula };

export interface AuthOptions {
  passwordEnabled: boolean;
  googleEnabled: boolean;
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
