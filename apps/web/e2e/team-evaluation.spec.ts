import AxeBuilder from "@axe-core/playwright";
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

  await page.getByRole("link", { name: "Equipos y entrega", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Equipos y entrega final" })).toBeVisible();
  await expect(page).toHaveURL(/\/student\/work$/);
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

  await page.getByRole("link", { name: "Evaluar proyectos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Evaluar proyectos por equipo" })).toBeVisible();
  await expect(page).toHaveURL(/\/projects\/evaluate$/);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Equipos y entrega final" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Evaluar proyectos por equipo" })).toBeVisible();
  await page.reload();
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

  await page.getByRole("link", { name: "Consultar resultados", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Resultados publicados" })).toBeVisible();
  await expect(page).toHaveURL(/\/results$/);
  await expect(page.locator(".published-result")).toContainText("5.00 / 5");
  await expect(page.locator(".published-result")).toContainText("Synthetic evaluation feedback.");

  await page.goto("/admin/server");
  await expect(page.getByRole("heading", { name: "No tienes acceso a esta sección" })).toBeVisible();
  await page.goto("/missing-section");
  await expect(page.getByRole("heading", { name: "Página no encontrada" })).toBeVisible();
});

test("keeps local drafts across project refreshes and retains edits after a failed save", async ({ page }) => {
  if (!teacherEmail || !teacherPassword) {
    throw new Error("The isolated E2E environment must provide synthetic teacher credentials.");
  }

  const teams = [
    {
      projectId: "e2e-project-a",
      projectTitle: "E2E Project A",
      projectStatement: "Synthetic project A.",
      groupId: "e2e-group-a",
      course: "Synthetic course A",
      groupNumber: "01",
      teamNumber: 1,
      teamTitle: "Team A",
      selectedTeamNumber: 1 as number | null,
      published: false
    },
    {
      projectId: "e2e-project-b",
      projectTitle: "E2E Project B",
      projectStatement: "Synthetic project B.",
      groupId: "e2e-group-b",
      course: "Synthetic course B",
      groupNumber: "02",
      teamNumber: 1,
      teamTitle: "Team B",
      selectedTeamNumber: null as number | null,
      published: false
    }
  ];
  const submissions = teams.map((team) => ({
    projectId: team.projectId,
    projectTitle: team.projectTitle,
    groupId: team.groupId,
    course: team.course,
    groupNumber: team.groupNumber,
    teamNumber: team.teamNumber,
    teamTitle: team.teamTitle,
    submission: null,
    evaluation: null
  }));

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(teacherEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(teacherPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await expect(page.getByRole("heading", { name: /^Bienvenido/ })).toBeVisible();

  await page.route("**/api/student/teams", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(teams) });
      return;
    }
    if (route.request().method() === "PUT") {
      const request: unknown = route.request().postDataJSON();
      if (
        typeof request !== "object" ||
        request === null ||
        !("projectId" in request) ||
        typeof request.projectId !== "string" ||
        !("teamNumber" in request) ||
        typeof request.teamNumber !== "number"
      ) {
        throw new Error("The synthetic team-selection request had an invalid shape.");
      }
      for (const team of teams) {
        if (team.projectId === request.projectId) team.selectedTeamNumber = request.teamNumber;
      }
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ selected: true }) });
      return;
    }
    await route.continue();
  });
  await page.route("**/api/student/submissions", async (route) => {
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(submissions) });
  });
  await page.route("**/api/student/submissions/*", async (route) => {
    if (route.request().method() === "PUT") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: "E2E_SAVE_FAILED", message: "Synthetic save failure." } })
      });
      return;
    }
    await route.continue();
  });

  await page.getByRole("link", { name: "Equipos y entrega", exact: true }).click();
  const projectA = page.locator(".team-project-card").filter({ hasText: "E2E Project A" });
  await projectA.getByLabel("Título").fill("Unsaved A title");
  await projectA.getByLabel("Conclusiones").fill("Unsaved A conclusions");
  await page.getByRole("radio", { name: /Equipo 1: Team B/ }).click();

  await expect(projectA.getByLabel("Título")).toHaveValue("Unsaved A title");
  await expect(projectA.getByLabel("Conclusiones")).toHaveValue("Unsaved A conclusions");
  await expect(page.locator(".pending-drafts")).toContainText("Hay cambios sin guardar en 1 proyecto");

  await projectA.getByRole("button", { name: "Guardar entrega compartida" }).click();
  await expect(page.getByRole("alert")).toContainText("Synthetic save failure.");
  await expect(projectA.getByLabel("Título")).toHaveValue("Unsaved A title");
  await expect(projectA.getByLabel("Conclusiones")).toHaveValue("Unsaved A conclusions");

  let leaveWarningShown = false;
  page.once("dialog", async (dialog) => {
    leaveWarningShown = dialog.message().includes("cambios de entrega sin guardar");
    await dialog.dismiss();
  });
  await page.getByRole("link", { name: "Evaluar proyectos", exact: true }).click();
  expect(leaveWarningShown).toBe(true);
  await expect(page.getByRole("heading", { name: "Equipos y entrega final" })).toBeVisible();
  await expect(projectA.getByLabel("Título")).toHaveValue("Unsaved A title");

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 }
  ]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  }
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
});
