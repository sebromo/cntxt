import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

const adminEmail = process.env.CNTXT_TEST_ADMIN_EMAIL;
const adminPassword = process.env.CNTXT_TEST_ADMIN_PASSWORD;

test("validates both institutional CSV files and inspects previews without applying", async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    throw new Error("The integrated test stack must provide its disposable admin credentials.");
  }

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await page.getByRole("button", { name: "Administración del sitio", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Datos académicos" })).toBeVisible();

  for (const fileName of ["EstudiantesMatriculados-Hoja1.csv", "EstudiantesMatriculados.csv"]) {
    const startedAt = Date.now();
    await page
      .locator('input[type="file"]')
      .setInputFiles(fileURLToPath(new URL(`../../../${fileName}`, import.meta.url)));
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
