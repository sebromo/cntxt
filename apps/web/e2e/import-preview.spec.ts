import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const adminEmail = process.env.CNTXT_TEST_ADMIN_EMAIL;
const adminPassword = process.env.CNTXT_TEST_ADMIN_PASSWORD;

test("validates the downloadable example and alternate CSV fixture without applying", async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    throw new Error("The integrated test stack must provide its disposable admin credentials.");
  }

  await page.route("https://lh3.googleusercontent.com/**", (route) => route.abort());
  await page.goto("/");
  const loginAccessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(loginAccessibility.violations).toEqual([]);
  await page.getByLabel("Correo institucional").fill(adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await expect(
    page.getByRole("img", { name: "Identidad institucional de la Institución Universitaria Pascual Bravo" })
  ).toBeVisible();
  await page.getByRole("link", { name: "Administración del sitio", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Datos académicos" })).toBeVisible();
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Registros", exact: true }).click();
  const tableWrapper = page.locator(".admin-table-wrap").first();
  await expect(tableWrapper.locator("table")).toBeVisible();
  const tableWidth = await tableWrapper.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth
  }));
  expect(tableWidth.scrollWidth).toBeLessThanOrEqual(tableWidth.clientWidth);

  await page.getByRole("button", { name: "Nuevo registro" }).click();
  await page.getByLabel("Identificación docente").fill("mobile-unsaved-test");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("cambios académicos sin guardar");
    await dialog.dismiss();
  });
  await page.getByRole("button", { name: "Importaciones", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Crear docente" })).toBeVisible();
  page.once("dialog", async (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Importaciones", exact: true }).click();

  for (const [fileName, relativePath] of [
    ["academic-import-example.csv", "../public/academic-import-example.csv"],
    ["academic-import-alternate.csv", "./fixtures/academic-import-alternate.csv"]
  ]) {
    const startedAt = Date.now();
    await page.locator('input[type="file"]').setInputFiles(fileURLToPath(new URL(relativePath, import.meta.url)));
    await page.getByRole("button", { name: "Validar archivo" }).click();

    const status = page.locator(".admin-status");
    await expect
      .poll(async () => (await status.textContent())?.trim(), {
        timeout: 60_000,
        intervals: [500, 1_000, 2_000]
      })
      .toMatch(/^(Lista para aplicar|Con errores|Fallida)$/);

    const statusClass = await status.getAttribute("class");
    const previewStatus = (await status.textContent())?.trim();
    expect(statusClass, `${fileName} preview state`).toMatch(/(?:^|\s)(ready|invalid)(?:\s|$)/);
    expect(previewStatus, `${fileName} preview status`).toMatch(/^(Lista para aplicar|Con errores)$/);
    const sourceRowsText = await page
      .locator(".summary-grid > div")
      .filter({ hasText: "Filas del archivo" })
      .locator("dd")
      .textContent();
    const sourceRows = Number.parseInt(sourceRowsText ?? "", 10);
    expect(sourceRows, `${fileName} source-row count`).toBeGreaterThan(0);

    console.info(
      JSON.stringify({
        fileName,
        sourceRows,
        previewStatus,
        durationMs: Date.now() - startedAt
      })
    );
  }
});
