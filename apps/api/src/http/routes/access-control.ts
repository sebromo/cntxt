import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { AccessControlService } from "@cntxt/backend/application/access-control/access-control-service";

export interface AccessControlActor {
  id: string;
  email: string;
  name?: string;
}

type ActorResolver = (request: Request, response: Response) => Promise<AccessControlActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const singleParam = (request: Request, name: string): string | null => {
  const value = request.params[name];
  return typeof value === "string" && value.length > 0 && !value.includes("/") ? value : null;
};

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (code: string): number => {
  if (code === "DATABASE_UNAVAILABLE") return 503;
  if (["STUDENT_NOT_FOUND", "STUDENT_LINK_NOT_FOUND", "PROJECT_NOT_FOUND"].includes(code)) return 404;
  if (
    ["STUDENT_IDENTITY_CONFLICT", "LAST_ADMIN_REQUIRED", "GUEST_ROLE_REQUIRED", "VERIFIED_IDENTITY_REQUIRED"].includes(
      code
    )
  ) {
    return code === "VERIFIED_IDENTITY_REQUIRED" ? 422 : 409;
  }
  if (["INVALID_ROLE", "INVALID_ROLE_PERMISSIONS", "INVALID_STUDENT_LINK", "INVALID_GUEST_ACCESS"].includes(code)) {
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
    | "isAdministrator"
    | "roleSettings"
    | "updateRolePermissions"
    | "siteAccessOptions"
    | "updateUserRole"
    | "linkStudentIdentity"
    | "unlinkStudentIdentity"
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

  const administratorOnly = (
    operation: (request: Request, response: Response, actor: AccessControlActor) => Promise<void>
  ): RequestHandler =>
    execute(resolveActor, async (request, response, actor) => {
      if (!(await service.isAdministrator(actor.id))) {
        sendJson(
          response,
          { error: { code: "ADMIN_REQUIRED", message: "Se requiere autorización de administrador del sitio." } },
          403
        );
        return;
      }
      await operation(request, response, actor);
    });

  router.get(
    "/api/admin/roles",
    administratorOnly(async (_request, response) => {
      sendJson(response, { roles: await service.roleSettings() });
    })
  );
  router.put(
    "/api/admin/roles/:role",
    administratorOnly(async (request, response, actor) => {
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
    administratorOnly(async (_request, response) => {
      sendJson(response, await service.siteAccessOptions());
    })
  );
  router.put(
    "/api/admin/users/:authUserId/roles/:role",
    administratorOnly(async (request, response, actor) => {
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
  router.delete(
    "/api/admin/users/:authUserId/roles/:role",
    administratorOnly(async (request, response, actor) => {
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
  router.post(
    "/api/admin/student-links",
    administratorOnly(async (request, response, actor) => {
      if (
        !isRecord(request.body) ||
        typeof request.body.studentId !== "string" ||
        typeof request.body.authUserId !== "string"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_STUDENT_LINK", message: "Indica el registro y la cuenta institucional." } },
          422
        );
        return;
      }
      await service.linkStudentIdentity(actor.id, request.body.studentId, request.body.authUserId);
      sendJson(response, { linked: true });
    })
  );
  router.delete(
    "/api/admin/student-links/:studentId",
    administratorOnly(async (request, response, actor) => {
      const studentId = singleParam(request, "studentId");
      if (!studentId) {
        sendJson(
          response,
          { error: { code: "INVALID_STUDENT_LINK", message: "El registro estudiantil no es válido." } },
          422
        );
        return;
      }
      await service.unlinkStudentIdentity(actor.id, studentId);
      sendJson(response, { unlinked: true });
    })
  );
  router.put(
    "/api/admin/guest-access",
    administratorOnly(async (request, response, actor) => {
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
