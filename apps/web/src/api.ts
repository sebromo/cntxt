import type { Catalogos, ContextoResponse, Curriculo, CursoIntegracion, Estudiante, ProyectoAula, ProyectoBorrador, ProyectoBorradorResumen, ProyectoPayload, ProyectoResponse } from "@cntxt/shared";

const defaultBaseUrl = import.meta.env.PROD ? "https://cntxt-api.romo1128.workers.dev" : "http://localhost:8787";
const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? defaultBaseUrl).replace(/\/$/, "");

export class ApiClientError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
  }
}

const request = async <T>(path: string, token: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(init?.headers ?? {}) }
  });
  const body = await response.json().catch(() => null) as { error?: { code?: string; message?: string } } & T;
  if (!response.ok) throw new ApiClientError(response.status, body?.error?.code ?? "HTTP_ERROR", body?.error?.message ?? "La solicitud no pudo completarse.");
  return body as T;
};

export const api = {
  context: (token: string) => request<ContextoResponse>("/api/contexto", token),
  catalogs: (token: string) => request<Catalogos>("/api/catalogos", token),
  drafts: (token: string) => request<ProyectoBorradorResumen[]>("/api/proyectos/borradores", token),
  students: (token: string, groupId: string) => request<{ estudiantes: Estudiante[] }>(`/api/grupos/${encodeURIComponent(groupId)}/estudiantes`, token),
  curriculum: (token: string, code: string) => request<Curriculo>(`/api/curriculos/${encodeURIComponent(code)}`, token),
  project: (token: string, groupId: string) => request<ProyectoResponse>(`/api/grupos/${encodeURIComponent(groupId)}/proyecto`, token),
  searchCourses: (token: string, query: string) => request<{ cursos: CursoIntegracion[] }>(`/api/cursos/integracion?q=${encodeURIComponent(query)}`, token),
  saveProject: (token: string, payload: ProyectoPayload) => request<{ status: string; idProyectoAula: string; actualizado: boolean; version: number }>(`/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto`, token, { method: "PUT", body: JSON.stringify(payload) }),
  saveDraft: (token: string, payload: ProyectoPayload, expectedDraftVersion?: number) => request<ProyectoBorrador>(`/api/grupos/${encodeURIComponent(payload.idGrupo)}/proyecto/borrador`, token, { method: "PUT", body: JSON.stringify({ payload, expectedDraftVersion }) })
};

export type { ProyectoAula };
