/// <reference path="./db/sql.d.ts" />

import { normalizeProjectDraftPayload, type AuthUser, type ProyectoPayload } from "@cntxt/shared";
import { authenticateRequest } from "./auth/google";
import type { BackendEnv } from "./env";
import { errorResponse, HttpError, json } from "./errors";
import { CntxtRepository } from "./repositories/cntxt";
import { inspectSheetsSeed, syncSheetsToPostgres } from "./sync/sheets";
import { applyMigrations, inspectDatabase } from "./db/migrations";
import {
  academicIdentityOptions,
  adminAuditHistory,
  isAcademicAdmin,
  isAcademicEntity,
  linkTeacherAuthIdentity,
  listAcademicRecords,
  removeAcademicOverride,
  unlinkTeacherAuthIdentity,
  writeAcademicRecord
} from "./academic-admin";
import {
  applyAcademicImport,
  getAcademicImport,
  listAcademicImportRows,
  listAcademicImports,
  prepareAcademicImport,
  refreshAcademicImportPreview
} from "./academic-imports";

const route = (request: Request): URL => new URL(request.url);

const withCors = (request: Request, env: BackendEnv): string => {
  const origin = request.headers.get("origin");
  const allowedOrigins = env.ALLOWED_ORIGIN.split(",").map((value) => value.trim()).filter(Boolean);
  if (!origin) return allowedOrigins[0] ?? "*";
  if (allowedOrigins.includes(origin)) return origin;
  throw new HttpError(403, "ORIGIN_NOT_ALLOWED", "El origen no está autorizado.");
};

const bodyAsJson = async <T>(request: Request): Promise<T> => {
  try {
    return await request.json() as T;
  } catch {
    throw new HttpError(400, "INVALID_JSON", "El cuerpo debe ser JSON válido.");
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const requirePathId = (url: URL, prefix: string): string => {
  const value = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!value || value.includes("/")) throw new HttpError(400, "INVALID_ID", "El identificador no es válido.");
  return value;
};

const requireAdminBody = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) throw new HttpError(400, "INVALID_ADMIN_BODY", "El cuerpo administrativo no es válido.");
  return value;
};

const stringRecord = (value: unknown): Record<string, string> => {
  if (!isRecord(value) || Object.values(value).some((field) => typeof field !== "string")) {
    throw new HttpError(422, "INVALID_ADMIN_FIELDS", "Los campos deben ser valores de texto.");
  }
  return value as Record<string, string>;
};

const pageNumber = (url: URL, name: string, fallback: number): number => {
  const raw = url.searchParams.get(name);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new HttpError(422, "INVALID_PAGE", "La paginación no es válida.");
  return value;
};

const requireImportId = (value: string): string => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new HttpError(400, "INVALID_IMPORT_ID", "El identificador de importación no es válido.");
  }
  return value;
};

