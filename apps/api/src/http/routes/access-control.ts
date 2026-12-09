import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/shared";
import type { AccessControlService } from "@cntxt/backend/access-control";
import type { AdminPersonDirectoryFilters } from "@cntxt/shared";

export interface AccessControlActor {
  id: string;
  email: string;
  name?: string;
}

type ActorResolver = (request: Request, response: Response) => Promise<AccessControlActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isAccountDirectoryFilter = (value: unknown): value is AdminPersonDirectoryFilters["account"] =>
  value === "all" || value === "present" || value === "absent" || value === "unverified";

const isAcademicDirectoryFilter = (value: unknown): value is AdminPersonDirectoryFilters["academic"] =>
  value === "all" || value === "active" || value === "inactive" || value === "none";

const singleParam = (request: Request, name: string): string | null => {
  const value = request.params[name];
  return typeof value === "string" && value.length > 0 && !value.includes("/") ? value : null;
};

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string): number => {
  if (code === "ADMIN_REQUIRED") return 403;
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (["STUDENT_NOT_FOUND", "STUDENT_LINK_NOT_FOUND", "PROJECT_NOT_FOUND", "USER_NOT_FOUND"].includes(code)) return 404;
  if (
    ["STUDENT_IDENTITY_CONFLICT", "LAST_ADMIN_REQUIRED", "GUEST_ROLE_REQUIRED", "VERIFIED_IDENTITY_REQUIRED"].includes(
      code
    )
  ) {
    return code === "VERIFIED_IDENTITY_REQUIRED" ? 422 : 409;
  }
  if (
    [
      "INVALID_ROLE",
      "INVALID_ROLE_LIST",
      "PROTECTED_ROLE",
      "INVALID_ROLE_PERMISSIONS",
      "INVALID_STUDENT_LINK",
      "INVALID_GUEST_ACCESS",
      "INVALID_USER_SEARCH",
      "INVALID_USER_ROLE_FILTER",
      "INVALID_USER_DIRECTORY_FILTER",
      "INVALID_USER_PROFILE"
    ].includes(code)
  ) {
    return 422;
  }
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: AccessControlActor) => Promise<void>
  ): RequestHandler =>
  (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent || !actor) return;
        await operation(request, response, actor);
      })
      .catch((error: unknown) => {
        if (error instanceof ApplicationError) {
          sendJson(response, { error: { code: error.code, message: error.message } }, statusFor(error.code));
          return;
        }
        next(error);
      });
  };

