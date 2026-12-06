import { expect, test } from "@playwright/test";

const teacherEmail = process.env.CNTXT_TEST_TEACHER_EMAIL;
const teacherPassword = process.env.CNTXT_TEST_TEACHER_PASSWORD;

test("saves a project draft and restores it when reopened", async ({ page }) => {
  if (!teacherEmail || !teacherPassword) {
    throw new Error("The isolated E2E environment must provide synthetic teacher credentials.");
  }
  const failedApiRequests: string[] = [];
  page.on("requestfailed", (request) => {
    if (request.url().includes("/api/")) {
      failedApiRequests.push(
        `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown error"}`
      );
    }
  });

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(teacherEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(teacherPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await expect(
    page.getByRole("heading", { name: /^Bienvenido/ }),
    failedApiRequests.join("; ") || "Authentication and authorization bootstrap did not complete."
  ).toBeVisible();

  await page.getByRole("button", { name: "Registrar proyecto", exact: true }).click();
  const group = page.getByRole("button", { name: /Curso sintético Alfa.*Grupo 01/ });
  await expect(group).toBeVisible();
  await group.click();

  const title = "Borrador e2e recuperable";
  await page.getByPlaceholder("Ejemplo: Diseño de una máquina sostenible").fill(title);
  await page.getByRole("button", { name: "Guardar borrador" }).click();

  await expect(page.getByText("Borrador guardado. Puedes retomarlo desde esta página.")).toBeVisible();
  const draft = page.getByRole("button", { name: new RegExp(title) });
  await expect(draft).toBeVisible();
  await draft.click();

  await expect(page.getByRole("heading", { name: "Continúa tu borrador" })).toBeVisible();
  await expect(page.getByPlaceholder("Ejemplo: Diseño de una máquina sostenible")).toHaveValue(title);
});
