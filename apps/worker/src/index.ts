import type { Catalogos, ProyectoPayload } from "@cntxt/shared";
import { validateProjectPayload } from "@cntxt/shared";
import { authenticateRequest } from "./auth/google";
import type { Env } from "./env";
import { errorResponse, HttpError, json } from "./errors";
import { CntxtRepository } from "./repositories/cntxt";
import { syncSheetsToCf } from "./sync/sheets";

const route = (request: Request): URL => new URL(request.url);

const withCors = (request: Request, env: Env): string => {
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

const requirePathId = (url: URL, prefix: string): string => {
  const value = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!value || value.includes("/")) throw new HttpError(400, "INVALID_ID", "El identificador no es válido.");
  return value;
};

const handleApi = async (request: Request, env: Env): Promise<Response> => {
  const origin = withCors(request, env);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST, PUT, OPTIONS" } });

  const url = route(request);
  if (url.pathname === "/health" && request.method === "GET") return json({ status: "ok", service: "cntxt-api" }, 200, origin);
  if (!url.pathname.startsWith("/api/")) throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");

  const user = await authenticateRequest(request, env);
  const repository = new CntxtRepository(env);

  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    return json({ user }, 200, origin);
  }
  if (url.pathname === "/api/contexto" && request.method === "GET") {
    const groups = await repository.groupsForEmail(user.email);
    if (groups.length === 0) throw new HttpError(404, "NO_GROUPS", "No se encontraron grupos asignados para el usuario.");
    const first = groups[0];
    if (!first) throw new HttpError(404, "NO_GROUPS", "No se encontraron grupos asignados para el usuario.");
    return json({ docente: { idDocente: first.idDocente, nombre: first.nombreDocente, apellido: first.apellidoDocente, email: user.email }, grupos: groups }, 200, origin);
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
    return json({ estudiantes: await repository.studentsForGroup(idGrupo, user.email) }, 200, origin);
  }
  if (url.pathname.startsWith("/api/grupos/") && url.pathname.endsWith("/proyecto") && (request.method === "GET" || request.method === "PUT" || request.method === "POST")) {
    const idGrupo = decodeURIComponent(url.pathname.slice("/api/grupos/".length, -"/proyecto".length));
    if (!idGrupo) throw new HttpError(400, "INVALID_GROUP", "El grupo no es válido.");
    if (request.method === "GET") {
      const project = await repository.projectForGroup(idGrupo, user.email);
      return json({ existe: project !== null, proyecto: project }, 200, origin);
    }
    const payload = await bodyAsJson<ProyectoPayload>(request);
    if (payload.idGrupo !== idGrupo) throw new HttpError(409, "GROUP_MISMATCH", "El grupo del cuerpo no coincide con la ruta.");
    const [catalogs, students] = await Promise.all([
      repository.catalogs(),
      repository.studentsForGroup(idGrupo, user.email)
    ]);
    const enrolledIds = new Set(students.map((student) => String(student.Identificacion ?? "").trim()));
    validateProjectPayload(payload, catalogs as Catalogos, enrolledIds);
    const saved = await repository.saveProject(payload, user.email);
    return json({ status: "SUCCESS", idProyectoAula: saved.id, actualizado: saved.updated }, saved.updated ? 200 : 201, origin);
  }
  if (url.pathname === "/api/cursos/integracion" && request.method === "GET") {
    const criterion = (url.searchParams.get("q") ?? "").trim();
    if (criterion.length < 2) throw new HttpError(422, "QUERY_TOO_SHORT", "El criterio debe tener al menos dos caracteres.");
    return json({ cursos: await repository.searchCourses(criterion) }, 200, origin);
  }
  throw new HttpError(404, "NOT_FOUND", "La ruta no existe.");
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handleApi(request, env);
    } catch (error) {
      const requestedOrigin = request.headers.get("origin");
      const allowedOrigins = env.ALLOWED_ORIGIN.split(",").map((value) => value.trim()).filter(Boolean);
      const origin = requestedOrigin && allowedOrigins.includes(requestedOrigin) ? requestedOrigin : allowedOrigins[0] ?? "*";
      return errorResponse(error, origin);
    }
  },
  async scheduled(_controller: ScheduledController, env: Env, _context: ExecutionContext): Promise<void> {
    await syncSheetsToCf(env);
  }
};
