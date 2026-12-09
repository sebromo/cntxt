import { expect, test } from "@playwright/test";

const adminEmail = process.env.CNTXT_TEST_ADMIN_EMAIL;
const adminPassword = process.env.CNTXT_TEST_ADMIN_PASSWORD;

test("Personas presents the account as primary and assigns academic roles without imported data", async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    throw new Error("The integrated test stack must provide its disposable admin credentials.");
  }

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await page.getByRole("link", { name: "Administración", exact: true }).click();
  await page.getByRole("button", { name: "Personas", exact: true }).click();

  const search = page.getByRole("searchbox", { name: "Buscar persona" });
  const adminLocalPart = adminEmail.split("@")[0] ?? adminEmail;
  await search.fill(adminLocalPart.slice(0, 5));
  await page.getByLabel("Cuenta de acceso").selectOption("present");
  await page.getByLabel("Estado académico").selectOption("none");

  const directory = page.locator(".user-directory-table");
  await expect(directory.locator("tbody tr").first()).toBeVisible();
  await directory.getByRole("button").first().click();
  const profile = page.locator(".user-profile");
  await expect(profile).toBeVisible();
  await expect(profile.getByText(adminEmail)).toBeVisible();
  await expect(profile.locator(".admin-status")).toHaveText("Correo verificado");
  await expect(
    profile.getByText("No hay información académica importada disponible para esta cuenta.", { exact: true })
  ).toBeVisible();
  await expect(profile.getByText(/Better Auth|Tipo de registro|Sin vínculo académico/)).toHaveCount(0);

  const roleEditor = profile.locator(".user-role-editor");
  const teacherRole = roleEditor.getByRole("checkbox", { name: "Docente" });
  const studentRole = roleEditor.getByRole("checkbox", { name: "Estudiante" });
  await expect(roleEditor.getByRole("checkbox")).toHaveCount(4);
  const initialTeacherRole = await teacherRole.isChecked();
  const initialStudentRole = await studentRole.isChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  const pageLayout = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(pageLayout.document).toBeLessThanOrEqual(pageLayout.viewport);
  try {
    await teacherRole.setChecked(true);
    await studentRole.setChecked(true);
    const roleUpdate = page.waitForResponse(
      (response) =>
        response.url().includes("/api/admin/users/") &&
        response.url().endsWith("/roles") &&
        response.request().method() === "PUT"
    );
    await profile.getByRole("button", { name: "Guardar cambios" }).click();
    const response = await roleUpdate;
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON()).toEqual({ roles: ["teacher", "student"] });
    await expect(roleEditor).toBeEnabled();
    await expect(teacherRole).toBeChecked();
    await expect(studentRole).toBeChecked();
  } finally {
    await teacherRole.setChecked(initialTeacherRole);
    await studentRole.setChecked(initialStudentRole);
    const save = profile.getByRole("button", { name: "Guardar cambios" });
    if (await save.isEnabled()) {
      const restore = page.waitForResponse(
        (response) =>
          response.url().includes("/api/admin/users/") &&
          response.url().endsWith("/roles") &&
          response.request().method() === "PUT"
      );
      await save.click();
      await restore;
      await expect(roleEditor).toBeEnabled();
    }
    await expect(teacherRole).toBeChecked({ checked: initialTeacherRole });
    await expect(studentRole).toBeChecked({ checked: initialStudentRole });
  }
});

test("saves changed role permissions together in a compact layout", async ({ page }) => {
  if (!adminEmail || !adminPassword) {
    throw new Error("The integrated test stack must provide its disposable admin credentials.");
  }

  await page.goto("/");
  await page.getByLabel("Correo institucional").fill(adminEmail);
  await page.getByLabel("Contraseña", { exact: true }).fill(adminPassword);
  await page.getByRole("button", { name: "Ingresar con correo y contraseña" }).click();
  await page.getByRole("link", { name: "Administración", exact: true }).click();
  await page.getByRole("button", { name: "Roles y accesos" }).click();
  await page.setViewportSize({ width: 390, height: 844 });

  const permissions = page.locator('section[aria-labelledby="role-permissions-heading"]');
  const saveButton = permissions.getByRole("button", { name: "Guardar cambios" });
  const teacherPermission = permissions
    .locator(".role-permission-row")
    .filter({ hasText: "Docente" })
    .getByRole("checkbox")
    .first();
  const studentPermission = permissions
    .locator(".role-permission-row")
    .filter({ hasText: "Estudiante" })
    .getByRole("checkbox")
    .first();
  const initialTeacherPermission = await teacherPermission.isChecked();
  const initialStudentPermission = await studentPermission.isChecked();

  await expect(permissions.locator(".role-permission-row")).toHaveCount(4);
  await expect(permissions.getByRole("button")).toHaveCount(1);
  await expect(saveButton).toBeDisabled();
  const compactLayout = await permissions.locator(".role-permission-list").evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth
  }));
  expect(compactLayout.scrollWidth).toBeLessThanOrEqual(compactLayout.clientWidth);

  try {
    await teacherPermission.setChecked(!initialTeacherPermission);
    await studentPermission.setChecked(!initialStudentPermission);
    await expect(permissions.getByText("2 roles pendientes")).toBeVisible();
    await expect(saveButton).toBeEnabled();

    const teacherSave = page.waitForResponse(
      (response) => response.url().includes("/api/admin/roles/teacher") && response.request().method() === "PUT"
    );
    const studentSave = page.waitForResponse(
      (response) => response.url().includes("/api/admin/roles/student") && response.request().method() === "PUT"
    );
    await saveButton.click();
    expect((await Promise.all([teacherSave, studentSave])).every((response) => response.ok())).toBe(true);
    await expect(page.getByText("Permisos guardados para 2 roles.")).toBeVisible();
    await expect(saveButton).toBeDisabled();
  } finally {
    await teacherPermission.setChecked(initialTeacherPermission);
    await studentPermission.setChecked(initialStudentPermission);
    if (await saveButton.isEnabled()) {
      const restore = page.waitForResponse(
        (response) => response.url().includes("/api/admin/roles/") && response.request().method() === "PUT"
      );
      await saveButton.click();
      await restore;
      await expect(saveButton).toBeDisabled();
    }
  }
});
