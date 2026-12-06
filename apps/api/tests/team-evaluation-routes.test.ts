import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApplicationError } from "@cntxt/backend/application/errors";
import type { TeamEvaluationService } from "@cntxt/backend/application/team-evaluation/team-evaluation-service";
import { createTeamEvaluationRouter } from "../src/http/routes/team-evaluation";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "teacher-1", email: "teacher@example.test" };

const startServer = async (service: Partial<TeamEvaluationService>, authenticated = true) => {
  const app = express();
  app.use(
    createTeamEvaluationRouter(service as TeamEvaluationService, async (_request, response) => {
      if (!authenticated) {
        response.status(401).json({ error: { code: "AUTH_REQUIRED" } });
        return null;
      }
      return actor;
    })
  );
  const server = app.listen(0);
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP server address.");
  return `http://127.0.0.1:${address.port}`;
};

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        })
    )
  );
});

describe("Team-evaluation Express routes", () => {
  it("preserves the student team selection response contract", async () => {
    const selectStudentTeam = vi.fn(async () => undefined);
    const baseUrl = await startServer({ selectStudentTeam });

    const response = await fetch(`${baseUrl}/api/student/teams`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: "project-1", teamNumber: 2 })
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ selected: true });
    expect(selectStudentTeam).toHaveBeenCalledWith(actor.id, "project-1", 2);
  });

  it("returns published results through the application service", async () => {
    const results = vi.fn(async () => []);
    const baseUrl = await startServer({ results });

    const response = await fetch(`${baseUrl}/api/results`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([]);
    expect(results).toHaveBeenCalledWith(actor);
  });

  it("maps application authorization failures to forbidden responses", async () => {
    const guestProjectSummaries = vi.fn(async () => {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    });
    const baseUrl = await startServer({ guestProjectSummaries });

    const response = await fetch(`${baseUrl}/api/guest/projects`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "PERMISSION_REQUIRED" }
    });
  });

  it("rejects unauthenticated requests before calling the service", async () => {
    const results = vi.fn(async () => []);
    const baseUrl = await startServer({ results }, false);

    const response = await fetch(`${baseUrl}/api/results`);

    expect(response.status).toBe(401);
    expect(results).not.toHaveBeenCalled();
  });
});
