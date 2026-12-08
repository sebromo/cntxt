import { expect, test } from "@playwright/test";

const adminEmail = process.env.CNTXT_TEST_ADMIN_EMAIL;
const adminPassword = process.env.CNTXT_TEST_ADMIN_PASSWORD;

test("creates a course group from its course and assigns an active teacher", async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    throw new Error("The integrated test stack must provide its disposable admin credentials.");
  }

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await page.getByRole("link", { name: "Administración", exact: true }).click();
  await page.getByRole("button", { name: "Datos académicos" }).click();
  await page.getByRole("button", { name: "Registros" }).click();
  await page.getByLabel("Entidad").selectOption("course");

  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Código de asignatura").fill("E2E-COURSE-001");
  await page.getByLabel("Nombre de asignatura").fill("Asignatura de prueba");
  await page.getByLabel("Sinónimo de asignatura").fill("Prueba");
  await page.getByRole("button", { name: "Crear registro" }).click();

  const courseRow = page.locator("tr").filter({ hasText: "E2E-COURSE-001" });
  await expect(courseRow.getByRole("button", { name: "Administrar grupos" })).toBeVisible();
  await courseRow.getByRole("button", { name: "Administrar grupos" }).click();

  const groups = page.locator(".course-groups-workspace");
  await groups.getByLabel("Período académico").fill("2026-A");
  await groups.getByRole("button", { name: "Consultar grupos" }).click();
  await groups.getByRole("button", { name: "Nuevo grupo" }).click();
  await groups.getByLabel("Número de grupo").fill("01");
  await groups.getByLabel("Docente asignado").selectOption({ index: 1 });
  await groups.getByLabel("Horario").fill("Lunes 08:00");
  await groups.getByRole("button", { name: "Crear grupo" }).click();

  await expect(groups.getByText("01 · E2E-COURSE-001-01")).toBeVisible();
});
