import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Client } from "pg";
import type { Env } from "../src/env";

const { withClient } = vi.hoisted(() => ({ withClient: vi.fn() }));

vi.mock("../src/db/postgres", () => ({ withClient }));

import { CntxtRepository } from "../src/repositories/cntxt";

const env = {
  PERIODO_MATRICULAS: "20262"
} as Env;

const groupRow = {
  id_grupo: "ME0017-001",
  codigo_curso: "ME0017",
  nombre_curso: "Diseño mecánico",
  numero_grupo: "001",
  id_docente: "DOCENTE-1",
  nombre_docente: "Ana",
  apellido_docente: "Pérez",
  email_docente_institucional: "ana@pascualbravo.edu.co"
};

describe("CNTXT PostgreSQL repository", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("uses institutional email columns and maps them to the API contract", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [groupRow] });
    withClient.mockImplementation(async (_env, operation) =>
      operation({ query } as unknown as Client)
    );

    const groups = await new CntxtRepository(env).groupsForEmail(" ana@pascualbravo.edu.co ");

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("teacher_email_institutional"),
      ["20262", "ana@pascualbravo.edu.co"]
    );
    expect(groups[0]).toMatchObject({
      idGrupo: "ME0017-001",
      emailDocenteInstitucional: "ana@pascualbravo.edu.co"
    });
    expect(groups[0]).not.toHaveProperty("emailDocente");
  });

  it("rejects group access when the institutional email is blank", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ ...groupRow, email_docente_institucional: "" }]
    });
    withClient.mockImplementation(async (_env, operation) =>
      operation({ query } as unknown as Client)
    );

    await expect(
      new CntxtRepository(env).studentsForGroup("ME0017-001", "ana@pascualbravo.edu.co")
    ).rejects.toMatchObject({ status: 403, code: "GROUP_FORBIDDEN" });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
