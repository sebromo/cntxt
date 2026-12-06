import express from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AcademicDataService } from "@cntxt/backend/application/academic-data/academic-data-service";
import { ApplicationError } from "@cntxt/backend/application/errors";
import { createAcademicDataRouter } from "../src/http/routes/academic-data";

const servers: Array<ReturnType<ReturnType<typeof express>["listen"]>> = [];
const actor = { id: "teacher-1", email: "teacher@example.test" };

const startServer = async (service: Partial<AcademicDataService>, isAuthenticated = true) => {
  const app = express();
  app.use(
    createAcademicDataRouter(service as AcademicDataService, async (_request, response) => {
      if (!isAuthenticated) {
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

describe("Academic-data Express routes", () => {
  it("returns teacher context through the application service", async () => {
    const teacherContext = vi.fn(async () => ({
      docente: {
        idDocente: "T-1",
        nombreDocente: "Ada",
        apellidoDocente: "Lovelace",
        emailDocenteInstitucional: actor.email
      },
      grupos: []
    }));
    const baseUrl = await startServer({ teacherContext });

    const response = await fetch(`${baseUrl}/api/contexto`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      docente: {
        idDocente: "T-1",
        nombreDocente: "Ada",
        apellidoDocente: "Lovelace",
        emailDocenteInstitucional: actor.email
      },
      grupos: []
    });
    expect(teacherContext).toHaveBeenCalledWith(actor);
  });

  it("preserves the student-list response shape and assigned group id", async () => {
    const studentsForGroup = vi.fn(async () => [{ identificacion: "S-1", nombres: "Ada", apellidos: "Lovelace" }]);
    const baseUrl = await startServer({ studentsForGroup });

    const response = await fetch(`${baseUrl}/api/grupos/group-1/estudiantes`);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      estudiantes: [{ identificacion: "S-1", nombres: "Ada", apellidos: "Lovelace" }]
    });
    expect(studentsForGroup).toHaveBeenCalledWith(actor, "group-1");
  });

  it("maps denied access to the existing HTTP response contract", async () => {
    const catalogs = vi.fn(async () => {
      throw new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso para realizar esta acción.");
    });
    const baseUrl = await startServer({ catalogs });

    const response = await fetch(`${baseUrl}/api/catalogos`);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "PERMISSION_REQUIRED" }
    });
    expect(catalogs).toHaveBeenCalledWith(actor.id);
  });
});
