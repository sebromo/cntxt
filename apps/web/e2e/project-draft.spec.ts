import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const teacherEmail = process.env.CNTXT_TEST_TEACHER_EMAIL;
const teacherPassword = process.env.CNTXT_TEST_TEACHER_PASSWORD;

test("saves a project draft and restores it when reopened", async ({ page }) => {
  if (!teacherEmail || !teacherPassword) {
    throw new Error("The isolated E2E environment must provide synthetic teacher credentials.");
  }
  let releaseInitialDraftResponse!: () => void;
  let notifyInitialDraftRequest!: () => void;
  let notifyInitialDraftResponseHandled!: () => void;
  const initialDraftRequest = new Promise<void>((resolve) => {
    notifyInitialDraftRequest = resolve;
  });
  const initialDraftResponseGate = new Promise<void>((resolve) => {
    releaseInitialDraftResponse = resolve;
  });
  const initialDraftResponseHandled = new Promise<void>((resolve) => {
    notifyInitialDraftResponseHandled = resolve;
  });
  let interceptedInitialDraftRequest = false;
  await page.route("**/api/proyectos/borradores", async (route) => {
    if (interceptedInitialDraftRequest || route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    interceptedInitialDraftRequest = true;
    notifyInitialDraftRequest();
    await initialDraftResponseGate;
    await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    notifyInitialDraftResponseHandled();
  });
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
  await page.getByRole("link", { name: "Registrar proyecto", exact: true }).click();
  await initialDraftRequest;
  const group = page.getByRole("button", { name: /Curso sintético Alfa.*Grupo 01/ });
  await expect(group).toBeVisible();
  await group.click();
  await expect(page.getByRole("button", { name: "Guardar borrador" })).toBeEnabled();

  const helpButton = page.getByRole("button", { name: /^i, abrir ayuda/ }).first();
  await helpButton.click();
  const helpDialog = page.getByRole("dialog");
  await expect(helpDialog).toBeVisible();
  const closeHelp = helpDialog.getByRole("button", { name: /Cerrar ayuda/ });
  await expect(closeHelp).toBeFocused();
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(helpDialog).not.toBeVisible();
  await expect(helpButton).toBeFocused();

  const title = "Borrador e2e recuperable";
  await page.getByPlaceholder("Ejemplo: Diseño de una máquina sostenible").fill(title);
  await page.getByRole("button", { name: "Guardar borrador" }).click();

  await expect(page.getByText("Borrador guardado. Puedes retomarlo desde esta página.")).toBeVisible();
  const groupCard = page.locator(".group-card").filter({ hasText: "Curso sintético Alfa" });
  await expect(groupCard).toContainText("Borrador guardado");
  const draft = page.getByRole("button", { name: new RegExp(title) });
  releaseInitialDraftResponse();
  await initialDraftResponseHandled;
  await expect(groupCard).toContainText("Borrador guardado");
  await expect(draft).toBeVisible();
  await draft.click();

  await expect(page.getByRole("heading", { name: "Continúa tu borrador" })).toBeVisible();
  await expect(page.getByPlaceholder("Ejemplo: Diseño de una máquina sostenible")).toHaveValue(title);
});
