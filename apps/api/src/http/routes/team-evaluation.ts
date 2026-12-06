import express, { Router, type Request, type RequestHandler, type Response } from "express";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type {
  TeamEvaluationActor,
  TeamEvaluationService
} from "@cntxt/backend/application/team-evaluation/team-evaluation-service";
import type { EvaluationInput } from "@cntxt/backend/domain/team-evaluation/model";

type ActorResolver = (request: Request, response: Response) => Promise<TeamEvaluationActor | null>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const param = (request: Request, name: string): string | undefined => {
  const value = request.params[name];
  return Array.isArray(value) ? value[0] : value;
};

const sendJson = (response: Response, body: unknown, status = 200): void => {
  response.setHeader("cache-control", "no-store");
  response.status(status).json(body);
};

const statusFor = (error: ApplicationError): number => {
  if (
    error.code === "PERMISSION_REQUIRED" ||
    error.code === "TEAM_SELECTION_NOT_ALLOWED" ||
    error.code === "GROUP_FORBIDDEN"
  ) {
    return 403;
  }
  if (error.code === "TEAM_NOT_FOUND" || error.code === "GROUP_NOT_FOUND") return 404;
  if (
    ["TEAM_SELECTION_CLOSED", "SUBMISSION_LOCKED", "SUBMISSION_REQUIRED", "EVALUATION_ALREADY_PUBLISHED"].includes(
      error.code
    )
  ) {
    return 409;
  }
  if (
    [
      "INVALID_TEAM_SELECTION",
      "INVALID_EVALUATION",
      "INCOMPLETE_EVALUATION",
      "SUBMISSION_TOO_LONG",
      "INVALID_SUBMISSION"
    ].includes(error.code)
  ) {
    return 422;
  }
  return 500;
};

const execute =
  (
    resolveActor: ActorResolver,
    operation: (request: Request, response: Response, actor: TeamEvaluationActor) => Promise<void>
  ): RequestHandler =>
  (request, response, next) => {
    void resolveActor(request, response)
      .then(async (actor) => {
        if (response.headersSent) return;
        if (!actor) {
          sendJson(response, { error: { code: "AUTH_REQUIRED", message: "Se requiere autenticación." } }, 401);
          return;
        }
        await operation(request, response, actor);
      })
      .catch((error: unknown) => {
        if (error instanceof ApplicationError) {
          sendJson(response, { error: { code: error.code, message: error.message } }, statusFor(error));
          return;
        }
        next(error);
      });
  };

export const createTeamEvaluationRouter = (
  service: Pick<
    TeamEvaluationService,
    | "studentTeamOptions"
    | "selectStudentTeam"
    | "studentSubmissions"
    | "saveStudentSubmission"
    | "teacherTeamSubmissions"
    | "saveTeacherEvaluation"
    | "guestProjectSummaries"
    | "results"
  >,
  resolveActor: ActorResolver
): Router => {
  const router = Router();

  router.get(
    "/api/student/teams",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.studentTeamOptions(actor.id));
    })
  );
  router.put(
    "/api/student/teams",
    express.json({ limit: "64kb" }),
    execute(resolveActor, async (request, response, actor) => {
      if (
        !isRecord(request.body) ||
        typeof request.body.projectId !== "string" ||
        typeof request.body.teamNumber !== "number"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_TEAM_SELECTION", message: "Selecciona un equipo disponible." } },
          422
        );
        return;
      }
      await service.selectStudentTeam(actor.id, request.body.projectId, request.body.teamNumber);
      sendJson(response, { selected: true });
    })
  );
  router.get(
    "/api/student/submissions",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.studentSubmissions(actor.id));
    })
  );
  router.put(
    "/api/student/submissions/:projectId",
    express.json({ limit: "64kb" }),
    execute(resolveActor, async (request, response, actor) => {
      const projectId = param(request, "projectId");
      if (
        !projectId ||
        projectId.includes("/") ||
        !isRecord(request.body) ||
        typeof request.body.title !== "string" ||
        typeof request.body.summary !== "string" ||
        typeof request.body.conclusions !== "string"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_SUBMISSION", message: "Completa los campos de la entrega." } },
          422
        );
        return;
      }
      const saved = await service.saveStudentSubmission(actor.id, projectId, {
        title: request.body.title,
        summary: request.body.summary,
        conclusions: request.body.conclusions
      });
      sendJson(response, saved);
    })
  );
  router.get(
    "/api/teacher/evaluations/:groupId",
    execute(resolveActor, async (request, response, actor) => {
      const groupId = param(request, "groupId");
      if (!groupId || groupId.includes("/")) {
        sendJson(response, { error: { code: "INVALID_EVALUATION_ROUTE", message: "El grupo no es válido." } }, 400);
        return;
      }
      sendJson(response, { teams: await service.teacherTeamSubmissions(actor, groupId) });
    })
  );
  router.put(
    "/api/teacher/evaluations/:groupId/:teamNumber",
    express.json({ limit: "64kb" }),
    execute(resolveActor, async (request, response, actor) => {
      const groupId = param(request, "groupId");
      const teamNumberValue = param(request, "teamNumber");
      const teamNumber = Number(teamNumberValue);
      if (
        !groupId ||
        groupId.includes("/") ||
        !teamNumberValue ||
        !Number.isInteger(teamNumber) ||
        teamNumber < 1 ||
        teamNumber > 999
      ) {
        sendJson(response, { error: { code: "INVALID_TEAM", message: "El equipo no es válido." } }, 400);
        return;
      }
      if (
        !isRecord(request.body) ||
        typeof request.body.projectId !== "string" ||
        typeof request.body.observations !== "string" ||
        typeof request.body.publish !== "boolean"
      ) {
        sendJson(
          response,
          { error: { code: "INVALID_EVALUATION", message: "Completa los campos de evaluación." } },
          422
        );
        return;
      }
      const score = (name: string): number | null => {
        const value = request.body[name];
        if (value === null) return null;
        return typeof value === "number" ? value : Number.NaN;
      };
      const input: EvaluationInput = {
        alignmentScore: score("alignmentScore"),
        contextScore: score("contextScore"),
        feasibilityScore: score("feasibilityScore"),
        evidenceScore: score("evidenceScore"),
        observations: request.body.observations,
        publish: request.body.publish
      };
      const saved = await service.saveTeacherEvaluation(actor, groupId, request.body.projectId, teamNumber, input);
      sendJson(response, saved);
    })
  );
  router.get(
    "/api/guest/projects",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.guestProjectSummaries(actor.id));
    })
  );
  router.get(
    "/api/results",
    execute(resolveActor, async (_request, response, actor) => {
      sendJson(response, await service.results(actor));
    })
  );

  return router;
};