const handleApi = async (request: Request, env: BackendEnv, trustedUser?: AuthUser | null): Promise<Response> => {
  const origin = withCors(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, PUT, OPTIONS" } });

  const url = route(request);
  if (url.pathname === "/__ops/migrations" && request.method === "POST") {
    const suppliedToken = request.headers.get("x-database-migration-token") ?? "";
    if (env.ENVIRONMENT !== "migration" || !env.DATABASE_MIGRATION_TOKEN || suppliedToken !== env.DATABASE_MIGRATION_TOKEN) {
      throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");
    }
    const action = request.headers.get("x-database-migration-action") ?? "inspect";
    if (action === "inspect") {
      return json(await inspectDatabase(env), 200, origin);
    }
    if (action === "seed-inspect") {
      return json(await inspectSheetsSeed(env), 200, origin);
    }
    if (action === "seed-sheets") {
      return json(await syncSheetsToPostgres(env), 200, origin);
    }
    if (action !== "apply") throw new HttpError(400, "INVALID_MIGRATION_ACTION", "La acción de migración no es válida.");
    const applied = await applyMigrations(env);
    return json({ applied }, 200, origin);
  }
  if (url.pathname === "/health" && request.method === "GET") {
    await new CntxtRepository(env).ping();
    return json({ status: "ok", service: "cntxt-api", database: "postgres" }, 200, origin);
  }
  if (!url.pathname.startsWith("/api/")) throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");

  if (trustedUser === null) throw new HttpError(401, "AUTH_REQUIRED", "Se requiere autenticación.");
  const user = trustedUser ?? await authenticateRequest(request, env);
  const repository = new CntxtRepository(env);

  if (url.pathname === "/api/admin/access" && request.method === "GET") {
    return json({ isAdmin: await isAcademicAdmin(env, user.subject) }, 200, origin);
  }
  if (url.pathname.startsWith("/api/admin/")) {
    if (!(await isAcademicAdmin(env, user.subject))) {
      throw new HttpError(403, "ADMIN_REQUIRED", "Se requiere autorización administrativa.");
    }
    if (url.pathname === "/api/admin/imports" && request.method === "GET") {
      return json(await listAcademicImports(env, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)), 200, origin);
    }
    if (url.pathname === "/api/admin/imports" && request.method === "POST") {
      throw new HttpError(415, "MULTIPART_REQUIRED", "Carga el archivo CSV como formulario multipart.");
    }
    if (url.pathname === "/api/admin/audit" && request.method === "GET") {
      return json(await adminAuditHistory(env, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)), 200, origin);
    }
    if (url.pathname === "/api/admin/teacher-links" && request.method === "GET") {
      return json(await academicIdentityOptions(env), 200, origin);
    }
    if (url.pathname === "/api/admin/teacher-links" && request.method === "POST") {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      if (typeof body.teacherId !== "string" || typeof body.authUserId !== "string") {
        throw new HttpError(422, "INVALID_TEACHER_LINK", "Indica el docente y la cuenta verificada.");
      }
      await linkTeacherAuthIdentity(env, user.subject, body.teacherId, body.authUserId);
      return json({ linked: true }, 200, origin);
    }
    if (url.pathname.startsWith("/api/admin/teacher-links/") && request.method === "DELETE") {
      const teacherId = requirePathId(url, "/api/admin/teacher-links/");
      await unlinkTeacherAuthIdentity(env, user.subject, teacherId);
      return json({ unlinked: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/records" && request.method === "GET") {
      const entityValue = url.searchParams.get("entity") ?? "";
      if (!isAcademicEntity(entityValue)) throw new HttpError(422, "INVALID_ENTITY", "La entidad solicitada no está habilitada.");
      return json(await listAcademicRecords(
        env, entityValue, url.searchParams.get("q") ?? "", url.searchParams.get("period") ?? env.PERIODO_MATRICULAS,
        pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)
      ), 200, origin);
    }
    if (url.pathname === "/api/admin/records" && (request.method === "POST" || request.method === "PUT")) {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      if (typeof body.entity !== "string" || !isAcademicEntity(body.entity)) {
        throw new HttpError(422, "INVALID_ENTITY", "La entidad solicitada no está habilitada.");
      }
      const key = stringRecord(body.key);
      const fields = stringRecord(body.fields);
      await writeAcademicRecord(env, user.subject, body.entity, key, fields, request.method === "POST");
      return json({ saved: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/overrides" && request.method === "DELETE") {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      if (typeof body.entity !== "string" || !isAcademicEntity(body.entity) || typeof body.field !== "string") {
        throw new HttpError(422, "INVALID_OVERRIDE", "La corrección local no está identificada.");
      }
      await removeAcademicOverride(env, user.subject, body.entity, stringRecord(body.key), body.field);
      return json({ removed: true }, 200, origin);
    }

    const importRoute = url.pathname.match(/^\/api\/admin\/imports\/([^/]+)(?:\/(rows|preview|apply))?$/);
    if (importRoute?.[1]) {
      const importId = requireImportId(importRoute[1]);
      const action = importRoute[2];
      if (!action && request.method === "GET") return json(await getAcademicImport(env, importId), 200, origin);
      if (action === "rows" && request.method === "GET") {
        const kind = url.searchParams.get("kind");
        if (kind !== "errors" && kind !== "discrepancies") {
          throw new HttpError(422, "INVALID_IMPORT_ROW_KIND", "El tipo de filas solicitado no es válido.");
        }
        return json(await listAcademicImportRows(
          env, importId, kind, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)
        ), 200, origin);
      }
      if (action === "preview" && request.method === "POST") {
        return json(await refreshAcademicImportPreview(env, importId), 200, origin);
      }
      if (action === "apply" && request.method === "POST") {
        return json(await applyAcademicImport(env, importId, user.subject), 200, origin);
      }
    }
    throw new HttpError(404, "NOT_FOUND", "La ruta administrativa no existe.");
  }

  if (url.pathname === "/api/proyectos/borradores" && request.method === "GET") {
    return json(await repository.projectDraftsForUser(user), 200, origin);
  }
  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    return json({ user }, 200, origin);
  }
  if (url.pathname === "/api/contexto" && request.method === "GET") {
    const groups = await repository.groupsForUser(user);
    if (groups.length === 0) throw new HttpError(404, "NO_GROUPS", "No se encontraron grupos asignados para el usuario.");
    const first = groups[0];
    if (!first) throw new HttpError(404, "NO_GROUPS", "No se encontraron grupos asignados para el usuario.");
    return json({ docente: { idDocente: first.idDocente, nombreDocente: first.nombreDocente, apellidoDocente: first.apellidoDocente, emailDocenteInstitucional: user.email }, grupos: groups }, 200, origin);
  }
  if (url.pathname === "/api/catalogos" && request.method === "GET") {
    return json(await repository.catalogs(), 200, origin);
  }
  if (url.pathname.startsWith("/api/curriculos/") && request.method === "GET") {
    const code = requirePathId(url, "/api/curriculos/");
    const curriculum = await repository.curriculum(code);
    if (!curriculum) throw new HttpError(404, "CURRICULUM_NOT_FOUND", "No existe el currículo solicitado.");
    return json(curriculum, 200, origin);
  }
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith("/estudiantes") && request.method === "GET") {
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -"/estudiantes".length));
    if (!idGrupo) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    return json({ estudiantes: await repository.studentsForGroup(idGrupo, user) }, 200, origin);
  }
  const draftSuffix = "/proyecto/borrador";
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith(draftSuffix) && request.method === "PUT") {
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -draftSuffix.length));
    if (!idGrupo || idGrupo.includes("/")) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    const body = await bodyAsJson<unknown>(request);
    if (!isRecord(body) || !("payload" in body)) {
      throw new HttpError(400, "INVALID_DRAFT", "El cuerpo del borrador no es válido.");
    }
    let expectedDraftVersion: number | undefined;
    if (body.expectedDraftVersion !== undefined) {
      if (typeof body.expectedDraftVersion !== "number" ||
          !Number.isInteger(body.expectedDraftVersion) || body.expectedDraftVersion < 1) {
        throw new HttpError(400, "INVALID_DRAFT_VERSION", "La versión del borrador no es válida.");
      }
      expectedDraftVersion = body.expectedDraftVersion;
    }
    const payload = normalizeProjectDraftPayload(body.payload, idGrupo);
    const saved = await repository.saveDraft(payload, user, expectedDraftVersion);
    return json(saved, 200, origin);
  }
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith("/proyecto") && (request.method === "GET" || request.method === "PUT" || request.method === "POST")) {
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -"/proyecto".length));
    if (!idGrupo) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    if (request.method === "GET") {
      const [project, draft] = await Promise.all([
        repository.projectForGroup(idGrupo, user),
        repository.projectDraftForGroup(idGrupo, user)
      ]);
      return json({ existe: project !== null, proyecto: project, borrador: draft }, 200, origin);
    }
    const payload = await bodyAsJson<ProyectoPayload>(request);
    if (payload.idGrupo !== idGrupo) throw new HttpError(409, "GROUP_MISMATCH", "El grupo del cuerpo no coincide con la ruta.");
    const saved = await repository.saveProject(payload, user);
    return json({
      status: "SUCCESS",
      idProyectoAula: saved.id,
      actualizado: saved.updated,
      version: saved.version
    }, saved.updated ? 200 : 201, origin);
  }
  if (url.pathname === "/api/cursos/integracion" && request.method === "GET") {
    const criterion = (url.searchParams.get("q") ?? "").trim();
    if (criterion.length < 2) throw new HttpError(422, "QUERY_TOO_SHORT", "El criterio debe tener al menos dos caracteres.");
    return json({ cursos: await repository.searchCourses(criterion) }, 200, origin);
  }
  throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");
};

export async function fetchApi(request: Request, env: BackendEnv, trustedUser?: AuthUser | null): Promise<Response> {
    try {
  return await handleApi(request, env, trustedUser);
    } catch (error) {
      const requestedOrigin = request.headers.get("origin");
      const allowedOrigins = env.ALLOWED_ORIGIN.split(",").map((value) => value.trim()).filter(Boolean);
      const origin = requestedOrigin && allowedOrigins.includes(requestedOrigin) ? requestedOrigin : allowedOrigins[0] ?? "*";
      if (
        env.ENVIRONMENT === "migration" &&
        new URL(request.url).pathname === "/__ops/migrations" &&
        request.headers.get("x-database-migration-token") === env.DATABASE_MIGRATION_TOKEN
      ) {
        const message = error instanceof Error ? error.message : "Unknown migration error.";
        return errorResponse(new HttpError(500, "MIGRATION_FAILED", message), origin);
      }
      return errorResponse(error, origin);
    }
}

export type { BackendEnv } from "./env";
export { applyMigrations, inspectDatabase, inspectSheetsSeed, syncSheetsToPostgres, isAcademicAdmin, prepareAcademicImport };
