import { expect, test } from "@playwright/test";

const teacherEmail = process.env.CNTXT_TEST_TEACHER_EMAIL;
const teacherPassword = process.env.CNTXT_TEST_TEACHER_PASSWORD;

test("selects a team, saves its submission, publishes an evaluation, and views results", async ({ page }) => {
  if (!teacherEmail || !teacherPassword) {
    throw new Error("The isolated E2E environment must provide synthetic teacher credentials.");
  }

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(teacherEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(teacherPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await expect(page.getByRole("heading", { name: /^Bienvenido/ })).toBeVisible();

  const authState = await page.evaluate(async () => {
    const [sessionResponse, accessResponse] = await Promise.all([
      fetch("/api/auth/get-session"),
      fetch("/api/admin/access")
    ]);
    return {
      session: await sessionResponse.json(),
      accessStatus: accessResponse.status,
      access: await accessResponse.json()
    };
  });
  expect(authState, JSON.stringify(authState)).toMatchObject({
    session: { user: { emailVerified: true } },
    accessStatus: 200,
    access: { permissions: expect.arrayContaining(["team.choose", "team.submit", "project.evaluate"]) }
  });

  await page.getByRole("button", { name: "Equipos y entrega", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Equipos y entrega final" })).toBeVisible();
  const teamOption = page.getByRole("radio", { name: /Equipo 1: CNTXT E2E Team/ });
  await expect(teamOption).toBeEnabled();
  const selectionResponse = page.waitForResponse(
    (response) => response.url().includes("/api/student/teams") && response.request().method() === "PUT"
  );
  await teamOption.click();
  expect((await selectionResponse).ok()).toBeTruthy();
  await expect(teamOption).toBeChecked();
  await expect(page.getByRole("heading", { name: "Entrega del equipo 1" })).toBeVisible();

  await page.getByLabel(/^Título/).fill("CNTXT E2E shared submission");
  await page.getByLabel(/^Resumen/).fill("Synthetic team summary.");
  await page.getByLabel(/^Conclusiones/).fill("Synthetic team conclusions.");
  await page.getByRole("button", { name: "Guardar entrega compartida" }).click();
  await expect(page.locator(".alert.success")).toContainText("Entrega del equipo guardada.");

  await page.getByRole("button", { name: "Evaluar proyectos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Evaluar proyectos por equipo" })).toBeVisible();
  const team = page.locator(".evaluation-card").filter({ hasText: "Equipo 1: CNTXT E2E Team" });
  await expect(team).toContainText("CNTXT E2E shared submission");

  for (const criterion of [
    "Alineación con resultados de aprendizaje",
    "Pertinencia del contexto",
    "Viabilidad de la propuesta",
    "Calidad de las evidencias"
  ]) {
    await team.getByLabel(criterion).selectOption("5");
  }
  await expect(team.locator(".evaluation-total")).toContainText("5.00 / 5");
  await team.getByLabel("Observaciones", { exact: true }).fill("Synthetic evaluation feedback.");
  page.once("dialog", (dialog) => dialog.accept());
  const publishButton = team.getByRole("button", { name: "Publicar evaluación" });
  await expect(publishButton).toBeEnabled();
  await publishButton.click();
  await expect(page.locator(".alert.success")).toContainText("Evaluación publicada. Total del equipo: 5.00 / 5.");

  await page.getByRole("button", { name: "Consultar resultados", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resultados publicados" })).toBeVisible();
  await expect(page.locator(".published-result")).toContainText("5.00 / 5");
  await expect(page.locator(".published-result")).toContainText("Synthetic evaluation feedback.");
});
