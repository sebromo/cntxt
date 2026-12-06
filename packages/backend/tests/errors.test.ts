import { describe, expect, it } from "vitest";
import { ApplicationError } from "../src/application/errors";
import { ProjectValidationError } from "../src/domain/projects/project-policy";
import { errorResponse } from "../src/errors";

describe("API error responses", () => {
  it("maps validation failures to HTTP 422", async () => {
    const response = errorResponse(new ProjectValidationError("Datos inválidos.", ["Falta el título."]), "*");
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({
      error: { code: "VALIDATION_ERROR", message: "Datos inválidos.", details: ["Falta el título."] }
    });
  });

  it("maps application permission failures without embedding HTTP status in the use case", async () => {
    const response = errorResponse(new ApplicationError("PERMISSION_REQUIRED", "No tienes permiso."), "*");
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: { code: "PERMISSION_REQUIRED", message: "No tienes permiso." }
    });
  });

  it("maps database availability failures to HTTP 503", () => {
    expect(
      errorResponse(new ApplicationError("DATABASE_UNAVAILABLE", "Base de datos no disponible."), "*").status
    ).toBe(503);
  });
});
