import { normalizeProjectDraftPayload, type AuthUser, type ProyectoPayload } from "@cntxt/shared";
import type { BackendEnv } from "./env";
import { errorResponse, HttpError, json } from "./errors";
import { CntxtRepository } from "./repositories/cntxt";
import { applyMigrations } from "./db/migrations";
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
  hasSitePermission,
  linkStudentAuthIdentity,
  recordSiteBrandingChange,
  siteAccessForUser,
  siteAccessOptions,
  siteRoleSettings,
  unlinkStudentAuthIdentity,
  updateGuestProjectAccess,
  updateSiteRolePermissions,
  updateSiteUserRole,
  type ConfigurableSiteRole,
  type SitePermission
} from "./access-control";
import {
  guestProjectSummaries,
  publishedTeamResults,
  saveStudentTeamSubmission,
  saveTeacherTeamEvaluation,
  selectStudentTeam,
  studentTeamOptions,
  studentTeamSubmission,
  teacherTeamSubmissions,
  type EvaluationInput
} from "./team-evaluation";
import {
  applyAcademicImport,
  deleteAcademicImport,
  getAcademicImport,
  listAcademicImportRows,
  listAcademicImports,
  prepareAcademicImport,
  refreshAcademicImportPreview
} from "./academic-loads/service";

const route = (request: Request): URL => new URL(request.url);

const withCors = (request: Request, env: BackendEnv): string => {
  const origin = request.headers.get("origin");
  const allowedOrigins = env.ALLOWED_ORIGIN.split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (!origin) return allowedOrigins[0] ?? "*";
  if (allowedOrigins.includes(origin)) return origin;
  throw new HttpError(403, "ORIGIN_NOT_ALLOWED", "El origen no está autorizado.");
};

