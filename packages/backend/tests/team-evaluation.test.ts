import type { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";

const database = vi.hoisted(() => ({ withClient: vi.fn() }));
vi.mock("../src/db/postgres", () => ({ withClient: database.withClient }));

import { saveStudentTeamSubmission, saveTeacherTeamEvaluation, selectStudentTeam } from "../src/team-evaluation";

const env = { PERIODO_MATRICULAS: "20262" } as BackendEnv;

const createClient = (query: ReturnType<typeof vi.fn>) => ({ query }) as unknown as Client;

describe("team submissions and evaluation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(vi.fn()))
    );
  });

  it("rejects a team submission that exceeds the agreed text limits", async () => {
    const query = vi.fn();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(
      saveStudentTeamSubmission(env, "student-account", "project-1", {
        title: "x".repeat(151),
        summary: "",
        conclusions: ""
      })
    ).rejects.toMatchObject({ status: 422, code: "SUBMISSION_TOO_LONG" });
    expect(query).not.toHaveBeenCalled();
  });

  it("requires all four criteria before publishing an evaluation", async () => {
    const query = vi.fn();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(
      saveTeacherTeamEvaluation(env, "teacher-account", "group-1", "project-1", 1, {
        alignmentScore: 5,
        contextScore: null,
        feasibilityScore: 4,
        evidenceScore: 5,
        observations: "",
        publish: true
      })
    ).rejects.toMatchObject({ status: 422, code: "INCOMPLETE_EVALUATION" });
    expect(query).not.toHaveBeenCalled();
  });

  it("creates a team membership only for an actively enrolled linked student", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT link.student_id")) return { rows: [{ student_id: "student-1" }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(selectStudentTeam(env, "student-account", "project-1", 2)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO cntxt.project_team_memberships"), [
      "project-1",
      2,
      "student-1",
      "student-account"
    ]);
    expect(query).toHaveBeenCalledWith("COMMIT");
  });

  it("prevents changing teams after an evaluation has been published", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT link.student_id")) return { rows: [{ student_id: "student-1" }], rowCount: 1 };
      if (sql.includes("SELECT team_number FROM cntxt.team_evaluations")) {
        return { rows: [{ team_number: 2 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(selectStudentTeam(env, "student-account", "project-1", 2)).rejects.toMatchObject({
      status: 409,
      code: "TEAM_SELECTION_CLOSED"
    });
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO cntxt.project_team_memberships"),
      expect.anything()
    );
    expect(query).toHaveBeenCalledWith("ROLLBACK");
  });
});