export const createAccessControlRouter = (
  service: Pick<
    AccessControlService,
    | "siteAccessForUser"
    | "roleSettings"
    | "updateRolePermissions"
    | "siteAccessOptions"
    | "userDirectory"
    | "updateUserName"
    | "updateUserRole"
    | "updateUserRoles"
    | "guestProjectOptions"
    | "updateGuestProjectAccess"
  >,
  resolveActor: ActorResolver
): Router => {
  const router = Router();
  router.use(express.json({ limit: "16kb" }));

  router.get(
    "/api/admin/access",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.siteAccessForUser(actor.id));
    })
  );

  router.get(
    "/api/admin/roles",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, { roles: await service.roleSettings(actor.id) });
    })
  );
  router.put(
    "/api/admin/roles/:role",
    execute(resolveActor, async (request, response, actor) => {
      const role = singleParam(request, "role");
      const permissions = isRecord(request.body) ? request.body.permissions : null;
      if (!role || !Array.isArray(permissions) || permissions.some((permission) => typeof permission !== "string")) {
        sendJson(
          response,
          { error: { code: "INVALID_ROLE_PERMISSIONS", message: "La lista de permisos no es válida." } },
          422
        );
        return;
      }
      await service.updateRolePermissions(actor.id, role, permissions);
      sendJson(response, { saved: true });
    })
  );
  router.get(
    "/api/admin/access-options",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.siteAccessOptions(actor.id));
    })
  );
  router.get(
    "/api/admin/guest-projects",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, { projects: await service.guestProjectOptions(actor.id) });
    })
  );
  router.get(
    "/api/admin/users",
    execute(resolveActor, async (request, response, actor) => {
      const readPage = (key: "limit" | "offset", fallback: number): number | null => {
        const value = request.query[key];
        if (value === undefined) return fallback;
        if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
        const parsed = Number(value);
        return Number.isSafeInteger(parsed) ? parsed : null;
      };
      const limit = readPage("limit", 50);
      const offset = readPage("offset", 0);
      if (limit === null || offset === null) {
        sendJson(response, { error: { code: "INVALID_PAGE", message: "La paginación no es válida." } }, 422);
        return;
      }
      const search = typeof request.query.q === "string" ? request.query.q : "";
      const role = typeof request.query.role === "string" ? request.query.role : "all";
      const periodId = request.query.period;
      const account = request.query.account;
      const academic = request.query.academic;
      if (
        (periodId !== undefined && typeof periodId !== "string") ||
        (account !== undefined && !isAccountDirectoryFilter(account)) ||
        (academic !== undefined && !isAcademicDirectoryFilter(academic))
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_USER_DIRECTORY_FILTER", message: "Los filtros del directorio no son válidos." } },
          422
        );
        return;
      }
      const filters: AdminPersonDirectoryFilters = {
        periodId: typeof periodId === "string" ? periodId : "",
        account: isAccountDirectoryFilter(account) ? account : "all",
        academic: isAcademicDirectoryFilter(academic) ? academic : "all"
      };
      sendJson(response, await service.userDirectory(actor.id, search, role, limit, offset, filters));
    })
  );
  router.put(
    "/api/admin/users/:authUserId/roles",
    execute(resolveActor, async (request, response, actor) => {
      const authUserId = singleParam(request, "authUserId");
      const roles = isRecord(request.body) ? request.body.roles : null;
      if (!authUserId || !Array.isArray(roles) || !roles.every((role): role is string => typeof role === "string")) {
        sendJson(response, { error: { code: "INVALID_ROLE_LIST", message: "La lista de roles no es válida." } }, 422);
        return;
      }
      await service.updateUserRoles(actor.id, authUserId, roles);
      sendJson(response, { updated: true });
    })
  );
  router.put(
    "/api/admin/users/:authUserId/roles/:role",
    execute(resolveActor, async (request, response, actor) => {
      const authUserId = singleParam(request, "authUserId");
      const role = singleParam(request, "role");
      if (!authUserId || !role) {
        sendJson(response, { error: { code: "INVALID_ROLE", message: "El usuario o rol no es válido." } }, 422);
        return;
      }
      await service.updateUserRole(actor.id, authUserId, role, true);
      sendJson(response, { updated: true });
    })
  );
  router.patch(
    "/api/admin/users/:authUserId",
    execute(resolveActor, async (request, response, actor) => {
      const authUserId = singleParam(request, "authUserId");
      const name = isRecord(request.body) ? request.body.name : null;
      if (!authUserId || typeof name !== "string") {
        sendJson(
          response,
          { error: { code: "INVALID_USER_PROFILE", message: "El nombre del usuario no es válido." } },
          422
        );
        return;
      }
      await service.updateUserName(actor.id, authUserId, name);
      sendJson(response, { updated: true });
    })
  );
  router.delete(
    "/api/admin/users/:authUserId/roles/:role",
    execute(resolveActor, async (request, response, actor) => {
      const authUserId = singleParam(request, "authUserId");
      const role = singleParam(request, "role");
      if (!authUserId || !role) {
        sendJson(response, { error: { code: "INVALID_ROLE", message: "El usuario o rol no es válido." } }, 422);
        return;
      }
      await service.updateUserRole(actor.id, authUserId, role, false);
      sendJson(response, { updated: true });
    })
  );
  router.put(
    "/api/admin/guest-access",
    execute(resolveActor, async (request, response, actor) => {
      if (
        !isRecord(request.body) ||
        typeof request.body.authUserId !== "string" ||
        typeof request.body.projectId !== "string" ||
        typeof request.body.assigned !== "boolean"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_GUEST_ACCESS", message: "La asignación del invitado no es válida." } },
          422
        );
        return;
      }
      await service.updateGuestProjectAccess(
        actor.id,
        request.body.authUserId,
        request.body.projectId,
        request.body.assigned
      );
      sendJson(response, { updated: true });
    })
  );

  return router;
};
