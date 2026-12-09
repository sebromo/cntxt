import type { Client } from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendEnv } from "../src/env";

const database = vi.hoisted(() => ({ withClient: vi.fn() }));
vi.mock("../src/db/postgres", () => ({ withClient: database.withClient }));

import {
  saveStudentTeamSubmission,
  selectStudentTeam,
  studentTeamSubmission
} from "../src/infrastructure/postgres/repositories/team-evaluation-repository";

const env = { PERIODO_MATRICULAS: "20262" } as BackendEnv;

const createClient = (query: ReturnType<typeof vi.fn>) => ({ query }) as unknown as Client;

describe("team submissions and evaluation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(vi.fn()))
    );
  });

  it("creates a team membership only for an actively enrolled email-matched student", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("SELECT matched.student_id")) return { rows: [{ student_id: "student-1" }], rowCount: 1 };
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
      if (sql.includes("SELECT matched.student_id")) return { rows: [{ student_id: "student-1" }], rowCount: 1 };
      if (sql.includes("SELECT team_number FROM cntxt.team_evaluations")) {
        return { rows: [{ team_number: 2 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(selectStudentTeam(env, "student-account", "project-1", 2)).rejects.toMatchObject({
      code: "TEAM_SELECTION_CLOSED"
    });
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO cntxt.project_team_memberships"),
      expect.anything()
    );
    expect(query).toHaveBeenCalledWith("ROLLBACK");
  });

  it("limits student submission reads to active enrollment, including the status override", async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(studentTeamSubmission(env, "student-account")).resolves.toEqual([]);

    expect(query).toHaveBeenCalledWith(expect.stringContaining("JOIN cntxt.enrollments enrollment"), [
      "student-account"
    ]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining(
        "coalesce(nullif(status_override.override_value, ''), nullif(enrollment.course_status, '')"
      ),
      ["student-account"]
    );
  });

  it("denies writes when no active enrollment matches the project group", async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    database.withClient.mockImplementation(async (_env: unknown, operation: (client: Client) => Promise<unknown>) =>
      operation(createClient(query))
    );

    await expect(
      saveStudentTeamSubmission(env, "student-account", "project-1", {
        title: "Title",
        summary: "Summary",
        conclusions: "Conclusions"
      })
    ).rejects.toMatchObject({ code: "TEAM_SELECTION_NOT_ALLOWED" });

    expect(query).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE OF membership, enrollment"), [
      "student-account",
      "project-1"
    ]);
    expect(query).toHaveBeenCalledWith("ROLLBACK");
  });
});
