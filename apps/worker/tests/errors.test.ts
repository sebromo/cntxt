import { describe, expect, it } from "vitest";
import { ValidationError } from "@cntxt/shared";
import { errorResponse } from "../src/errors";

describe("Worker error responses", () => {
  it("maps validation failures to HTTP 422", async () => {
    const response = errorResponse(new ValidationError("Datos inválidos.", ["Falta el título."]), "*");
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({
      error: { code: "VALIDATION_ERROR", message: "Datos inválidos.", details: ["Falta el título."] }
    });
  });
});