const bodyAsJson = async <T>(request: Request): Promise<T> => {
  try {
    return (await request.json()) as T;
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

const stringArray = (value: unknown): string[] => {
  if (!Array.isArray(value) || value.some((field) => typeof field !== "string")) {
    throw new HttpError(422, "INVALID_FIELDS", "La lista de valores no es válida.");
  }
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
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "Authorization, Content-Type",
        "access-control-allow-methods": "GET, POST, PUT, OPTIONS"
      }
    });

  const url = route(request);
  if (url.pathname === "/health" && request.method === "GET") {
    await new CntxtRepository(env).ping();
    return json({ status: "ok", service: "cntxt-api", database: "postgres" }, 200, origin);
  }
  if (!url.pathname.startsWith("/api/")) throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");

  if (!trustedUser) throw new HttpError(401, "AUTH_REQUIRED", "Se requiere autenticación.");
  const user = trustedUser;
  const repository = new CntxtRepository(env);

  const requirePermission = async (permission: SitePermission): Promise<void> => {
    if (!(await hasSitePermission(env, user.subject, permission))) {
      throw new HttpError(403, "PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  };
  const requireAnyPermission = async (...permissions: SitePermission[]): Promise<void> => {
    const access = await siteAccessForUser(env, user.subject);
    if (!access.isAdmin && !permissions.some((permission) => access.permissions.includes(permission))) {
      throw new HttpError(403, "PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    }
  };

  if (url.pathname === "/api/admin/access" && request.method === "GET") {
    return json(await siteAccessForUser(env, user.subject), 200, origin);
  }
  if (url.pathname.startsWith("/api/admin/")) {
    const importPath = url.pathname === "/api/admin/imports" || url.pathname.startsWith("/api/admin/imports/");
    const academicDataPath = url.pathname === "/api/admin/records" || url.pathname === "/api/admin/overrides";
    if (importPath) {
      await requirePermission("academic.import");
    } else if (academicDataPath) {
      await requirePermission("academic.manage");
    } else if (!(await siteAccessForUser(env, user.subject)).isAdmin) {
      throw new HttpError(403, "ADMIN_REQUIRED", "Se requiere autorización de administrador del sitio.");
    }
    if (url.pathname === "/api/admin/roles" && request.method === "GET") {
      return json({ roles: await siteRoleSettings(env) }, 200, origin);
    }
    const rolePermissionRoute = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)$/);
    if (rolePermissionRoute?.[1] && request.method === "PUT") {
      const role = decodeURIComponent(rolePermissionRoute[1]);
      if (!["teacher", "student", "administrative", "guest"].includes(role)) {
        throw new HttpError(422, "INVALID_ROLE", "El rol no es configurable.");
      }
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      await updateSiteRolePermissions(env, user.subject, role as ConfigurableSiteRole, stringArray(body.permissions));
      return json({ saved: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/access-options" && request.method === "GET") {
      return json(await siteAccessOptions(env), 200, origin);
    }
    const userRoleRoute = url.pathname.match(/^\/api\/admin\/users\/([^/]+)\/roles\/([^/]+)$/);
    if (userRoleRoute?.[1] && userRoleRoute[2] && ["PUT", "DELETE"].includes(request.method)) {
      const authUserId = decodeURIComponent(userRoleRoute[1]);
      const role = decodeURIComponent(userRoleRoute[2]);
      await updateSiteUserRole(env, user.subject, authUserId, role, request.method === "PUT");
      return json({ updated: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/student-links" && request.method === "POST") {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      if (typeof body.studentId !== "string" || typeof body.authUserId !== "string") {
        throw new HttpError(422, "INVALID_STUDENT_LINK", "Indica el registro y la cuenta institucional.");
      }
      await linkStudentAuthIdentity(env, user.subject, body.studentId, body.authUserId);
      return json({ linked: true }, 200, origin);
    }
    if (url.pathname.startsWith("/api/admin/student-links/") && request.method === "DELETE") {
      const studentId = requirePathId(url, "/api/admin/student-links/");
      await unlinkStudentAuthIdentity(env, user.subject, studentId);
      return json({ unlinked: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/guest-access" && request.method === "PUT") {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      if (
        typeof body.authUserId !== "string" ||
        typeof body.projectId !== "string" ||
        typeof body.assigned !== "boolean"
      ) {
        throw new HttpError(422, "INVALID_GUEST_ACCESS", "La asignación del invitado no es válida.");
      }
      await updateGuestProjectAccess(env, user.subject, body.authUserId, body.projectId, body.assigned);
      return json({ updated: true }, 200, origin);
    }
    if (url.pathname === "/api/admin/imports" && request.method === "GET") {
      return json(
        await listAcademicImports(env, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)),
        200,
        origin
      );
    }
    if (url.pathname === "/api/admin/imports" && request.method === "POST") {
      throw new HttpError(415, "MULTIPART_REQUIRED", "Carga el archivo CSV como formulario multipart.");
    }
    if (url.pathname === "/api/admin/audit" && request.method === "GET") {
      return json(
        await adminAuditHistory(env, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)),
        200,
        origin
      );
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
      if (!isAcademicEntity(entityValue))
        throw new HttpError(422, "INVALID_ENTITY", "La entidad solicitada no está habilitada.");
      return json(
        await listAcademicRecords(
          env,
          entityValue,
          url.searchParams.get("q") ?? "",
          url.searchParams.get("period") ?? env.PERIODO_MATRICULAS,
          pageNumber(url, "limit", 50),
          pageNumber(url, "offset", 0)
        ),
        200,
        origin
      );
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
      if (!action && request.method === "DELETE") {
        await deleteAcademicImport(env, importId, user.subject);
        return json({ deleted: true }, 200, origin);
      }
      if (!action && request.method === "GET") return json(await getAcademicImport(env, importId), 200, origin);
      if (action === "rows" && request.method === "GET") {
        const kind = url.searchParams.get("kind");
        if (kind !== "errors" && kind !== "warnings" && kind !== "discrepancies") {
          throw new HttpError(422, "INVALID_IMPORT_ROW_KIND", "El tipo de filas solicitado no es válido.");
        }
        return json(
          await listAcademicImportRows(env, importId, kind, pageNumber(url, "limit", 50), pageNumber(url, "offset", 0)),
          200,
          origin
        );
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

  if (url.pathname === "/api/student/teams" && request.method === "GET") {
    await requireAnyPermission("team.choose", "team.submit");
    return json(await studentTeamOptions(env, user.subject), 200, origin);
  }
  if (url.pathname === "/api/student/teams" && request.method === "PUT") {
    await requirePermission("team.choose");
    const body = requireAdminBody(await bodyAsJson<unknown>(request));
    if (
      typeof body.projectId !== "string" ||
      typeof body.teamNumber !== "number" ||
      !Number.isInteger(body.teamNumber) ||
      body.teamNumber < 1 ||
      body.teamNumber > 999
    ) {
      throw new HttpError(422, "INVALID_TEAM_SELECTION", "Selecciona un equipo disponible.");
    }
    await selectStudentTeam(env, user.subject, body.projectId, body.teamNumber);
    return json({ selected: true }, 200, origin);
  }
  if (url.pathname === "/api/student/submissions" && request.method === "GET") {
    await requirePermission("team.submit");
    return json(await studentTeamSubmission(env, user.subject), 200, origin);
  }
  if (url.pathname.startsWith("/api/student/submissions/") && request.method === "PUT") {
    await requirePermission("team.submit");
    const projectId = requirePathId(url, "/api/student/submissions/");
    const body = requireAdminBody(await bodyAsJson<unknown>(request));
    if (typeof body.title !== "string" || typeof body.summary !== "string" || typeof body.conclusions !== "string") {
      throw new HttpError(422, "INVALID_SUBMISSION", "Completa los campos de la entrega.");
    }
    const saved = await saveStudentTeamSubmission(env, user.subject, projectId, {
      title: body.title,
      summary: body.summary,
      conclusions: body.conclusions
    });
    return json(saved, 200, origin);
  }
  if (url.pathname.startsWith("/api/teacher/evaluations/")) {
    await requirePermission("project.evaluate");
    const evaluationRoute = url.pathname.match(/^\/api\/teacher\/evaluations\/([^/]+)(?:\/([0-9]+))?$/);
    if (!evaluationRoute?.[1])
      throw new HttpError(400, "INVALID_EVALUATION_ROUTE", "La ruta de evaluación no es válida.");
    const groupId = decodeURIComponent(evaluationRoute[1]);
    const teamNumber = evaluationRoute[2] ? Number(evaluationRoute[2]) : undefined;
    if (teamNumber !== undefined && (!Number.isInteger(teamNumber) || teamNumber < 1 || teamNumber > 999)) {
      throw new HttpError(400, "INVALID_TEAM", "El equipo no es válido.");
    }
    const access = await siteAccessForUser(env, user.subject);
    if (!access.isAdmin) await repository.projectForGroup(groupId, user);
    if (request.method === "GET" && teamNumber === undefined) {
      return json({ teams: await teacherTeamSubmissions(env, groupId) }, 200, origin);
    }
    if (request.method === "PUT" && teamNumber !== undefined) {
      const body = requireAdminBody(await bodyAsJson<unknown>(request));
      const score = (name: string): number | null => {
        const value = body[name];
        if (value === null) return null;
        if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 5) {
          throw new HttpError(422, "INVALID_EVALUATION", "Los criterios deben tener puntajes enteros de 0 a 5.");
        }
        return value;
      };
      if (
        typeof body.projectId !== "string" ||
        typeof body.observations !== "string" ||
        typeof body.publish !== "boolean"
      ) {
        throw new HttpError(422, "INVALID_EVALUATION", "Completa los campos de evaluación.");
      }
      const input: EvaluationInput = {
        alignmentScore: score("alignmentScore"),
        contextScore: score("contextScore"),
        feasibilityScore: score("feasibilityScore"),
        evidenceScore: score("evidenceScore"),
        observations: body.observations,
        publish: body.publish
      };
      return json(
        await saveTeacherTeamEvaluation(env, user.subject, groupId, body.projectId, teamNumber, input),
        200,
        origin
      );
    }
    throw new HttpError(404, "NOT_FOUND", "La ruta de evaluación no existe.");
  }
  if (url.pathname === "/api/guest/projects" && request.method === "GET") {
    await requirePermission("guest.summary");
    return json(await guestProjectSummaries(env, user.subject), 200, origin);
  }
  if (url.pathname === "/api/results" && request.method === "GET") {
    const access = await siteAccessForUser(env, user.subject);
    if (access.isAdmin || access.permissions.includes("results.view_all")) {
      return json(await publishedTeamResults(env), 200, origin);
    }
    if (access.permissions.includes("results.view_assigned")) {
      const groups = await repository.groupsForUser(user);
      return json(
        await publishedTeamResults(
          env,
          groups.map((group) => group.idGrupo)
        ),
        200,
        origin
      );
    }
    if (access.permissions.includes("results.view_own")) {
      const results = await studentTeamSubmission(env, user.subject);
      return json(
        results.filter((result) => result.evaluation !== null),
        200,
        origin
      );
    }
    throw new HttpError(403, "PERMISSION_REQUIRED", "No tienes permiso para consultar resultados.");
  }

  if (url.pathname === "/api/proyectos/borradores" && request.method === "GET") {
    return json(await repository.projectDraftsForUser(user), 200, origin);
  }
  if (url.pathname === "/api/contexto" && request.method === "GET") {
    await requireAnyPermission("project.register", "project.evaluate");
    const groups = await repository.groupsForUser(user);
    const first = groups[0];
    return json(
      {
        docente: {
          idDocente: first?.idDocente ?? "",
          nombreDocente: first?.nombreDocente ?? user.name ?? "",
          apellidoDocente: first?.apellidoDocente ?? "",
          emailDocenteInstitucional: user.email
        },
        grupos: groups
      },
      200,
      origin
    );
  }
  if (url.pathname === "/api/catalogos" && request.method === "GET") {
    await requirePermission("project.register");
    return json(await repository.catalogs(), 200, origin);
  }
  if (url.pathname.startsWith("/api/curriculos/") && request.method === "GET") {
    await requirePermission("project.register");
    const code = requirePathId(url, "/api/curriculos/");
    const curriculum = await repository.curriculum(code);
    if (!curriculum) throw new HttpError(404, "CURRICULUM_NOT_FOUND", "No existe el currículo solicitado.");
    return json(curriculum, 200, origin);
  }
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith("/estudiantes") && request.method === "GET") {
    await requirePermission("project.register");
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -"/estudiantes".length));
    if (!idGrupo) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    return json({ estudiantes: await repository.studentsForGroup(idGrupo, user) }, 200, origin);
  }
  const draftSuffix = "/proyecto/borrador";
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith(draftSuffix) && request.method === "PUT") {
    await requirePermission("project.register");
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -draftSuffix.length));
    if (!idGrupo || idGrupo.includes("/")) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    const body = await bodyAsJson<unknown>(request);
    if (!isRecord(body) || !("payload" in body)) {
      throw new HttpError(400, "INVALID_DRAFT", "El cuerpo del borrador no es válido.");
    }
    let expectedDraftVersion: number | undefined;
    if (body.expectedDraftVersion !== undefined) {
      if (
        typeof body.expectedDraftVersion !== "number" ||
        !Number.isInteger(body.expectedDraftVersion) ||
        body.expectedDraftVersion < 1
      ) {
        throw new HttpError(400, "INVALID_DRAFT_VERSION", "La versión del borrador no es válida.");
      }
      expectedDraftVersion = body.expectedDraftVersion;
    }
    const payload = normalizeProjectDraftPayload(body.payload, idGrupo);
    const saved = await repository.saveDraft(payload, user, expectedDraftVersion);
    return json(saved, 200, origin);
  }
  if (
    url.pathname.startsWith("/api/grupos/") &&
    url.pathname.endsWith("/proyecto") &&
    (request.method === "GET" || request.method === "PUT" || request.method === "POST")
  ) {
    await requirePermission("project.register");
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -"/proyecto".length));
    if (!idGrupo) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    if (request.method === "GET") {
      const [project, draft] = await Promise.all([
        repository.projectForGroup(idGrupo, user),
        repository.projectDraftForGroup(idGrupo, user)
      ]);
      return json({ existe: project !== null, proyecto: project, borrador: draft }, 200, origin);
    }
    await requirePermission("project.register");
    const payload = await bodyAsJson<ProyectoPayload>(request);
    if (payload.idGrupo !== idGrupo)
      throw new HttpError(409, "GROUP_MISMATCH", "El grupo del cuerpo no coincide con la ruta.");
    const saved = await repository.saveProject(payload, user);
    return json(
      {
        status: "SUCCESS",
        idProyectoAula: saved.id,
        actualizado: saved.updated,
        version: saved.version
      },
      saved.updated ? 200 : 201,
      origin
    );
  }
  if (url.pathname === "/api/cursos/integracion" && request.method === "GET") {
    await requirePermission("project.register");
    const criterion = (url.searchParams.get("q") ?? "").trim();
    if (criterion.length < 2)
      throw new HttpError(422, "QUERY_TOO_SHORT", "El criterio debe tener al menos dos caracteres.");
    return json({ cursos: await repository.searchCourses(criterion) }, 200, origin);
  }
  throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");
};

export async function fetchApi(request: Request, env: BackendEnv, trustedUser?: AuthUser | null): Promise<Response> {
  try {
    return await handleApi(request, env, trustedUser);
  } catch (error) {
    const requestedOrigin = request.headers.get("origin");
    const allowedOrigins = env.ALLOWED_ORIGIN.split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const origin =
      requestedOrigin && allowedOrigins.includes(requestedOrigin) ? requestedOrigin : (allowedOrigins[0] ?? "*");
    return errorResponse(error, origin);
  }
}

export type { BackendEnv } from "./env";
export { applyMigrations, hasSitePermission, isAcademicAdmin, prepareAcademicImport, recordSiteBrandingChange };
